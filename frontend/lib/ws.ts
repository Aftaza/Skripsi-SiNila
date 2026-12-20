import mqtt, { type MqttClient } from 'mqtt';
import { useSensorStore } from '@/stores/sensor-store';
import { useSnapshotStore } from '@/stores/snapshot-store';
import { useNodeStore } from '@/stores/node-store';
import type { AppetiteLog, FeedingLog, LeftoverLog, WaterQualityReading } from '@/types/sensor';
import type { Snapshot } from '@/types/snapshot';
import type { NodeId } from '@/types/node';
import { api } from '@/lib/api';

// Payload MQTT memakai snake_case; store/tipe memakai camelCase (bentuk REST/Prisma).
// Tanpa konversi, field seperti `coverage_percent` hilang → `coveragePercent` undefined
// → `.toFixed()` di kartu Sisa Pakan melempar TypeError saat pesan live pertama masuk.
function adaptMqttPayload<T>(raw: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    out[k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())] = v;
  }
  out.recordedAt = (raw.timestamp as string) ?? new Date().toISOString();
  return out as T;
}

function adaptWaterQualityPayload(raw: Record<string, unknown>): WaterQualityReading {
  return {
    id:               (raw.id as string) ?? '',
    nodeId:           (raw.node_id as string) ?? '',
    mq135Adc:         (raw.mq135_adc as number)           ?? null,
    mq135Voltage:     (raw.mq135_voltage as number)       ?? null,
    mq135Rs:          (raw.mq135_rs as number)            ?? null,
    mq135Ratio:       (raw.mq135_ratio as number)         ?? null,
    ammoniaPpm:       (raw.ammonia_ppm as number)         ?? null,
    ammoniaStatus:    (raw.ammonia_status as string)      ?? null,
    phVoltage:        (raw.ph_voltage as number)          ?? null,
    phValue:          (raw.ph_value as number)            ?? null,
    temperatureValue: (raw.temperature_value as number)   ?? null,
    boxTemperature:   (raw.box_temperature as number)     ?? null,
    turbidityAdc:     (raw.turbidity_adc as number)       ?? null,
    turbidityVoltage: (raw.turbidity_voltage as number)   ?? null,
    turbidityStatus:  (raw.turbidity_status as string)    ?? null,
    waterLevel:       (raw.water_level as number)         ?? null,
    valveIsiStatus:   (raw.valve_isi_status as boolean)   ?? null,
    valveKurasStatus: (raw.valve_kuras_status as boolean) ?? null,
    waterMode:        (raw.water_mode as string)          ?? null,
    drainSeq:         (raw.drain_seq as string)           ?? null,
    statusKolam:      ((raw.status_kolam as string) === 'NORMAL' ? 'NORMAL' : 'WASPADA'),
    phAgeSec:         (raw.ph_age_sec as number)          ?? null,
    phSettled:        (raw.ph_settled as boolean)         ?? null,
    samplingState:    (raw.sampling_state as string)      ?? null,
    samplingMode:     (raw.sampling_mode as string)       ?? null,
    pumpFillStatus:   (raw.pump_fill_status as boolean)   ?? null,
    pumpDrainStatus:  (raw.pump_drain_status as boolean)  ?? null,
    recordedAt:       (raw.timestamp as string)           ?? new Date().toISOString(),
  };
}

export type ConnectionMode = 'connecting' | 'ws' | 'polling' | 'offline';

const MQTT_BASE_URL = process.env.NEXT_PUBLIC_MQTT_WS_URL ?? 'ws://localhost:9001';
const WS_TIMEOUT_MS = 5000;

// Browsers block ws:// connections from HTTPS pages (mixed-content). Auto-upgrade
// to wss:// when running on HTTPS so the connection attempt is at least made
// securely; if the broker doesn't support WSS the timeout fires and falls back to polling.
function getMqttUrl(): string {
  if (typeof window === 'undefined') return MQTT_BASE_URL;
  // "localhost" di env berarti broker di mesin yang sama dengan dashboard: pakai host
  // halaman, agar perangkat lain di LAN tidak konek ke localhost miliknya sendiri.
  const url = MQTT_BASE_URL.replace('//localhost', `//${window.location.hostname}`);
  return window.location.protocol === 'https:' ? url.replace(/^ws:\/\//, 'wss://') : url;
}
// Node marked offline if no telemetry received for this duration
const NODE_OFFLINE_TIMEOUT_MS = 90_000;

let client: MqttClient | null = null;
let mode: ConnectionMode = 'connecting';
let pollingTimers: ReturnType<typeof setInterval>[] = [];
let expiryTimer: ReturnType<typeof setInterval> | null = null;
const modeListeners: Array<(m: ConnectionMode) => void> = [];

// Tracks the last time fresh telemetry was received per node (ms epoch).
// Used by the expiry checker — not used for status inference.
const lastTelemetryAt: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };

function setMode(m: ConnectionMode) {
  mode = m;
  modeListeners.forEach((fn) => fn(m));
}

function markTelemetryReceived(nodeId: 1 | 2 | 3) {
  lastTelemetryAt[nodeId] = Date.now();
}

// Checks whether each "online" node has actually sent telemetry recently.
// If not, it transitions to "offline" — handles silent crashes / hard resets
// where MQTT LWT may not arrive.
function startExpiryChecker() {
  if (expiryTimer) return;
  expiryTimer = setInterval(() => {
    const now = Date.now();
    const nodeStore = useNodeStore.getState();
    const sensorStore = useSensorStore.getState();
    ([1, 2, 3] as (1 | 2 | 3)[]).forEach((id) => {
      if (nodeStore.nodes[id].status === 'online' && lastTelemetryAt[id] > 0) {
        if (now - lastTelemetryAt[id] > NODE_OFFLINE_TIMEOUT_MS) {
          nodeStore.updateNodeStatus(id as NodeId, 'offline');
          sensorStore.updateNodeStatus(id, 'offline', sensorStore.nodes[id].lastSeen);
        }
      }
    });
  }, 30_000);
}

function stopExpiryChecker() {
  if (expiryTimer) { clearInterval(expiryTimer); expiryTimer = null; }
}

// Uses REST to seed initial node status — LWT "online" messages may have been
// published before we subscribed (non-retained), so we'd miss them.
// Also resets the expiry clock for nodes that REST reports as online.
async function fetchAndSyncNodeStatus() {
  try {
    const r = await api.telemetry.getNodeStatus({ limit: 10 });
    const sensorStore = useSensorStore.getState();
    const nodeStore = useNodeStore.getState();
    const seen = new Set<string>();
    for (const entry of r.data) {
      if (seen.has(entry.nodeId)) continue;
      seen.add(entry.nodeId);
      const m = entry.nodeId.match(/^node(\d)$/);
      if (!m) continue;
      const nodeId = parseInt(m[1]) as 1 | 2 | 3;
      if (nodeId < 1 || nodeId > 3) continue;
      sensorStore.updateNodeStatus(nodeId, entry.status, entry.status === 'online' ? entry.recordedAt : '');
      nodeStore.updateNodeStatus(nodeId as NodeId, entry.status);
      // Seed the expiry clock so REST-sourced "online" nodes aren't immediately expired
      if (entry.status === 'online') markTelemetryReceived(nodeId);
    }
  } catch { /* silent */ }
}

function startPolling() {
  setMode('polling');
  const store = useSensorStore.getState();
  void fetchAndSyncNodeStatus();
  pollingTimers = [
    setInterval(async () => {
      try {
        const r = await api.telemetry.getLatestWaterQuality('node1');
        store.updateWaterQuality(r.data);
        markTelemetryReceived(1);
      } catch { /* silent */ }
    }, 10_000),
    setInterval(async () => {
      try {
        const r = await api.telemetry.getLatestFeeding('node2');
        store.updateFeeding(r.data);
        markTelemetryReceived(2);
      } catch { /* silent */ }
    }, 10_000),
    setInterval(async () => {
      try {
        const r = await api.telemetry.getLatestAppetite('node3');
        store.updateAppetite(r.data);
        markTelemetryReceived(3);
      } catch { /* silent */ }
    }, 30_000),
    setInterval(async () => {
      try {
        const r = await api.telemetry.getLatestLeftover('node3');
        store.updateLeftover(r.data);
      } catch { /* silent */ }
    }, 30_000),
  ];
}

function stopPolling() {
  pollingTimers.forEach(clearInterval);
  pollingTimers = [];
}

function handleMqttMessage(topic: string, payload: Buffer) {
  // Explicit LWT status — this is the authoritative source for online/offline.
  const statusMatch = topic.match(/^sinila\/node(\d)\/status$/);
  if (statusMatch) {
    const nodeIdNum = parseInt(statusMatch[1]) as 1 | 2 | 3;
    const status = payload.toString().trim() === 'online' ? 'online' : 'offline';
    const store = useSensorStore.getState();
    const lastSeen = status === 'online' ? new Date().toISOString() : '';
    store.updateNodeStatus(nodeIdNum, status, lastSeen);
    useNodeStore.getState().updateNodeStatus(nodeIdNum as NodeId, status);
    // Reset expiry clock when LWT confirms node is online
    if (status === 'online') markTelemetryReceived(nodeIdNum);
    return;
  }

  const store = useSensorStore.getState();
  const snapStore = useSnapshotStore.getState();
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload.toString());
  } catch {
    return;
  }

  // Telemetry messages: update sensor data and refresh expiry clock.
  // Status is NOT inferred here — only explicit LWT + REST seed set node status.
  if (topic === 'sinila/node1/telemetry') {
    const reading = adaptWaterQualityPayload(parsed as Record<string, unknown>);
    store.updateWaterQuality(reading);
    markTelemetryReceived(1);
  } else if (topic === 'sinila/node2/telemetry') {
    store.updateFeeding(adaptMqttPayload<FeedingLog>(parsed as Record<string, unknown>));
    markTelemetryReceived(2);
  } else if (topic === 'sinila/node3/cv/appetite') {
    store.updateAppetite(adaptMqttPayload<AppetiteLog>(parsed as Record<string, unknown>));
    markTelemetryReceived(3);
  } else if (topic === 'sinila/node3/cv/leftover') {
    store.updateLeftover(adaptMqttPayload<LeftoverLog>(parsed as Record<string, unknown>));
  } else if (topic === 'sinila/node3/snapshot/ready') {
    const snap = parsed as Snapshot;
    snapStore.addSnapshot(snap);
    const collProgress = useSnapshotStore.getState().collectionProgress;
    if (collProgress && snap.sessionId === collProgress.sessionId) {
      useSnapshotStore.getState().incrementCollection();
    }
  } else if (topic === 'sinila/node3/snapshot/done') {
    console.log('[WS] snapshot/done received, waiting for snapshot/ready...');
  }
}

export function connect() {
  if (typeof window === 'undefined') return;
  setMode('connecting');
  startExpiryChecker();
  const timeoutId = setTimeout(() => {
    if (mode === 'connecting') {
      client?.end(true);
      client = null;
      startPolling();
    }
  }, WS_TIMEOUT_MS);
  const mqttUrl = getMqttUrl();
  const mqttProtocol: 'ws' | 'wss' = mqttUrl.startsWith('wss://') ? 'wss' : 'ws';
  try {
    client = mqtt.connect(mqttUrl, { protocol: mqttProtocol });
  } catch {
    // WebSocket construction failed (e.g., broker unreachable or wss:// not supported).
    clearTimeout(timeoutId);
    client = null;
    startPolling();
    return;
  }
  client.on('connect', () => {
    clearTimeout(timeoutId);
    stopPolling();
    setMode('ws');
    client!.subscribe([
      'sinila/node1/telemetry',
      'sinila/node2/telemetry',
      'sinila/node3/cv/appetite',
      'sinila/node3/cv/leftover',
      'sinila/node3/snapshot/done',
      'sinila/node3/snapshot/ready',
      'sinila/+/status',
    ]);
    // Seed node status from REST — LWT "online" messages are non-retained
    // and may have been published before our subscription.
    void fetchAndSyncNodeStatus();
  });
  client.on('message', handleMqttMessage);
  client.on('error', () => {
    clearTimeout(timeoutId);
    if (mode !== 'polling') startPolling();
  });
  client.on('close', () => {
    if (mode === 'ws') setMode('offline');
  });
}

export function disconnect() {
  stopPolling();
  stopExpiryChecker();
  client?.end(true);
  client = null;
  setMode('offline');
}

export function getConnectionMode(): ConnectionMode {
  return mode;
}

export function onConnectionModeChange(fn: (m: ConnectionMode) => void): () => void {
  modeListeners.push(fn);
  return () => {
    const i = modeListeners.indexOf(fn);
    if (i > -1) modeListeners.splice(i, 1);
  };
}

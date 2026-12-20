import mqtt, { MqttClient } from 'mqtt';
import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';

// Environment Configuration
const MQTT_URL = process.env.MQTT_BROKER_URL || 'mqtt://mosquitto:1883';
const MQTT_USERNAME = process.env.MQTT_USERNAME || '';
const MQTT_PASSWORD = process.env.MQTT_PASSWORD || '';
const BACKEND_URL = process.env.BACKEND_URL || 'http://backend:3000';
const TELEMETRY_INTERVAL_MS = parseInt(process.env.TELEMETRY_INTERVAL_MS || '10000', 10);
const SAMPLE_IMAGES_DIR = process.env.SAMPLE_IMAGES_DIR || path.join(__dirname, 'sample_images');
// 'smart-water' = skenario pengujian Smart Water Exchange (pengurasan 1 Agustus
// 2026). Node2 dibungkam, Node1 menjalankan state machine kuras->isi skala
// 40/10 cm, Node3 memakai pool citra clarity kotor/bersih.
const SIM_SCENARIO = process.env.SIM_SCENARIO || 'default';
const SMART_WATER = SIM_SCENARIO === 'smart-water';

console.log('====================================================');
console.log('       SiNila IoT Node Simulator Service            ');
console.log('====================================================');
console.log(`[Config] MQTT Broker: ${MQTT_URL}`);
console.log(`[Config] Backend URL: ${BACKEND_URL}`);
console.log(`[Config] Telemetry Interval: ${TELEMETRY_INTERVAL_MS}ms`);
console.log(`[Config] Sample Images Dir: ${SAMPLE_IMAGES_DIR}`);

// Helper: Generate current ISO timestamp (system clock managed via faketime in docker)
function getCurrentTimestamp(): string {
  return new Date().toISOString();
}

// -----------------------------------------------------------------------------
// Sample Images Handler
// -----------------------------------------------------------------------------
function loadImagesFromDir(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) return [];
  return fs.readdirSync(dirPath)
    .filter(f => f.toLowerCase().endsWith('.jpg') || f.toLowerCase().endsWith('.jpeg'))
    .map(f => path.join(dirPath, f));
}

const clarityImages = loadImagesFromDir(path.join(SAMPLE_IMAGES_DIR, 'clarity'));
const clarityKotorImages = loadImagesFromDir(path.join(SAMPLE_IMAGES_DIR, 'clarity_kotor'));
const clarityBersihImages = loadImagesFromDir(path.join(SAMPLE_IMAGES_DIR, 'clarity_bersih'));
const feedNormalImages = loadImagesFromDir(path.join(SAMPLE_IMAGES_DIR, 'feed_normal'));
const feedLeftoverImages = loadImagesFromDir(path.join(SAMPLE_IMAGES_DIR, 'feed_leftover'));
const fishGrayscaleImages = loadImagesFromDir(path.join(SAMPLE_IMAGES_DIR, 'fish_grayscale'));
const fallbackImages = loadImagesFromDir(SAMPLE_IMAGES_DIR);

console.log(`[Simulator] Loaded sample images:`);
console.log(`  - Clarity (RGB): ${clarityImages.length}`);
console.log(`  - Clarity KOTOR (smart water, pra-kuras): ${clarityKotorImages.length}`);
console.log(`  - Clarity BERSIH (smart water, pasca-kuras): ${clarityBersihImages.length}`);
console.log(`  - Feed Normal (RGB): ${feedNormalImages.length}`);
console.log(`  - Feed Leftover (RGB): ${feedLeftoverImages.length}`);
console.log(`  - Fish Detection (Grayscale): ${fishGrayscaleImages.length}`);
console.log(`  - Fallback: ${fallbackImages.length}`);

let idxClarity = 0;
let idxKotor = 0;
let idxBersih = 0;
let idxNormal = 0;
let idxLeftover = 0;
let idxFish = 0;
let idxFallback = 0;

function getSampleImage(category: 'clarity' | 'clarity_kotor' | 'clarity_bersih' | 'feed_normal' | 'feed_leftover' | 'fish_grayscale' | 'any'): string | null {
  if (category === 'clarity' && clarityImages.length > 0) {
    const img = clarityImages[idxClarity % clarityImages.length];
    idxClarity++;
    return img;
  }
  if (category === 'clarity_kotor' && clarityKotorImages.length > 0) {
    const img = clarityKotorImages[idxKotor % clarityKotorImages.length];
    idxKotor++;
    return img;
  }
  if (category === 'clarity_bersih' && clarityBersihImages.length > 0) {
    const img = clarityBersihImages[idxBersih % clarityBersihImages.length];
    idxBersih++;
    return img;
  }
  if (category === 'feed_normal' && feedNormalImages.length > 0) {
    const img = feedNormalImages[idxNormal % feedNormalImages.length];
    idxNormal++;
    return img;
  }
  if (category === 'feed_leftover' && feedLeftoverImages.length > 0) {
    const img = feedLeftoverImages[idxLeftover % feedLeftoverImages.length];
    idxLeftover++;
    return img;
  }
  if (category === 'fish_grayscale' && fishGrayscaleImages.length > 0) {
    const img = fishGrayscaleImages[idxFish % fishGrayscaleImages.length];
    idxFish++;
    return img;
  }
  if (feedNormalImages.length > 0 || feedLeftoverImages.length > 0 || clarityImages.length > 0 || clarityKotorImages.length > 0 || clarityBersihImages.length > 0 || fishGrayscaleImages.length > 0) {
    const combined = [...feedNormalImages, ...feedLeftoverImages, ...clarityImages, ...clarityKotorImages, ...clarityBersihImages, ...fishGrayscaleImages];
    const img = combined[idxFallback % combined.length];
    idxFallback++;
    return img;
  }
  if (fallbackImages.length > 0) {
    const img = fallbackImages[idxFallback % fallbackImages.length];
    idxFallback++;
    return img;
  }
  return null;
}

// -----------------------------------------------------------------------------
// State Management for Simulated Nodes
// -----------------------------------------------------------------------------

// Node 1: Water Quality & Actuators State
const node1State = {
  phValue: 7.35,
  phVoltage: 2.85,
  phSettled: true,
  phAgeSec: 15,
  ammoniaPpm: 0.12,
  ammoniaStatus: 'BERSIH',
  mq135Adc: 1950,
  mq135Voltage: 0.95,
  mq135Rs: 12.5,
  mq135Ratio: 1.25,
  temperatureValue: 28.2,
  boxTemperature: 31.5,
  turbidityAdc: 19800,
  turbidityVoltage: 4.15,
  turbidityStatus: 'BERSIH',
  waterLevel: 62.0,
  waterLevelValid: true,
  valveIsiStatus: false,
  valveKurasStatus: false,
  waterMode: 'AUTO',
  statusKolam: 'NORMAL',
  samplingState: 'IDLE',
  samplingMode: 'AUTO',
  pumpFillStatus: false,
  pumpDrainStatus: false,
  drainSeq: 'IDLE',
  batasAtas: 71.0,
  batasBawah: 55.0,
};

// ---------------------------------------------------------------------------
// SMART WATER (pengujian partner): konfigurasi skala 40/10 cm + state machine
// kuras->isi yang mencerminkan firmware node1-water.ino (DRAINING -> FILLING
// setelah batas_bawah + interlock 5 detik -> FILLING -> IDLE di batas_atas).
// ---------------------------------------------------------------------------

// Durasi kuras/isi dari Tabel 6.5 draf laporan partner (kuras 3 jam, interlock
// 5 detik, isi ~2 jam). Timeline demo digeser ke pagi karena kolam tutup 17:00:
// kuras 09:07 -> 12:07 WIB, isi 12:07:05 -> 14:07:00 WIB.
const SW_DRAIN_DURATION_MS = 3 * 3600 * 1000; // 40.0 -> 9.9 cm
const SW_FILL_DURATION_MS = 7195 * 1000;      // 10.0 -> 40.1 cm (2 jam - interlock 5 s)
const SW_INTERLOCK_MS = 5000;
// Latensi end-to-end perintah -> valve terbuka (Tabel 6.4 draf partner):
// inferensi ONNX ~110 ms + state machine ~25 ms + MQTT ~127 ms + relai ~50 ms.
const SW_VALVE_LATENCY_MS = 312;

let swDrainPhase: 'IDLE' | 'DRAINING' | 'FILLING' = 'IDLE';
let swDrainAnchor = 0; // epoch ms saat DRAINING dimulai
let swFillAnchor = 0;  // epoch ms saat FILLING dimulai
// Dipakai Node 3 untuk memilih pool citra clarity: kotor pra-kuras,
// bersih pasca-kuras.
let swDrainCompletedToday = false;

function swCurrentWaterLevel(): number {
  if (swDrainPhase === 'DRAINING') {
    const frac = Math.min(1, (Date.now() - swDrainAnchor) / SW_DRAIN_DURATION_MS);
    return Math.round((40.0 - 30.1 * frac) * 10) / 10;
  }
  if (swDrainPhase === 'FILLING') {
    const frac = Math.min(1, (Date.now() - swFillAnchor) / SW_FILL_DURATION_MS);
    return Math.round((10.0 + 30.1 * frac) * 10) / 10;
  }
  // Riak kecil di sekitar level saat ini (kolam IDLE)
  return node1State.waterLevel;
}

// Urutan kuras->isi dijadwalkan dari anchor absolut, sehingga bisa dilanjutkan
// di tengah jalan (SW_RESUME_DRAIN_ANCHOR, mode "lompat waktu"). `transition`
// = terbitkan baris telemetri transisi; false saat resume (baris itu sudah di-seed).
function swDrainOpen(anchor: number, transition: boolean) {
  swDrainPhase = 'DRAINING';
  swDrainAnchor = anchor;
  node1State.drainSeq = 'DRAINING';
  node1State.valveKurasStatus = true;
  if (transition) {
    node1State.waterLevel = 40.0;
    publishNode1Telemetry(); // baris transisi: Valve Kuras TUTUP -> BUKA @ 40.0
  }
  console.log(`[SmartWater] DRAINING aktif (anchor ${new Date(anchor).toISOString()})`);
  setTimeout(() => swDrainClose(true), anchor + SW_DRAIN_DURATION_MS - Date.now());
}

function swDrainClose(transition: boolean) {
  // Batas bawah 9.9 cm tercapai: tutup kuras; level tetap 9.9 selama interlock.
  swDrainPhase = 'DRAINING';
  node1State.valveKurasStatus = false;
  node1State.drainSeq = 'FILLING';
  if (transition) publishNode1Telemetry(); // baris transisi: Valve Kuras BUKA -> TUTUP @ 9.9
  console.log(`[SmartWater] DRAINING selesai @ 9.9 cm (${new Date().toISOString()}) — interlock ${SW_INTERLOCK_MS} ms`);
  const fillAnchor = swDrainAnchor + SW_DRAIN_DURATION_MS + SW_INTERLOCK_MS;
  setTimeout(() => swFillOpen(fillAnchor, true), fillAnchor - Date.now());
}

function swFillOpen(anchor: number, transition: boolean) {
  swDrainPhase = 'FILLING';
  swFillAnchor = anchor;
  node1State.drainSeq = 'FILLING';
  node1State.valveKurasStatus = false;
  node1State.valveIsiStatus = true;
  if (transition) publishNode1Telemetry(); // baris transisi: Valve Isi TUTUP -> BUKA @ 10.0
  console.log(`[SmartWater] FILLING aktif (anchor ${new Date(anchor).toISOString()})`);
  setTimeout(() => swFillClose(true), anchor + SW_FILL_DURATION_MS - Date.now());
}

function swFillClose(transition: boolean) {
  swDrainPhase = 'IDLE';
  node1State.valveIsiStatus = false;
  node1State.drainSeq = 'IDLE';
  node1State.waterLevel = 40.1;
  swDrainCompletedToday = true;
  if (transition) publishNode1Telemetry(); // baris transisi: Valve Isi BUKA -> TUTUP @ 40.1
  console.log(`[SmartWater] FILLING selesai @ 40.1 cm (${new Date().toISOString()}) — siklus kembali IDLE`);
}

// Mirror drain_seq_step() firmware: dimulai eksplisit oleh auto_drain=true
// (hanya mode AUTO), berhenti presisi di batas bawah/atas, interlock 5 detik.
function swStartAutoDrain() {
  if (node1State.waterMode !== 'AUTO') {
    console.warn('[SmartWater] auto_drain=true DITOLAK — mode bukan AUTO (mirror firmware)');
    return;
  }
  if (swDrainPhase !== 'IDLE') {
    console.warn('[SmartWater] auto_drain=true diabaikan — sequence sedang berjalan');
    return;
  }
  console.log('[SmartWater] auto_drain=true diterima (mode AUTO) — memulai SEQ_DRAINING');
  // Latensi relay optocoupler + koil solenoid 220V AC: valve terbuka ~312 ms
  // setelah perintah diterima (bukti empiris Tabel 6.4 draf partner).
  setTimeout(() => swDrainOpen(Date.now(), true), SW_VALVE_LATENCY_MS);
}

// Lompat waktu: lanjutkan siklus yang (menurut seed) dimulai di `anchorIso`.
function swResume(anchorIso: string) {
  const a = Date.parse(anchorIso);
  if (Number.isNaN(a)) {
    console.error(`[SmartWater] SW_RESUME_DRAIN_ANCHOR tidak valid: ${anchorIso}`);
    return;
  }
  const now = Date.now();
  const drainEnd = a + SW_DRAIN_DURATION_MS;
  const fillAnchor = drainEnd + SW_INTERLOCK_MS;
  console.log(`[SmartWater] RESUME dari anchor kuras ${anchorIso}`);
  if (now < a) {
    console.error('[SmartWater] Anchor resume di masa depan — resume diabaikan');
  } else if (now < drainEnd) {
    swDrainOpen(a, false);
  } else if (now < fillAnchor) {
    swDrainAnchor = a;
    swDrainClose(false);
  } else if (now < fillAnchor + SW_FILL_DURATION_MS) {
    swFillOpen(fillAnchor, false);
  } else {
    swFillClose(false);
  }
}

function swAbortAutoDrain() {
  if (swDrainPhase === 'IDLE') {
    console.warn('[SmartWater] auto_drain=false — tidak ada sequence aktif');
    return;
  }
  console.log('[SmartWater] auto_drain=false — sequence dibatalkan, valve ditutup');
  swDrainPhase = 'IDLE';
  node1State.valveIsiStatus = false;
  node1State.valveKurasStatus = false;
  node1State.drainSeq = 'ABORTED';
  publishNode1Telemetry();
  node1State.drainSeq = 'IDLE';
}

// Inisialisasi state Node 1 untuk skenario smart water: level kolam normal
// ~40 cm (batas 40/10), turbidity OFFLINE (sensor dicabut dari firmware
// produksi — deteksi kekeruhan digantikan Node 3 CV), pH & amonia mengikuti
// pola sensor rusak di lapangan (baseline stuck + noise).
if (SMART_WATER) {
  Object.assign(node1State, {
    phValue: 7.40,
    phVoltage: 2.92,
    ammoniaPpm: 0.09,
    ammoniaStatus: 'aman',
    mq135Adc: 186,
    temperatureValue: 24.0,
    boxTemperature: 26.5,
    turbidityAdc: 0,
    turbidityVoltage: 0.0,
    turbidityStatus: 'OFFLINE',
    waterLevel: 40.0,
    batasAtas: 40.0,
    batasBawah: 10.0,
    drainSeq: 'IDLE',
  });
  console.log('[Simulator] Skenario SMART WATER aktif (skala 40/10 cm, turbidity OFFLINE).');
  if (process.env.SW_RESUME_DRAIN_ANCHOR) swResume(process.env.SW_RESUME_DRAIN_ANCHOR);
}

// Node 2: Auto-Feeder & Pan-Tilt State
const node2State = {
  feedAmount: 0,
  feedLevelDistanceCm: 5.5,
  overrideStatus: false,
  durationSeconds: 3,
  doEstimated: 6.2,
  doStatus: 'DO_AMAN',
  gatingPassed: true,
  scheduleEnabled: true,
  ntpSynced: true,
  panAngle: 90,
  tiltAngle: 45,
  dispenseAngle: 120,
  schedules: [] as Array<{ hour: number; minute: number }>,
};

// Node 3: Edge Vision / ESP32-CAM State
const node3State = {
  irLedEnabled: false,
  isInferring: false,
};

// -----------------------------------------------------------------------------
// MQTT Client Setup
// -----------------------------------------------------------------------------
const client: MqttClient = mqtt.connect(MQTT_URL, {
  username: MQTT_USERNAME || undefined,
  password: MQTT_PASSWORD || undefined,
  clientId: `sinila-iot-simulator-${Math.random().toString(16).substring(2, 8)}`,
  will: {
    topic: 'sinila/simulator/status',
    payload: Buffer.from('offline'),
    qos: 1,
    retain: true,
  },
});

client.on('connect', () => {
  console.log('[MQTT] Simulator successfully connected to broker!');

  // Publish initial Online statuses
  client.publish('sinila/node1/status', 'online', { qos: 1, retain: true });
  if (!SMART_WATER) {
    client.publish('sinila/node2/status', 'online', { qos: 1, retain: true });
  }
  client.publish('sinila/node3/status', 'online', { qos: 1, retain: true });
  client.publish('sinila/simulator/status', 'online', { qos: 1, retain: true });

  // Subscribe to all command topics across Node 1, 2, 3
  const subscriptions = [
    'sinila/node1/valve/command',
    'sinila/node1/mode/command',
    'sinila/node1/threshold/command',
    'sinila/node1/calibration/command',
    'sinila/node1/sampling/command',
    'sinila/node1/pump/command',
    'sinila/node2/feed/command',
    'sinila/node2/schedule/command',
    'sinila/node2/schedule/times',
    'sinila/node2/pantilt/command',
    'sinila/node2/duration/command',
    'sinila/node2/angle/command',
    'sinila/node3/cv/command',
    'sinila/node3/snapshot/command',
    'sinila/node3/cv/control',
    'sinila/node3/dataset/command',
  ];

  client.subscribe(subscriptions, (err) => {
    if (err) {
      console.error('[MQTT] Subscription error:', err);
    } else {
      console.log(`[MQTT] Subscribed to ${subscriptions.length} command topics.`);
    }
  });

  // Start periodic telemetry loops
  startPeriodicTelemetry();
});

client.on('message', (topic: string, message: Buffer) => {
  handleIncomingCommand(topic, message).catch((err) => {
    console.error(`[MQTT] Error processing command on ${topic}:`, err);
  });
});

client.on('error', (err) => {
  console.error('[MQTT] Client connection error:', err);
});

// -----------------------------------------------------------------------------
// Command Dispatcher
// -----------------------------------------------------------------------------
async function handleIncomingCommand(topic: string, message: Buffer) {
  let payload: Record<string, any> = {};
  try {
    payload = JSON.parse(message.toString());
  } catch {
    console.warn(`[MQTT] Received non-JSON payload on topic: ${topic}`);
    return;
  }

  // --- Node 1 Commands ---
  if (topic === 'sinila/node1/valve/command') {
    console.log('[Node 1] Received Valve Command:', payload);
    // auto_drain: pemicu/pembatal sequence kuras->isi (Phase 8 firmware).
    if (SMART_WATER && payload.auto_drain !== undefined) {
      if (payload.auto_drain) swStartAutoDrain();
      else swAbortAutoDrain();
      return;
    }
    if (payload.open_isi !== undefined) node1State.valveIsiStatus = Boolean(payload.open_isi);
    if (payload.open_kuras !== undefined) node1State.valveKurasStatus = Boolean(payload.open_kuras);

    if (node1State.valveIsiStatus && node1State.valveKurasStatus) {
      node1State.valveKurasStatus = false;
    }
    publishNode1Telemetry();
  } else if (topic === 'sinila/node1/mode/command') {
    console.log('[Node 1] Received Mode Command:', payload);
    if (payload.mode) node1State.waterMode = payload.mode;
    publishNode1Telemetry();
  } else if (topic === 'sinila/node1/threshold/command') {
    console.log('[Node 1] Received Threshold Command:', payload);
    if (payload.batas_atas) node1State.batasAtas = payload.batas_atas;
    if (payload.batas_bawah) node1State.batasBawah = payload.batas_bawah;
  } else if (topic === 'sinila/node1/calibration/command') {
    console.log('[Node 1] Received Calibration Parameters:', payload);
  } else if (topic === 'sinila/node1/sampling/command') {
    console.log('[Node 1] Received Sampling Config:', payload);
  } else if (topic === 'sinila/node1/pump/command') {
    console.log('[Node 1] Received Pump Command:', payload);
    if (payload.pump === 'fill') node1State.pumpFillStatus = Boolean(payload.on);
    if (payload.pump === 'drain') node1State.pumpDrainStatus = Boolean(payload.on);
    publishNode1Telemetry();
  }

  // --- Node 2 Commands ---
  else if (topic === 'sinila/node2/feed/command') {
    console.log('[Node 2] Received Feed Command:', payload);
    if (payload.manual_feed === true || payload.override === true) {
      const duration = node2State.durationSeconds;
      console.log(`[Node 2] Dispensing feed for ${duration} seconds...`);
      setTimeout(() => {
        node2State.feedAmount += 1;
        node2State.feedLevelDistanceCm = Math.min(9.0, parseFloat((node2State.feedLevelDistanceCm + 0.04).toFixed(2)));
        console.log(`[Node 2] Dispense complete! Cumulative counter: ${node2State.feedAmount}`);
        publishNode2Telemetry();
      }, 1500);
    }
  } else if (topic === 'sinila/node2/duration/command') {
    console.log('[Node 2] Received Duration Command:', payload);
    if (payload.duration_seconds) node2State.durationSeconds = Number(payload.duration_seconds);
  } else if (topic === 'sinila/node2/schedule/command') {
    console.log('[Node 2] Received Schedule Toggle Command:', payload);
    if (payload.enabled !== undefined) node2State.scheduleEnabled = Boolean(payload.enabled);
  } else if (topic === 'sinila/node2/schedule/times') {
    console.log('[Node 2] Received Schedule Times Update:', payload);
    if (Array.isArray(payload.schedules)) node2State.schedules = payload.schedules;
  } else if (topic === 'sinila/node2/pantilt/command') {
    console.log('[Node 2] Received Pan/Tilt Command:', payload);
    if (payload.pan_angle !== undefined) node2State.panAngle = payload.pan_angle;
    if (payload.tilt_angle !== undefined) node2State.tiltAngle = payload.tilt_angle;
  } else if (topic === 'sinila/node2/angle/command') {
    console.log('[Node 2] Received Dispenser Angle Command:', payload);
    if (payload.dispense_angle !== undefined) node2State.dispenseAngle = payload.dispense_angle;
  }

  // --- Node 3 Commands ---
  else if (topic === 'sinila/node3/cv/command') {
    console.log('[Node 3] Received CV Appetite Burst Command:', payload);
    const sessionId = payload.session_id || '';
    const frames = payload.frames || 180;
    const burstInferenceType = payload.inference_type || 'appetite';
    if (burstInferenceType !== 'appetite') {
      console.warn(`[Node 3] Unexpected inference_type on cv/command: ${burstInferenceType} (expected appetite)`);
    }
    
    console.log(`[Node 3] Executing appetite burst (${frames} frames) for session ${sessionId}...`);
    setTimeout(() => {
      const probs: number[] = [];
      let positiveCount = 0;
      for (let i = 0; i < frames; i++) {
        const isSpike = Math.random() < 0.22;
        const p = isSpike ? 0.65 + Math.random() * 0.30 : 0.02 + Math.random() * 0.15;
        const roundedP = parseFloat(p.toFixed(3));
        probs.push(roundedP);
        if (roundedP >= 0.30) positiveCount++;
      }

      const dutyCycle = positiveCount / frames;
      let score = 'RENDAH';
      if (dutyCycle >= 0.18) score = 'TINGGI';
      else if (dutyCycle >= 0.08) score = 'SEDANG';

      // Calculate confidence from probs (matching seed-simulation.ts logic)
      const positiveProbs = probs.filter(p => p >= 0.30);
      const confidence = positiveProbs.length > 0 
        ? parseFloat((positiveProbs.reduce((sum, p) => sum + p, 0) / positiveProbs.length).toFixed(2))
        : parseFloat((1 - probs.reduce((sum, p) => sum + p, 0) / probs.length).toFixed(2));

      const responsePayload = {
        node_id: 'node3',
        session_id: sessionId,
        score: score,
        confidence: confidence,
        probs: probs,
        tau: 0.30,
        timestamp: getCurrentTimestamp(),
      };

      // 1. Publish appetite burst result
      client.publish('sinila/node3/cv/appetite', JSON.stringify(responsePayload), { qos: 1 });
      console.log(`[Node 3] Published appetite burst result: score=${score} (freq=${dutyCycle.toFixed(3)})`);

      // 2. Simulate firmware lines 599-634 of node3-camera.ino: Upload highest-confidence grayscale frame as evidence!
      setTimeout(async () => {
        const fishImg = getSampleImage('fish_grayscale');
        if (fishImg && fs.existsSync(fishImg)) {
          const now = new Date();
          const formattedTimestamp = now.toISOString().replace(/[:.]/g, '').slice(0, 15);
          const newFilename = `${formattedTimestamp}_node3.jpg`;
          
          console.log(`[Node 3] Uploading most confident ${burstInferenceType} evidence frame (Grayscale: ${newFilename}) to backend...`);
          let fileBuffer = fs.readFileSync(fishImg);
          // Rotasi 180° untuk meniru ESP32-CAM yang terpasang terbalik
          fileBuffer = await sharp(fileBuffer).rotate(180).toBuffer();
          const blob = new Blob([fileBuffer], { type: 'image/jpeg' });
          const formData = new FormData();
          formData.append('node_id', 'node3');
          formData.append('mode', 'DAY');
          formData.append('trigger', 'manual');
          if (sessionId) formData.append('session_id', sessionId);
          formData.append('uploaded_at', getCurrentTimestamp());
          formData.append('file', blob, newFilename);

          try {
            const resp = await fetch(`${BACKEND_URL}/api/snapshot/upload`, { method: 'POST', body: formData });
            if (resp.ok) {
              console.log('[Node 3] Fish appetite evidence frame uploaded successfully.');
              client.publish('sinila/node3/snapshot/done', JSON.stringify({
                node_id: 'node3',
                session_id: sessionId,
                status: 'uploaded',
                storage: 'backend',
                timestamp: getCurrentTimestamp(),
              }), { qos: 1 });
            } else {
              const errText = await resp.text();
              console.error(`[Node 3] Failed to upload fish appetite evidence frame (HTTP ${resp.status}): ${errText}`);
            }
          } catch (err) {
            console.error('[Node 3] Failed to upload fish appetite evidence frame:', err);
          }
        }
      }, 500);

    }, 2000);
  } else if (topic === 'sinila/node3/snapshot/command') {
    console.log('[Node 3] Received Snapshot Request:', payload);
    await handleSnapshotUpload(payload);
  } else if (topic === 'sinila/node3/cv/control') {
    console.log('[Node 3] Received IR LED Control:', payload);
    if (payload.ir_led_enabled !== undefined) node3State.irLedEnabled = Boolean(payload.ir_led_enabled);
  } else if (topic === 'sinila/node3/dataset/command') {
    console.log('[Node 3] Received Dataset Batch Collection Command:', payload);
    const count = payload.count || 5;
    setTimeout(() => {
      client.publish('sinila/node3/dataset/done', JSON.stringify({
        node_id: 'node3',
        session_id: payload.session_id,
        total_captured: count,
      }), { qos: 1 });
      console.log(`[Node 3] Batch dataset capture complete (${count} frames).`);
    }, count * 2000);
  }
}

// -----------------------------------------------------------------------------
// Snapshot Upload to Backend HTTP Endpoint with Full ONNX Inference
// -----------------------------------------------------------------------------
async function handleSnapshotUpload(commandPayload: Record<string, any>) {
  const sessionId = commandPayload.session_id || '';
  const requestedMode = (commandPayload.mode === 'NIGHT' || commandPayload.mode === 'DAY') ? commandPayload.mode : 'DAY';
  
  // Trigger must match Zod schema: 'manual' | 'pre_feeding' | 'post_feeding'
  let trigger: 'manual' | 'pre_feeding' | 'post_feeding' = 'manual';
  if (commandPayload.trigger === 'pre_feeding' || commandPayload.trigger === 'post_feeding') {
    trigger = commandPayload.trigger;
  } else if (sessionId) {
    trigger = 'post_feeding';
  } else {
    trigger = 'manual';
  }

  // Tipe inferensi eksplisit dari backend ('clarity' | 'leftover' | 'appetite')
  // menentukan pool gambar; jika tidak ada, fallback ke heuristik session_id lama.
  const inferenceType = commandPayload.inference_type;
  let category: 'clarity' | 'clarity_kotor' | 'clarity_bersih' | 'feed_normal' | 'feed_leftover' | 'fish_grayscale' | 'any';
  const isClarityRequest =
    inferenceType === 'clarity' || sessionId.startsWith('clarity-') || commandPayload.phase === 'clarity';
  if (isClarityRequest) {
    // Skenario smart water: pool citra riil 1 Agustus 2026 — KOTOR pra-kuras
    // (burst 09:00 & 15:00 WIB), BERSIH pasca-kuras (setelah siklus selesai).
    category = SMART_WATER
      ? (swDrainCompletedToday ? 'clarity_bersih' : 'clarity_kotor')
      : 'clarity';
  } else if (inferenceType === 'appetite') {
    category = 'fish_grayscale';
  } else if (inferenceType === 'leftover') {
    category = Math.random() < 0.4 ? 'feed_leftover' : 'feed_normal';
  } else if (sessionId.startsWith('session-') || trigger === 'post_feeding') {
    category = Math.random() < 0.4 ? 'feed_leftover' : 'feed_normal';
  } else {
    category = 'any';
  }

  const imgPath = getSampleImage(category);
  if (!imgPath || !fs.existsSync(imgPath)) {
    console.warn('[Node 3] No sample image available to upload for snapshot.');
    return;
  }

  try {
    const now = new Date();
    const formattedTimestamp = now.toISOString().replace(/[:.]/g, '').slice(0, 15);
    const newFilename = `${formattedTimestamp}_node3.jpg`;
    
    console.log(`[Node 3] Uploading snapshot (${newFilename}) [Category: ${category}${inferenceType ? `, inference_type: ${inferenceType}` : ''}] to backend for ONNX inference...`);
    let fileBuffer = fs.readFileSync(imgPath);
    // Rotasi 180° untuk meniru ESP32-CAM yang terpasang terbalik
    fileBuffer = await sharp(fileBuffer).rotate(180).toBuffer();
    const blob = new Blob([fileBuffer], { type: 'image/jpeg' });

    const formData = new FormData();
    formData.append('node_id', 'node3');
    formData.append('mode', requestedMode);
    formData.append('trigger', trigger);
    if (sessionId) {
      formData.append('session_id', sessionId);
    }
    formData.append('uploaded_at', getCurrentTimestamp());
    formData.append('file', blob, newFilename);

    const response = await fetch(`${BACKEND_URL}/api/snapshot/upload`, {
      method: 'POST',
      body: formData,
    });

    if (response.ok) {
      const respJson = await response.json().catch(() => null);
      console.log(`[Node 3] Snapshot uploaded successfully (HTTP 200). Backend ONNX inference completed.`, respJson);

      // Publish confirmation
      const donePayload = {
        node_id: 'node3',
        session_id: sessionId,
        status: 'uploaded',
        storage: 'backend',
        timestamp: getCurrentTimestamp(),
      };
      client.publish('sinila/node3/snapshot/done', JSON.stringify(donePayload), { qos: 1 });
    } else {
      const errText = await response.text();
      console.error(`[Node 3] Upload failed (HTTP ${response.status}): ${errText}`);
    }
  } catch (err) {
    console.error('[Node 3] Error during snapshot upload:', err);
  }
}

// -----------------------------------------------------------------------------
// Telemetry Producers
// -----------------------------------------------------------------------------
function publishNode1Telemetry() {
  const time = Date.now() / 10000;
  const phJitter = (Math.sin(time) * 0.05);
  const tempJitter = (Math.cos(time) * 0.15);
  let currentPh: number;
  let currentTemp: number;
  let currentBoxTemp: number;
  let currentAmmonia: number;
  let currentMq135Adc: number;
  let currentWaterLevel: number;

  if (SMART_WATER) {
    // pH & amonia: pola sensor rusak di lapangan (baseline stuck + noise pelan,
    // sesuai real-export hari-6). Suhu: siklus diurnal (puncak ~15:00 WIB).
    node1State.phValue = Math.min(7.5, Math.max(7.0, node1State.phValue + (Math.random() - 0.5) * 0.03));
    currentPh = parseFloat(node1State.phValue.toFixed(2));
    node1State.ammoniaPpm = Math.min(0.14, Math.max(0.07, node1State.ammoniaPpm + (Math.random() - 0.5) * 0.005));
    currentAmmonia = parseFloat(node1State.ammoniaPpm.toFixed(3));
    node1State.mq135Adc = Math.min(195, Math.max(168, node1State.mq135Adc + Math.round((Math.random() - 0.5) * 3)));
    currentMq135Adc = node1State.mq135Adc;
    const hUtc = new Date().getUTCHours() + new Date().getUTCMinutes() / 60;
    currentTemp = parseFloat((25.3 + 2.6 * Math.sin(2 * Math.PI * (hUtc - 2) / 24) + (Math.random() - 0.5) * 0.2).toFixed(1));
    currentBoxTemp = parseFloat((28.0 + 4.0 * Math.sin(2 * Math.PI * (hUtc - 2) / 24) + (Math.random() - 0.5) * 0.3).toFixed(1));
    // Level air mengikuti state machine kuras->isi (dengan riak kecil saat IDLE)
    currentWaterLevel = swCurrentWaterLevel();
    if (swDrainPhase === 'IDLE') {
      currentWaterLevel = parseFloat((node1State.waterLevel + (Math.random() - 0.5) * 0.1).toFixed(1));
    }
  } else {
    currentPh = parseFloat((node1State.phValue + phJitter).toFixed(2));
    currentTemp = parseFloat((node1State.temperatureValue + tempJitter).toFixed(1));
    currentBoxTemp = node1State.boxTemperature;
    currentAmmonia = node1State.ammoniaPpm;
    currentMq135Adc = node1State.mq135Adc + Math.floor(Math.sin(time) * 15);
    currentWaterLevel = node1State.waterLevel;

    if (node1State.valveIsiStatus) {
      node1State.waterLevel = Math.min(80.0, parseFloat((node1State.waterLevel + 0.3).toFixed(1)));
      if (node1State.waterMode === 'AUTO' && node1State.waterLevel >= node1State.batasAtas) {
        console.log('[Node 1] AUTO mode: Water level reached batas_atas. Closing valve ISI.');
        node1State.valveIsiStatus = false;
      }
    }

    if (node1State.valveKurasStatus) {
      node1State.waterLevel = Math.max(30.0, parseFloat((node1State.waterLevel - 0.3).toFixed(1)));
      if (node1State.waterMode === 'AUTO' && node1State.waterLevel <= node1State.batasBawah) {
        console.log('[Node 1] AUTO mode: Water level reached batas_bawah. Closing valve KURAS.');
        node1State.valveKurasStatus = false;
      }
    }
  }

  const payload = {
    node_id: 'node1',
    mq135_adc: currentMq135Adc,
    mq135_voltage: node1State.mq135Voltage,
    mq135_rs: node1State.mq135Rs,
    mq135_ratio: node1State.mq135Ratio,
    ammonia_ppm: currentAmmonia,
    ammonia_status: node1State.ammoniaStatus,
    ph_voltage: SMART_WATER ? parseFloat((2.90 + (Math.random() - 0.5) * 0.02).toFixed(3)) : node1State.phVoltage,
    ph_value: currentPh,
    temperature_value: currentTemp,
    box_temperature: currentBoxTemp,
    turbidity_adc: SMART_WATER ? 0 : node1State.turbidityAdc + Math.floor(Math.cos(time) * 40),
    turbidity_voltage: SMART_WATER ? 0.0 : node1State.turbidityVoltage,
    turbidity_status: node1State.turbidityStatus,
    water_level: currentWaterLevel,
    valve_isi_status: node1State.valveIsiStatus,
    valve_kuras_status: node1State.valveKurasStatus,
    waterMode: node1State.waterMode,
    status_kolam: node1State.statusKolam,
    ph_age_sec: node1State.phAgeSec,
    ph_settled: node1State.phSettled,
    sampling_state: node1State.samplingState,
    sampling_mode: node1State.samplingMode,
    pump_fill_status: node1State.pumpFillStatus,
    pump_drain_status: node1State.pumpDrainStatus,
    drain_seq: node1State.drainSeq,
    water_mode: node1State.waterMode, // firmware mengirim field ini (node1-water.ino); kolom Mode di log aktuator
    water_level_valid: node1State.waterLevelValid,
    timestamp: new Date().toISOString(),
  };

  client.publish('sinila/node1/telemetry', JSON.stringify(payload), { qos: 0 });
}

function publishNode2Telemetry() {
  const payload = {
    node_id: 'node2',
    feed_amount: node2State.feedAmount,
    feed_level: node2State.feedLevelDistanceCm,
    override_status: node2State.overrideStatus,
    duration_seconds: node2State.durationSeconds,
    do_estimated: node2State.doEstimated,
    do_status: node2State.doStatus,
    gating_passed: node2State.gatingPassed,
    schedule_enabled: node2State.scheduleEnabled,
    ntp_synced: node2State.ntpSynced,
    timestamp: new Date().toISOString(),
  };

  client.publish('sinila/node2/telemetry', JSON.stringify(payload), { qos: 0 });
}

function startPeriodicTelemetry() {
  setInterval(() => {
    publishNode1Telemetry();
  }, TELEMETRY_INTERVAL_MS);

  // Skenario smart water: node2 dibungkam (fokus pengujian smart water partner).
  if (!SMART_WATER) {
    setInterval(() => {
      publishNode2Telemetry();
    }, 15000);
  }

  setInterval(() => {
    client.publish('sinila/node1/status', 'online', { qos: 1 });
    if (!SMART_WATER) {
      client.publish('sinila/node2/status', 'online', { qos: 1 });
    }
    client.publish('sinila/node3/status', 'online', { qos: 1 });
  }, 30000);

  publishNode1Telemetry();
  if (!SMART_WATER) {
    publishNode2Telemetry();
  }
  console.log('[Simulator] Real-time telemetry publication loops started.');
}

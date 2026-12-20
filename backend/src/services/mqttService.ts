import mqtt, { MqttClient } from 'mqtt';
import { config } from '../config/unifiedConfig';
import prisma from '../config/prisma';
import { WaterQualityRepository } from '../repositories/WaterQualityRepository';
import { FeedingLogRepository } from '../repositories/FeedingLogRepository';
import { AppetiteRepository } from '../repositories/AppetiteRepository';
import { LeftoverRepository } from '../repositories/LeftoverRepository';
import { SnapshotRepository } from '../repositories/SnapshotRepository';
import { NodeStatusRepository } from '../repositories/NodeStatusRepository';
import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';
import { FeedingScheduleRepository } from '../repositories/FeedingScheduleRepository';
import { CalibrationRepository } from '../repositories/CalibrationRepository';
import { ThresholdRepository } from '../repositories/ThresholdRepository';
import { scoreAppetite } from './appetiteScoringService';
import { MODE_UJI } from '../utils/modeUji';
import {
  WaterQualityPayload,
  FeedingPayload,
  AppetitePayload,
  SnapshotDonePayload,
  CalibrationCommand,
  Node1SamplingConfig,
  Node1PumpCommand,
} from '../types';

const TOPICS = {
  WATER_QUALITY:  'sinila/node1/telemetry',
  FEEDING:        'sinila/node2/telemetry',
  APPETITE:       'sinila/node3/cv/appetite',
  // Phase 4A: backend jadi publisher (bukan lagi subscriber) — lihat publishLeftoverResult
  LEFTOVER:       'sinila/node3/cv/leftover',
  // Phase 4C: burst inferensi appetite on-demand dari orkestrator sesi pakan
  CV_COMMAND:     'sinila/node3/cv/command',
  SNAPSHOT_DONE:  'sinila/node3/snapshot/done',
  SNAPSHOT_READY: 'sinila/node3/snapshot/ready',
  NODE_STATUS:    'sinila/+/status',
  VALVE_CMD:      'sinila/node1/valve/command',
  FEED_CMD:       'sinila/node2/feed/command',
  SNAPSHOT_CMD:   'sinila/node3/snapshot/command',
  PANTILT_CMD:    'sinila/node2/pantilt/command',
  DURATION_CMD:   'sinila/node2/duration/command',
  ANGLE_CMD:      'sinila/node2/angle/command',
  SCHEDULE_CMD:   'sinila/node2/schedule/command',
  SCHEDULE_TIMES: 'sinila/node2/schedule/times',
  MODE_CMD:       'sinila/node1/mode/command',
  THRESHOLD_CMD:  'sinila/node1/threshold/command',
  CALIBRATION_CMD: 'sinila/node1/calibration/command',
  SAMPLING_CMD:   'sinila/node1/sampling/command',
  PUMP_CMD:       'sinila/node1/pump/command',
  CV_CONTROL:     'sinila/node3/cv/control',
  DATASET_CMD:    'sinila/node3/dataset/command',
};

// Jendela tunggu konfirmasi dispense dari node2. Dispense terlama = FEED_HOLD_MS
// (default 3 s) + 500 ms tutup servo + pembacaan ultrasonik; 15 s memberi kelonggaran
// untuk jitter WiFi tanpa membuat dosis yang gagal tercatat terlalu lama.
const FEED_CONFIRM_MS = 15_000;

/**
 * Apakah pesan ini konfirmasi dispense, bukan heartbeat?
 * Counter TURUN = node reboot (feed_amount reset ke 0), bukan dispense — baris
 * berikutnya yang naik dari 0 barulah event nyata.
 * Diekspor supaya bisa diuji tanpa MQTT/DB (lihat scripts/check-feed-event.ts).
 */
export function isDispense(prev: number | null, cur: number | null): boolean {
  if (cur == null || prev == null) return false;
  return cur > prev;
}

/**
 * Pembilang FCR skripsi. Dibekukan pada saat insert (bukan dihitung ulang saat
 * dibaca) supaya kalibrasi gram/detik yang diubah di tengah trial 2-3 minggu
 * tidak diam-diam mengubah gram sesi-sesi lampau — kalau tidak, angka FCR di
 * skripsi akan bergerak tanpa ada data baru.
 * `null` = "tidak diketahui" (durasi absen atau belum dikalibrasi) — BUKAN 0,
 * karena 0 berarti "diberi 0 gram" dan itu memalsukan FCR.
 * Diekspor untuk diuji tanpa MQTT/DB (lihat scripts/check-feed-grams.ts).
 */
export function computeFeedGrams(
  feedEvent: string | null,
  durationSeconds: number | null,
  feedGramPerSecond: number,
): number | null {
  if (feedEvent === null) return null; // heartbeat, bukan dispense nyata
  if (durationSeconds == null || feedGramPerSecond <= 0) return null; // belum dikalibrasi
  return durationSeconds * feedGramPerSecond;
}

export class MqttService {
  private client: MqttClient | null = null;
  // Phase 4C: feedingSessionService daftar di sini untuk terima hasil appetite in-process
  private onAppetiteCallback?: (payload: AppetitePayload) => void;
  // Perintah dispense yang backend keluarkan sendiri, menunggu konfirmasi counter node2.
  private pendingFeed = new Map<string, { trigger: string; timer: NodeJS.Timeout }>();

  constructor(
    private waterQualityRepo: WaterQualityRepository,
    private feedingLogRepo: FeedingLogRepository,
    private appetiteRepo: AppetiteRepository,
    private leftoverRepo: LeftoverRepository,
    private snapshotRepo: SnapshotRepository,
    private nodeStatusRepo: NodeStatusRepository,
    private settingsRepo: SystemSettingsRepository,
    private scheduleRepo: FeedingScheduleRepository,
    private calibrationRepo: CalibrationRepository,
    private thresholdRepo: ThresholdRepository,
  ) {}

  connect(): void {
    this.client = mqtt.connect(config.mqtt.url, {
      username: config.mqtt.username,
      password: config.mqtt.password,
      will: {
        topic: 'sinila/backend/status',
        payload: Buffer.from('offline'),
        qos: 1,
        retain: true,
      },
    });

    this.client.on('connect', () => {
      console.log('[MQTT] Connected to broker:', config.mqtt.url);

      this.client!.subscribe(
        [
          TOPICS.WATER_QUALITY,
          TOPICS.FEEDING,
          TOPICS.APPETITE,
          TOPICS.SNAPSHOT_DONE,
          TOPICS.NODE_STATUS,
        ],
        (err) => {
          if (err) console.error('[MQTT] Subscribe error:', err);
          else console.log('[MQTT] Subscribed to telemetry topics');
        },
      );
      if (MODE_UJI) {
        this.client!.subscribe(['sinila/test/+/uji', 'sinila/test/+/log'], (err) => {
          if (err) console.error('[MQTT] Subscribe MODE_UJI error:', err);
          else console.log('[MQTT] MODE_UJI: event pewaktu firmware (sinila/test/#) dicetak ke log');
        });
      }

      this.client!.publish('sinila/backend/status', 'online', { qos: 1, retain: true });

      this.republishScheduleOnReconnect().catch((err) => {
        console.error('[MQTT] Republish schedule failed:', err);
      });
    });

    this.client.on('message', (topic: string, message: Buffer) => {
      this.handleMessage(topic, message).catch((err) => {
        console.error('[MQTT] Error handling message:', err);
      });
    });

    this.client.on('error', (err) => {
      console.error('[MQTT] Connection error:', err);
    });

    this.client.on('reconnect', () => {
      console.log('[MQTT] Reconnecting...');
    });
  }

  private async republishScheduleOnReconnect(): Promise<void> {
    const entries = await this.scheduleRepo.findAll();
    if (entries.length === 0) return;
    const schedules = entries.map((e) => ({ hour: e.hour, minute: e.minute }));
    this.publishScheduleTimesCommand(schedules);
    console.log(`[MQTT] Republished ${schedules.length} schedule entries to Node 2`);
  }

  private async handleMessage(topic: string, message: Buffer): Promise<void> {
    const uji = topic.match(/^sinila\/test\/([^/]+)\/(uji|log)$/);
    if (uji) {
      console.log(`[UJI ${uji[1]}${uji[2] === 'log' ? ' serial' : ''}] ${message.toString()}`);
      return;
    }
    if (topic.match(/^sinila\/[^/]+\/status$/)) {
      await this.handleNodeStatus(topic, message.toString());
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(message.toString());
    } catch {
      console.warn('[MQTT] Malformed JSON on topic:', topic);
      return;
    }

    switch (topic) {
      case TOPICS.WATER_QUALITY:
        await this.handleWaterQuality(payload as WaterQualityPayload);
        break;
      case TOPICS.FEEDING:
        await this.handleFeeding(payload as FeedingPayload);
        break;
      case TOPICS.APPETITE:
        await this.handleAppetite(payload as AppetitePayload);
        break;
      case TOPICS.SNAPSHOT_DONE:
        await this.handleSnapshotDone(payload as SnapshotDonePayload);
        break;
    }
  }

  private async handleWaterQuality(payload: WaterQualityPayload): Promise<void> {
    if (!payload.node_id) return;

    await prisma.waterQualityTelemetry.create({
      data: {
        nodeId:           payload.node_id,
        mq135Adc:         payload.mq135_adc         ?? null,
        mq135Voltage:     payload.mq135_voltage      ?? null,
        mq135Rs:          payload.mq135_rs           ?? null,
        mq135Ratio:       payload.mq135_ratio        ?? null,
        ammoniaPpm:       payload.ammonia_ppm        ?? null,
        ammoniaStatus:    payload.ammonia_status     ?? null,
        phVoltage:        payload.ph_voltage         ?? null,
        phValue:          payload.ph_value           ?? null,
        temperatureValue: payload.temperature_value  ?? null,
        boxTemperature:   payload.box_temperature    ?? null,
        turbidityAdc:     payload.turbidity_adc      ?? null,
        turbidityVoltage: payload.turbidity_voltage  ?? null,
        turbidityStatus:  payload.turbidity_status   ?? null,
        waterLevel:       payload.water_level        ?? null,
        valveIsiStatus:   payload.valve_isi_status   ?? null,
        valveKurasStatus: payload.valve_kuras_status ?? null,
        waterMode:        payload.water_mode          ?? null,
        statusKolam:      payload.status_kolam        ?? null,
        phAgeSec:         payload.ph_age_sec          ?? null,
        phSettled:        payload.ph_settled          ?? null,
        samplingState:    payload.sampling_state      ?? null,
        samplingMode:     payload.sampling_mode       ?? null,
        pumpFillStatus:   payload.pump_fill_status    ?? null,
        pumpDrainStatus:  payload.pump_drain_status   ?? null,
        drainSeq:         payload.drain_seq           ?? null,
        waterLevelValid:  payload.water_level_valid   ?? null,
        recordedAt:       payload.timestamp ? new Date(payload.timestamp) : new Date(),
      },
    });
  }

  private async handleFeeding(payload: FeedingPayload): Promise<void> {
    if (!payload.node_id) return;

    // Dibutuhkan baik untuk feedLevelPct maupun feedGrams di bawah — satu fetch saja.
    const settings = await this.settingsRepo.get();

    // B4 fix: convert raw cm to percentage
    let feedLevelPct: number | null = null;
    if (payload.feed_level != null && payload.feed_level >= 0) {
      const maxCm = settings.feedMaxDistanceCm;
      feedLevelPct = Math.min(100, Math.max(0, (1 - payload.feed_level / maxCm) * 100));
    }

    // Node2 memakai satu topic untuk heartbeat 30 detik DAN konfirmasi dispense —
    // payloadnya identik. Pembeda satu-satunya `feed_amount`: counter kumulatif yang
    // hanya naik di state MEASURING setelah servo benar-benar menutup (feeder.cpp:178),
    // dan naik walaupun ultrasonik error (level -1) sehingga kebal sensor rusak.
    const prev = await this.feedingLogRepo.findLatestByNode(payload.node_id);
    const feedEvent = this.classifyFeedEvent(
      payload.node_id,
      prev?.feedAmount ?? null,
      payload.feed_amount ?? null,
    );
    const durationSeconds = payload.duration_seconds ?? null;

    await this.feedingLogRepo.create({
      nodeId:          payload.node_id,
      feedAmount:      payload.feed_amount     ?? null,
      feedLevel:       feedLevelPct,
      overrideStatus:  payload.override_status ?? false,
      durationSeconds,
      doEstimated:     payload.do_estimated    ?? null,
      doStatus:        payload.do_status       ?? null,
      gatingPassed:    payload.gating_passed   ?? null,
      scheduleEnabled: payload.schedule_enabled ?? true,  // B5 fix
      feedEvent,
      feedGrams:       computeFeedGrams(feedEvent, durationSeconds, settings.feedGramPerSecond),
      recordedAt:      payload.timestamp ? new Date(payload.timestamp) : new Date(),
    });
  }

  /**
   * null = heartbeat, bukan pemberian pakan.
   * Counter TURUN berarti node reboot (feed_amount reset ke 0), bukan dispense —
   * baris berikutnya yang naik dari 0 barulah event nyata. Baris heartbeat tetap
   * disimpan justru supaya counter terakhir terekam, sehingga perbandingan ini
   * tetap benar setelah backend restart tanpa perlu menyimpan state di memori.
   */
  private classifyFeedEvent(nodeId: string, prev: number | null, cur: number | null): string | null {
    if (!isDispense(prev, cur)) return null;
    // Dispense yang backend sendiri perintahkan: pakai pemicu aslinya, dan batalkan
    // timer 'unconfirmed' karena node sudah mengonfirmasi.
    const pending = this.pendingFeed.get(nodeId);
    if (pending) {
      clearTimeout(pending.timer);
      this.pendingFeed.delete(nodeId);
      return pending.trigger;
    }
    return 'schedule';
  }

  /**
   * Dispense yang diperintahkan backend wajib dikonfirmasi kenaikan `feed_amount`.
   * Bila dalam FEED_CONFIRM_MS tak ada konfirmasi, catat 'unconfirmed' — node bisa
   * reboot di tengah dispense (servo sudah membuka tapi crash sebelum MEASURING),
   * dan itu TIDAK boleh dianggap sukses oleh loop pakan adaptif.
   */
  private markFeedPending(nodeId: string, trigger: string): void {
    const existing = this.pendingFeed.get(nodeId);
    if (existing) clearTimeout(existing.timer);
    const timer = setTimeout(() => {
      this.pendingFeed.delete(nodeId);
      console.warn(`[MQTT] Dispense '${trigger}' di ${nodeId} tidak dikonfirmasi dalam ${FEED_CONFIRM_MS}ms`);
      this.feedingLogRepo
        .create({ nodeId, feedEvent: 'unconfirmed' })
        .catch((e) => console.error('[MQTT] Gagal mencatat dosis unconfirmed:', e));
    }, FEED_CONFIRM_MS);
    this.pendingFeed.set(nodeId, { trigger, timer });
  }

  private async handleAppetite(payload: AppetitePayload): Promise<void> {
    if (!payload.node_id || !payload.score) return;

    // Phase 7 (PLAN §6): bila firmware mengirim probs mentah, backend jadi otoritas —
    // hitung ulang score/confidence dengan ambang DB, bukan pakai hasil edge apa adanya.
    // `probs` absen = firmware lama masih terpasang -> backward compatible, pakai nilai edge.
    let score = payload.score;
    let confidence = payload.confidence;
    if (Array.isArray(payload.probs) && payload.probs.length > 0) {
      const settings = await this.settingsRepo.get();
      const rescored = scoreAppetite(
        payload.probs,
        settings.appetiteTau,
        settings.appetiteFreqHigh,
        settings.appetiteFreqMed,
      );
      score = rescored.score;
      confidence = rescored.confidence;
    }

    await this.appetiteRepo.create({
      nodeId:     payload.node_id,
      score,
      confidence,
      sessionId:  payload.session_id ?? null,
      // `frames` tidak ada di wire (PLAN §2) — diturunkan dari panjang probs, yaitu
      // JUMLAH FRAME VALID yang benar-benar dikirim, bukan jumlah frame yang diminta
      // (appetiteFrames di DB): firmware hanya push p ke array saat capture+infer sukses.
      probs:      payload.probs ?? [],
      frames:     payload.probs?.length ?? null,
      edgeTau:    payload.tau ?? null,
      recordedAt: payload.timestamp ? new Date(payload.timestamp) : new Date(),
    });

    // Phase 4C: notifikasi orkestrator sesi pakan (in-process, pola handleSnapshotDone) —
    // teruskan score/confidence hasil re-score backend, bukan payload edge mentah.
    this.onAppetiteCallback?.({ ...payload, score, confidence });
  }

  setOnAppetite(cb: (payload: AppetitePayload) => void): void {
    this.onAppetiteCallback = cb;
  }

  private async handleSnapshotDone(payload: SnapshotDonePayload): Promise<void> {
    if (!payload.node_id) return;

    console.log(
      `[MQTT] Snapshot done: node=${payload.node_id} status=${payload.status}`,
    );

    if (payload.session_id) {
      const record = await this.snapshotRepo.findBySessionId(payload.session_id);
      if (record) {
        // Broadcast snapshot lengkap ke frontend via MQTT
        const backendHost = process.env.BACKEND_PUBLIC_URL ?? 'http://localhost';
        const snapPayload = JSON.stringify({
          snapshotId: record.id,
          nodeId: record.nodeId,
          filename: record.filename,
          url: `${backendHost}/uploads/snapshots/${record.filename}`,
          mode: record.mode,
          triggerReason: record.triggerReason,
          sessionId: record.sessionId,
          phValue: record.phValue,
          temperatureValue: record.temperatureValue,
          uploadedAt: record.uploadedAt.toISOString(),
        });
        this.client?.publish(TOPICS.SNAPSHOT_READY, snapPayload, { qos: 0 });
        console.log(`[MQTT] Snapshot ready broadcast: session_id=${payload.session_id}`);
      } else {
        console.warn(`[MQTT] snapshot/done: session_id ${payload.session_id} not found in DB`);
      }
    }
  }

  private async handleNodeStatus(topic: string, statusStr: string): Promise<void> {
    const nodeId = topic.split('/')[1];
    const status = statusStr.trim() === 'online' ? 'online' : 'offline';
    // recordedAt eksplisit dari jam proses Node (bukan @default(now()) Postgres):
    // saat demo FAKETIME aktif, hanya backend/simulator yang digeser — kontainer db
    // tetap jam asli, sehingga default DB membuat status "loncat" ke tanggal nyata.
    await this.nodeStatusRepo.create({ nodeId, status, recordedAt: new Date() });
    console.log(`[MQTT] Node status: ${nodeId} -> ${status}`);

    if (status === 'online' && nodeId === 'node1') {
      try {
        const calib = await this.calibrationRepo.findOrDefault('node1');
        this.publishCalibrationCommand('node1', {
          ph_v4:           calib.ph_v4,
          ph_v7:           calib.ph_v7,
          ph_v10:          calib.ph_v10,
          mq135_r0:        calib.mq135_r0,
          mq135_rl:        calib.mq135_rl,
          tinggi_sensor:   calib.tinggi_sensor,
          mq135_reg_a:     calib.mq135_reg_a,
          mq135_reg_b:     calib.mq135_reg_b,
          mq135_warmup_ms: calib.mq135_warmup_ms,
        });
        console.log('[MQTT] Calibration restored to node1');
      } catch (err) {
        console.error('[MQTT] Failed to restore calibration:', err);
      }

      // Phase 8 (PLAN §4 W-BE #4, D4): republish threshold + timeout di blok yang sama
      // dengan restore kalibrasi — firmware simpan keduanya di RAM, hilang saat reboot.
      try {
        const threshold = await this.thresholdRepo.findOrDefault('node1');
        this.publishThresholdCommand('node1', {
          batas_atas:       threshold.batas_atas,
          batas_bawah:      threshold.batas_bawah,
          batas_nh3:        threshold.batas_nh3,
          batas_kotor:      threshold.batas_kotor,
          batas_bersih:     threshold.batas_bersih,
          timeout_isi_ms:   threshold.timeout_isi_ms,
          timeout_kuras_ms: threshold.timeout_kuras_ms,
        });
        console.log('[MQTT] Threshold restored to node1');
      } catch (err) {
        console.error('[MQTT] Failed to restore threshold:', err);
      }
    }
  }

  // Phase 8 (PLAN §2.1, D2/D3): `autoDrain` opsional — undefined = tak dikirim sama
  // sekali (perilaku lama, kontrol valve manual tak berubah). true/false = mulai/batalkan
  // state machine kuras->isi (firmware menolak bila g_mode != AUTO).
  publishValveCommand(nodeId: string, openIsi: boolean, openKuras: boolean, autoDrain?: boolean): void {
    if (!this.client) return;
    const payload = JSON.stringify({
      node_id: nodeId,
      open_isi: openIsi,
      open_kuras: openKuras,
      ...(autoDrain !== undefined ? { auto_drain: autoDrain } : {}),
      timestamp: new Date().toISOString(),
    });
    this.client.publish(TOPICS.VALVE_CMD, payload, { qos: 1 });
  }

  publishModeCommand(nodeId: string, mode: 'AUTO' | 'MANUAL'): void {
    if (!this.client) return;
    const topic = `sinila/${nodeId}/mode/command`;
    const payload = JSON.stringify({ node_id: nodeId, mode, timestamp: new Date().toISOString() });
    this.client.publish(topic, payload, { qos: 1 });
  }

  publishFeedingOverride(nodeId: string, override: boolean, reason?: string): void {
    if (!this.client) return;
    const payload = JSON.stringify({ node_id: nodeId, override, reason, timestamp: new Date().toISOString() });
    this.client.publish(TOPICS.FEED_CMD, payload, { qos: 1 });
  }

  // `trigger` hanya dipakai backend untuk atribusi log — payload MQTT ke firmware
  // tidak berubah sama sekali (kontrak node2 tetap `{node_id, manual_feed}`).
  publishManualFeedCommand(nodeId: string, trigger: 'manual' | 'adaptive' = 'manual'): void {
    if (!this.client) return;
    const payload = JSON.stringify({ node_id: nodeId, manual_feed: true, timestamp: new Date().toISOString() });
    this.client.publish(TOPICS.FEED_CMD, payload, { qos: 1 });
    this.markFeedPending(nodeId, trigger);
    console.log(`[MQTT] Published ${trigger} feed -> ${TOPICS.FEED_CMD}`);
  }

  // `inferenceType` menandai inferensi yang akan dijalankan atas snapshot ini
  // ('clarity' | 'leftover' | 'appetite'). Firmware asli mengabaikan field tak
  // dikenal, simulator memakainya untuk memilih pool gambar sampel.
  publishSnapshotRequest(nodeId: string, sessionId?: string, inferenceType?: 'clarity' | 'leftover' | 'appetite'): void {
    if (!this.client) return;
    const payload = JSON.stringify({
      node_id: nodeId,
      session_id: sessionId ?? '',
      ...(inferenceType ? { inference_type: inferenceType } : {}),
      timestamp: new Date().toISOString(),
    });
    this.client.publish(TOPICS.SNAPSHOT_CMD, payload, { qos: 1 });
  }

  publishPanTiltCommand(pan_angle: number, tilt_angle: number): void {
    if (!this.client) return;
    const payload = JSON.stringify({ pan_angle, tilt_angle, timestamp: new Date().toISOString() });
    this.client.publish(TOPICS.PANTILT_CMD, payload, { qos: 1 });
    console.log(`[MQTT] Published pan/tilt: pan=${pan_angle} tilt=${tilt_angle}`);
  }

  publishFeedingDuration(duration_seconds: number, session_id?: string): void {
    if (!this.client) return;
    const payload = JSON.stringify({ duration_seconds, session_id, timestamp: new Date().toISOString() });
    this.client.publish(TOPICS.DURATION_CMD, payload, { qos: 1 });
  }

  publishAngleCommand(dispense_angle: number): void {
    if (!this.client) return;
    const payload = JSON.stringify({ dispense_angle, timestamp: new Date().toISOString() });
    this.client.publish(TOPICS.ANGLE_CMD, payload, { qos: 1 });
    console.log(`[MQTT] Dispenser angle command: ${dispense_angle}°`);
  }

  publishScheduleCommand(enabled: boolean): void {
    if (!this.client) return;
    const payload = JSON.stringify({ enabled, timestamp: new Date().toISOString() });
    this.client.publish(TOPICS.SCHEDULE_CMD, payload, { qos: 1 });
  }

  publishScheduleTimesCommand(schedules: { hour: number; minute: number }[]): void {
    if (!this.client) return;
    const payload = JSON.stringify({ schedules, timestamp: new Date().toISOString() });
    this.client.publish(TOPICS.SCHEDULE_TIMES, payload, { qos: 1 });
    console.log(`[MQTT] Published schedule/times with ${schedules.length} entries`);
  }

  publishThresholdCommand(
    nodeId: string,
    thresholds: {
      batas_atas:       number;
      batas_bawah:      number;
      batas_nh3:        number;
      batas_kotor:      number;
      batas_bersih:     number;
      timeout_isi_ms?:   number;
      timeout_kuras_ms?: number;
    }
  ): void {
    if (!this.client) return;
    const payload = JSON.stringify({ node_id: nodeId, ...thresholds, timestamp: new Date().toISOString() });
    this.client.publish(TOPICS.THRESHOLD_CMD, payload, { qos: 1 });
  }

  publishCalibrationCommand(nodeId: string, calib: CalibrationCommand): void {
    if (!this.client) return;
    const payload = JSON.stringify({ node_id: nodeId, ...calib, timestamp: new Date().toISOString() });
    this.client.publish(TOPICS.CALIBRATION_CMD, payload, { qos: 1 });
    console.log(`[MQTT] Calibration published to ${nodeId}`);
  }

  publishIrLedControl(enabled: boolean): void {
    if (!this.client) return;
    const payload = JSON.stringify({ ir_led_enabled: enabled, timestamp: new Date().toISOString() });
    this.client.publish(TOPICS.CV_CONTROL, payload, { qos: 1 });
    console.log(`[MQTT] IR LED control: ${enabled ? 'ENABLED' : 'DISABLED'}`);
  }

  publishNode1SamplingConfig(cfg: Node1SamplingConfig): void {
    if (!this.client) return;
    // Firmware node1 hanya membaca key snake_case (`samples_per_day`, `rinse_ms`, dst —
    // node1-water.ino). Mengirim camelCase apa adanya = no-op senyap: API balas 200 OK
    // tapi firmware tak pernah menerapkan apa pun.
    const snake = Object.fromEntries(
      Object.entries(cfg).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), v]),
    );
    this.client.publish(TOPICS.SAMPLING_CMD, JSON.stringify(snake), { qos: 1 });
    console.log('[MQTT] Node1 sampling config published');
  }

  publishNode1PumpCommand(cmd: Node1PumpCommand): void {
    if (!this.client) return;
    this.client.publish(TOPICS.PUMP_CMD, JSON.stringify(cmd), { qos: 1 });
    console.log('[MQTT] Node1 pump command published');
  }

  // Phase 4A (keputusan #5): backend re-publish hasil inferensi leftover ke topik
  // lama era edge — payload identik, ws.ts frontend tak berubah.
  publishLeftoverResult(nodeId: string, detected: boolean, coveragePercent: number | null): void {
    if (!this.client) return;
    const payload = JSON.stringify({
      node_id: nodeId,
      detected,
      coverage_percent: coveragePercent ?? undefined,
    });
    this.client.publish(TOPICS.LEFTOVER, payload, { qos: 0 });
  }

  // Phase 4C: minta node3 menjalankan burst inferensi appetite.
  // Phase 7 (PLAN §5): frames/interval_ms opsional — dikirim dari DB ambang kalibrasi
  // saat pemanggil (feedingSessionService, burst-now) sudah punya settings; kalau
  // tak dikirim, firmware pakai default CV_DEFAULT_FRAMES/CV_DEFAULT_INTERVAL_MS.
  publishCvCommand(nodeId: string, sessionId: string, frames?: number, intervalMs?: number): void {
    if (!this.client) return;
    const payload = JSON.stringify({
      node_id: nodeId,
      phase: 'appetite',
      inference_type: 'appetite' as const,
      session_id: sessionId,
      ...(frames !== undefined ? { frames } : {}),
      ...(intervalMs !== undefined ? { interval_ms: intervalMs } : {}),
      timestamp: new Date().toISOString(),
    });
    this.client.publish(TOPICS.CV_COMMAND, payload, { qos: 1 });
    console.log(`[MQTT] CV appetite command sent: session_id=${sessionId}` +
      (frames !== undefined ? ` frames=${frames} interval_ms=${intervalMs}` : ''));
  }

  publishDatasetCollect(count: number, intervalMs: number, sessionId: string): void {
    if (!this.client) return;
    const payload = JSON.stringify({
      count: Math.min(Math.max(1, count), 100),  // clamp 1-100
      interval_ms: Math.max(2000, intervalMs),    // minimum 2 detik
      session_id: sessionId,
      timestamp: new Date().toISOString(),
    });
    this.client.publish(TOPICS.DATASET_CMD, payload, { qos: 1 });
    console.log(`[MQTT] Dataset collection started: ${count} frames, ${intervalMs}ms interval`);
  }
}

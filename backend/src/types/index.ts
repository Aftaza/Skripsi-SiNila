export interface JwtPayload {
  userId: string;
  email: string;
  role: string;
}

export interface MqttTelemetryPayload {
  node_id: string;
  timestamp?: string;
  [key: string]: unknown;
}

export interface WaterQualityPayload extends MqttTelemetryPayload {
  mq135_adc?:          number;
  mq135_voltage?:      number;
  mq135_rs?:           number;
  mq135_ratio?:        number;
  ammonia_ppm?:        number;
  ammonia_status?:     string;
  ph_voltage?:         number;
  ph_value?:           number;
  temperature_value?:  number;
  box_temperature?:    number;
  turbidity_adc?:      number;
  turbidity_voltage?:  number;
  turbidity_status?:   string;
  water_level?:        number;
  valve_isi_status?:   boolean;
  valve_kuras_status?: boolean;
  water_mode?:         string;
  status_kolam?:       string;
  ph_age_sec?:         number;
  ph_settled?:         boolean;
  sampling_state?:     string;
  sampling_mode?:      string;
  pump_fill_status?:   boolean;
  pump_drain_status?:  boolean;
  drain_seq?:          string;
  water_level_valid?:  boolean;
}

export interface FeedingPayload extends MqttTelemetryPayload {
  feed_amount?: number;
  feed_level?: number;
  override_status?: boolean;
  duration_seconds?: number;
  do_estimated?: number;
  do_status?: string;
  gating_passed?: boolean;
  schedule_enabled?: boolean;
  ntp_synced?: boolean;
}

export interface AppetitePayload extends MqttTelemetryPayload {
  score: string;
  confidence?: number;
  session_id?: string;
  // Phase 7 (PLAN §2) — BARU: probs per frame + tau edge saat burst. `frames`
  // TIDAK ada di wire — diturunkan dari probs.length (lihat mqttService.handleAppetite),
  // yaitu jumlah frame VALID (berhasil capture+infer), BUKAN jumlah frame yang diminta
  // (`g_cvFrames`/appetiteFrames) — keduanya beda saat ada frame gagal di firmware.
  probs?: number[];
  tau?: number;
}

// Phase 4A: edge tak lagi publish topik ini — backend jadi publisher (hasil ONNX).
// Payload shape dipertahankan identik era edge untuk kompatibilitas ws.ts frontend.
export interface LeftoverPayload extends MqttTelemetryPayload {
  detected: boolean;
  coverage_percent?: number;
}

export interface SnapshotDonePayload extends MqttTelemetryPayload {
  session_id?: string;
  status: string;
  storage: string;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: {
    message: string;
    context?: string;
  };
  meta?: {
    page?: number;
    limit?: number;
    total?: number;
  };
}

export interface CalibrationCommand {
  ph_v4?:           number;
  ph_v7?:           number;
  ph_v10?:          number;
  mq135_r0?:        number;
  mq135_rl?:        number;
  tinggi_sensor?:   number;
  mq135_reg_a?:     number;
  mq135_reg_b?:     number;
  mq135_warmup_ms?: number;
}

export interface Node1SamplingConfig {
  rinseMs?:       number;
  fillMs?:        number;
  settleMs?:      number;
  readMaxMs?:     number;
  drainMs?:       number;
  intervalMs?:    number;
  samplesPerDay?: number;
}

export interface Node1PumpCommand {
  pump?:   'fill' | 'drain';
  on?:     boolean;
  resume?: boolean;
}

export interface WaterClarityResult {
  status:       'BERSIH' | 'KERUH' | null;
  clarityIndex: number | null;
  metrics:      Record<string, number>;
}

export interface LeftoverResult {
  detected:        boolean;
  coveragePercent: number | null;
  metrics: {
    cells?:      number[];
    skipReason?: string;
  };
}

export interface WaterClarityRecord {
  id:               string;
  nodeId:           string;
  status:           string;
  clarityIndex:     number | null;
  snapshotFilename: string | null;
  metrics:          Record<string, number> | null;
  recordedAt:       string;
}

export interface CalibrationRecord {
  node_id:         string;
  ph_v4:           number;
  ph_v7:           number;
  ph_v10:          number;
  mq135_r0:        number;
  mq135_rl:        number;
  tinggi_sensor:   number;
  mq135_reg_a:     number;
  mq135_reg_b:     number;
  mq135_warmup_ms: number;
  updated_at:      string;
}

export interface ThresholdRecord {
  node_id:          string;
  batas_atas:       number;
  batas_bawah:      number;
  batas_nh3:        number;
  batas_kotor:      number;
  batas_bersih:     number;
  timeout_isi_ms:   number;
  timeout_kuras_ms: number;
  updated_at:       string;
}

// Phase 8 — GET /api/telemetry/actuator-log. Turunan riwayat state (LAG) dari
// water_quality_telemetry, BUKAN command log: mencatat transisi yang benar-benar
// terekam telemetry, bukan niat klik user (lihat WaterQualityRepository.ts).
export type ActuatorTransition = {
  recordedAt: string;
  actuator:   'valve_isi' | 'valve_kuras' | 'pump_fill' | 'pump_drain';
  toState:    boolean;
  waterMode:  string | null;
  waterLevel: number | null;
  drainSeq:   string | null;
};

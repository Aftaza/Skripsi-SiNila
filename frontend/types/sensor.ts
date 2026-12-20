export interface WaterQualityReading {
  id:               string;
  nodeId:           string;
  mq135Adc:         number | null;
  mq135Voltage:     number | null;
  mq135Rs:          number | null;
  mq135Ratio:       number | null;
  ammoniaPpm:       number | null;
  ammoniaStatus:    string | null;   // "BERSIH" | "TINGGI"
  phVoltage:        number | null;
  phValue:          number | null;
  temperatureValue: number | null;
  boxTemperature:   number | null;
  turbidityAdc:     number | null;
  turbidityVoltage: number | null;
  turbidityStatus:  string | null;   // "BERSIH" | "KOTOR"
  waterLevel:       number | null;
  valveIsiStatus:   boolean | null;
  valveKurasStatus: boolean | null;
  waterMode:        string | null;   // "AUTO" | "MANUAL"
  statusKolam:      'NORMAL' | 'WASPADA';
  // ── Phase 1: sidestream pH sampling rig ────────────────────────────
  phAgeSec:         number | null;   // seconds since last fresh pH sample
  phSettled:        boolean | null;  // was last pH read fully settled?
  samplingState:    string | null;   // "IDLE"|"RINSE"|"FILL"|"SETTLE"|"READ"|"DRAIN"
  samplingMode:     string | null;   // "AUTO" | "MANUAL" (pump test)
  pumpFillStatus:   boolean | null;  // FILL pump relay on/off
  pumpDrainStatus:  boolean | null;  // DRAIN pump relay on/off
  // ── Phase 8: auto-drain sequence + sensor validity (kontrak §2.3) ──
  drainSeq?:        string | null;   // "IDLE"|"DRAINING"|"FILLING"|"ABORTED"
  waterLevelValid?: boolean | null;
  recordedAt:       string;
}

// ── Phase 2: water clarity from Node3 camera (backend-computed) ───────
export interface WaterClarityReading {
  id:               string;
  nodeId:           string;            // "node3" (camera source; signal is about the pond)
  status:           'BERSIH' | 'KERUH';
  clarityIndex:     number | null;     // 0..100
  snapshotFilename: string | null;     // /uploads/snapshots/<filename>
  snapshotUrl?:     string | null;     // full URL if backend provides it
  metrics?:         Record<string, unknown> | null;
  recordedAt:       string;
}

// ── Phase 6: clarity snapshot schedule + drain recommendation ─────────
export interface ClaritySchedule {
  enabled: boolean;
  entries: { hour: number; minute: number }[];
}

export interface DrainRecommendation {
  date:               string;   // YYYY-MM-DD (WIB)
  keruhCount:         number;
  bersihCount:        number;
  dominant:           'KERUH' | 'BERSIH' | null;
  active:             boolean;
  acknowledgedStatus: 'drained' | 'false_positive' | null;
}

export interface ClaritySettings {
  batasKeruh:              number;     // clarityIndex ≤ this → KERUH
  batasBersih:             number;     // clarityIndex ≥ this → BERSIH (hysteresis)
  scheduleIntervalMinutes: number;     // scheduled clarity-capture cadence
  panPreset:               number | null;
  tiltPreset:              number | null;
  roi:                     { x: number; y: number; w: number; h: number } | null; // relative coords 0..1
  updatedAt?:              string;
}

export interface FeedingLog {
  id: string;
  nodeId: string;
  feedAmount: number | null;
  feedLevel: number | null;
  overrideStatus: boolean;
  durationSeconds: number | null;
  doEstimated: number | null;
  doStatus: 'DO_AMAN' | 'DO_KRITIS';
  gatingPassed: boolean;
  scheduleEnabled: boolean;
  ntpSynced: boolean;
  /**
   * null = heartbeat 30 detik, BUKAN pemberian pakan. Non-null = dispense nyata
   * sekaligus pemicunya. 'unconfirmed' = backend memerintahkan dosis tapi node2
   * tidak pernah mengonfirmasi (mis. reboot di tengah dispense) — jangan
   * diperlakukan sebagai berhasil.
   */
  feedEvent: 'schedule' | 'manual' | 'adaptive' | 'unconfirmed' | null;
  /**
   * Gram pakan sebenarnya (Phase 9) = durationSeconds x kalibrasi gram/detik yang
   * berlaku saat dosis dicatat, DIBEKUKAN. Ini pembilang FCR — jangan pakai
   * `feedAmount`, itu counter dispense sejak boot node2 (feeder.h:5), bukan gram.
   * null = dispenser belum dikalibrasi saat itu (BUKAN "0 gram").
   */
  feedGrams: number | null;
  recordedAt: string;
}

export interface AppetiteLog {
  id: string;
  nodeId: string;
  score: 'TINGGI' | 'SEDANG' | 'RENDAH';
  confidence: number;
  recordedAt: string;
}

// ── Phase 7: setting inferensi pakan — ambang appetite/leftover/loop adaptif
// dipindah dari firmware #define / env ke DB, diedit lewat tab Inferensi
// (kontrak §1.1 PLAN Phase 7) ───────────────────────────────────────────
export interface FeedingSettings {
  appetite: {
    tau:        number;  // 0.05–0.95, ambang P(ikan) per frame
    freqHigh:   number;  // 0.05–1.00, freq >= ini -> TINGGI
    freqMed:    number;  // 0.05–1.00, freqMed <= freq < freqHigh -> SEDANG (invarian: freqMed < freqHigh)
    frames:     number;  // 1–300 (default 180 ≈ 3,2 menit, menutupi jendela makan)
    intervalMs: number;  // 0–5000; 0 = back-to-back, inferensi ~1,1 s sudah jadi jeda alami
  };
  leftover: {
    enabled:       boolean;
    cellThreshold: number; // 0.05–0.99
    coverageMin:   number; // 1–48 (grid 8x6)
  };
  adaptiveFeeding: {
    enabled:       boolean;
    doseDurationS: number; // 1–30
    maxDoses:      number; // 1–20
    doseGapS:      number; // 10–3600
    // Phase 10 — kontrak beku §3.3 PLAN Mode Baseline Terkontrol. Default true = perilaku
    // identik sebelum Phase 10. Mati selama hari baseline uji penghematan pakan.
    stopEnabled:          boolean;
    doseSmoothingEnabled: boolean;
  };
  /** Kalibrasi dispenser (Phase 9). gramPerSecond 0 = belum dikalibrasi — seluruh
   *  perhitungan gram/FCR nonaktif. calibratedAt di-set server, bukan klien. */
  dispenser: {
    gramPerSecond: number;
    calibratedAt:  string | null;
  };
}

/** Satu burst appetite untuk kalibrasi (kontrak §1.2 PLAN Phase 7) — probs mentah per frame. */
export interface AppetiteBurst {
  id:         string;
  nodeId:     string;
  score:      'TINGGI' | 'SEDANG' | 'RENDAH';
  confidence: number;
  probs:      number[] | null;
  frames:     number | null;
  edgeTau:    number | null;
  label:      'TINGGI' | 'SEDANG' | 'RENDAH' | null;
  labeledAt:  string | null;
  recordedAt: string;
}

export interface AppetiteSweepRequest {
  tau?:      number[];
  freqHigh?: number[];
  freqMed?:  number[];
}

export interface AppetiteSweepResultRow {
  tau:          number;
  freqHigh:     number;
  freqMed:      number;
  macroF1:      number;
  exactAcc:     number;
  adjacentAcc:  number;
}

export interface AppetiteSweepResponse {
  nLabeled: number;
  best:     AppetiteSweepResultRow;
  grid:     AppetiteSweepResultRow[];
}

export interface LeftoverLog {
  id: string;
  nodeId: string;
  detected: boolean;
  coveragePercent: number;
  recordedAt: string;
}

// ── Phase 4: adaptive feeding session (F4) ─────────────────────────────
export interface FeedingSession {
  id: string;
  sessionId: string;
  nodeId: string;
  startedAt: string;
  endedAt: string | null;
  doseCount: number;
  totalDurationSeconds: number;
  stopReason: 'appetite_low' | 'leftover' | 'max_cap' | 'manual' | 'error' | null;
  metrics: Record<string, unknown> | null;
  // Phase 10 — kontrak beku §3.1/§3.2 PLAN Mode Baseline Terkontrol. Diturunkan otomatis
  // dari adaptiveStopEnabled saat sesi dibuat; satu-satunya cara operator memverifikasi
  // hari ini berjalan di mode yang benar sebelum hari itu terbuang.
  mode: 'adaptive' | 'baseline';
}

export interface CalibrationData {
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
  updated_at?:     string;
}

export interface CalibrationUpdatePayload {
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

// ── Phase 8: Node1 threshold + auto-drain timeout (kontrak §2.2) ──────
export interface ThresholdData {
  batas_atas:       number;
  batas_bawah:      number;
  batas_nh3:        number;
  batas_kotor:      number;
  batas_bersih:     number;
  timeout_isi_ms:   number;
  timeout_kuras_ms: number;
  updated_at?:      string;
}

/** Satu baris log aktuator — turunan riwayat state (LAG), bukan command log (kontrak §2.2). */
export interface ActuatorTransition {
  recordedAt: string;        // ISO-8601 UTC
  actuator:   'valve_isi' | 'valve_kuras' | 'pump_fill' | 'pump_drain';
  toState:    boolean;       // false→true = BUKA/NYALA
  waterMode:  string | null; // AUTO | MANUAL — konteks, bukan atribusi user
  waterLevel: number | null;
  drainSeq:   string | null;
}

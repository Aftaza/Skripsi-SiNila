// Kontrak REST /api/cycles — TERKUNCI, backend sedang dibangun tepat terhadap ini
// (lihat brief WORKER 4 / PLAN Kontrol Node1... — kontrak FCR & analytics siklus budidaya).
// Envelope: mengikuti konvensi lib/api.ts yang sudah ada (ApiResponse<T> = {success,data}),
// karena setiap endpoint lain di api.ts memakainya — kontrak REST mentah di brief tidak
// menuliskan envelope secara eksplisit, ini asumsi konsistensi, bukan fakta terverifikasi.


export interface CycleDto {
  id: string;
  name: string;
  fishType: 'nila' | 'lele';
  mode: 'baseline' | 'adaptive';
  seedCount: number;
  initialWeightG: number;
  targetFcr: number;
  feedingRatePercent: number;
  startedAt: string;
  endedAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface SampleDto {
  id: string;
  cycleId: string;
  sampledAt: string;
  fishCount: number;
  totalWeightG: number;
  avgWeightG: number;
  note: string | null;
}

export interface MortalityDto {
  id: string;
  cycleId: string;
  recordedAt: string;
  deadCount: number;
  avgWeightG: number | null;
  cause: string | null;
}

export type FcrStatus = 'ok' | 'no_calibration' | 'insufficient_samples' | 'no_growth';

/** Kunci alasan berhenti sesi adaptif — bukti utama skripsi (CV menghentikan pakan lebih awal). */
export type StopReasonKey = 'appetite_low' | 'leftover' | 'max_cap' | 'manual' | 'error';

export interface FcrMetrics {
  cycleId: string;
  status: FcrStatus;
  gramPerSecond: number;
  calibratedAt: string | null;
  days: number;
  feedGrams: number;
  feedRowsMissingGrams: number;
  seedCount: number;
  aliveCount: number;
  deadCount: number;
  initialBiomassG: number;
  currentBiomassG: number;
  deadBiomassG: number;
  gainG: number;
  fcr: number | null;
  targetFcr: number;
  avgWeightG: number | null;
  sgrPercentPerDay: number | null;
  adgG: number | null;
  survivalPercent: number;
  series: { date: string; biomassG: number; avgWeightG: number; cumFeedG: number; fcr: number | null }[];
  feedDaily: { date: string; actualG: number; baselineG: number | null }[];
  stopReasons: { reason: string; count: number }[];
}

export interface CycleComparison {
  cycleId: string;
  name: string;
  mode: 'baseline' | 'adaptive';
  days: number;
  feedGrams: number;
  gainG: number;
  fcr: number | null;
  sgrPercentPerDay: number | null;
  survivalPercent: number;
  baselineGrams: number | null;
  savingsPercent: number | null;
}

// ── Kalibrasi dispenser — pindah dari localStorage ke blok `dispenser` pada
// GET/PUT /api/feeding-settings (kontrak brief). gramPerSecond 0 = belum dikalibrasi. ──
export interface DispenserCalibration {
  gramPerSecond: number;
  calibratedAt: string | null;
}

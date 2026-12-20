import { z } from 'zod';

export const feedingOverrideSchema = z.object({
  nodeId: z.string().min(1, 'nodeId is required'),
  override: z.boolean(),
  reason: z.string().optional(),
});

export const valveControlSchema = z.object({
  nodeId: z.string().min(1, 'nodeId is required'),
  open_isi: z.boolean(),
  open_kuras: z.boolean(),
});

export const modeControlSchema = z.object({
  nodeId: z.string().min(1, 'nodeId is required'),
  mode: z.enum(['AUTO', 'MANUAL']),
});

export const snapshotRequestSchema = z.object({
  nodeId: z.string().min(1, 'nodeId is required'),
  session_id: z.string().optional(),
  inference_type: z.enum(['clarity', 'leftover', 'appetite']).optional(),
});

export const panTiltSchema = z.object({
  pan_angle:  z.number().int().min(0).max(180),
  tilt_angle: z.number().int().min(0).max(180),  // B7 fix: was 90
});

export const feedingDurationSchema = z.object({
  duration_seconds: z.number().int().min(1).max(60),
  session_id: z.string().optional(),
});

export const feedingScheduleSchema = z.object({
  enabled: z.boolean(),
});

export const feedingManualSchema = z.object({
  nodeId: z.string().min(1, 'nodeId is required'),
});

export const settingsSchema = z.object({
  feedMaxDistanceCm: z.number().min(1).max(100),
});

export const inferenceSettingsSchema = z.object({
  clarityEnabled: z.boolean().optional(),
  leftoverEnabled: z.boolean().optional(),
});

export const feedingScheduleTimesSchema = z.object({
  schedules: z.array(z.object({
    hour:   z.number().int().min(0).max(23),
    minute: z.number().int().min(0).max(59),
  })).min(1).max(8),
});

export const thresholdSchema = z.object({
  nodeId:           z.string().min(1),
  batas_atas:       z.number().min(0).max(110),
  batas_bawah:      z.number().min(0).max(110),
  batas_nh3:        z.number().min(0).max(10),
  batas_kotor:      z.number().int().min(0).max(32767),
  batas_bersih:     z.number().int().min(0).max(32767),
  // Phase 8 (PLAN §2.1/§4 W-BE #1): timeout fallback sequence kuras->isi node1.
  timeout_isi_ms:   z.number().int().min(60_000).max(21_600_000),
  timeout_kuras_ms: z.number().int().min(60_000).max(21_600_000),
});

// Phase 8 (PLAN §2.2) — POST /api/control/node1/auto-drain
export const autoDrainSchema = z.object({
  start: z.boolean(),
});

export const irLedControlSchema = z.object({
  enabled: z.boolean(),
});

export const dispenserAngleSchema = z.object({
  dispense_angle: z.number().int().min(0).max(180),
});

export const datasetCollectSchema = z.object({
  count: z.number().int().min(1).max(100),
  intervalMs: z.number().int().min(2000).max(30000).default(5000),
  sessionId: z.string().min(1),
});

export const node1SamplingSchema = z.object({
  samplesPerDay: z.number().int().min(1).max(720).optional(),
  rinseMs:       z.number().int().min(1000).optional(),
  fillMs:        z.number().int().min(1000).optional(),
  settleMs:      z.number().int().min(1000).optional(),
  readMaxMs:     z.number().int().min(1000).optional(),
  drainMs:       z.number().int().min(1000).optional(),
  intervalMs:    z.number().int().min(120000).optional(),
}).refine((d) => Object.keys(d).length > 0, { message: 'At least one sampling param required' });

export const node1PumpSchema = z.union([
  z.object({ resume: z.literal(true) }),
  z.object({
    pump: z.enum(['fill', 'drain']),
    on:   z.boolean(),
  }),
]);

// Phase 6: jadwal burst snapshot kejernihan — slot wajib 09:00–15:00 WIB, maks 3, no-dup.
export const claritySchedulePutSchema = z.object({
  enabled: z.boolean(),
  entries: z.array(z.object({
    hour:   z.number().int().min(9).max(15),
    minute: z.number().int().min(0).max(59),
  })).max(3),
}).refine(
  (d) => d.entries.every((e) => e.hour < 15 || (e.hour === 15 && e.minute === 0)),
  { message: 'Slot harus dalam rentang 09:00–15:00 WIB' },
).refine(
  (d) => new Set(d.entries.map((e) => `${e.hour}:${e.minute}`)).size === d.entries.length,
  { message: 'Slot tidak boleh duplikat' },
);

export const drainAckSchema = z.object({
  status: z.enum(['drained', 'false_positive']),
});

// Phase 7 (PLAN §1.1) — kalibrasi ambang appetite/leftover/loop adaptif.
// PUT menerima subset; invarian freqMed < freqHigh divalidasi di service
// (butuh nilai efektif gabungan input+DB, bukan sekadar dua field dalam satu body).
export const feedingSettingsPutSchema = z.object({
  appetite: z.object({
    tau:        z.number().min(0.05).max(0.95).optional(),
    freqHigh:   z.number().min(0.05).max(1.00).optional(),
    freqMed:    z.number().min(0.05).max(1.00).optional(),
    // Batas lama 1-20 / 200-5000 tertinggal dari sebelum burst diperpanjang.
    // Default DB kini 180 frame & interval 0 (inferensi ~1,1 s sudah jadi jeda
    // alami 0,94 fps), jadi batas lama menolak nilai defaultnya sendiri dgn 400.
    frames:     z.number().int().min(1).max(300).optional(),
    intervalMs: z.number().int().min(0).max(5000).optional(),
  }).optional(),
  leftover: z.object({
    enabled:       z.boolean().optional(),
    cellThreshold: z.number().min(0.05).max(0.99).optional(),
    coverageMin:   z.number().int().min(1).max(48).optional(),
  }).optional(),
  adaptiveFeeding: z.object({
    enabled:        z.boolean().optional(),
    doseDurationS:  z.number().int().min(1).max(30).optional(),
    maxDoses:       z.number().int().min(1).max(20).optional(),
    doseGapS:       z.number().int().min(10).max(3600).optional(),
    // Tanpa dua baris ini zod membuang sakelar mode (adaptif/baseline) diam-diam dan PUT tetap 200.
    stopEnabled:          z.boolean().optional(),
    doseSmoothingEnabled: z.boolean().optional(),
  }).optional(),
  // Phase 9 — kalibrasi dispenser (gram per detik), pindah dari localStorage
  // frontend ke DB. Tanpa blok ini zod membuang key `dispenser` diam-diam dan
  // PUT balas 200 tanpa menyimpan apa pun. calibratedAt di-set server, bukan klien.
  dispenser: z.object({
    gramPerSecond: z.number().gt(0).lt(1000).optional(),
  }).optional(),
});

// Phase 7 (PLAN §1.2) — kalibrasi burst appetite
export const appetiteBurstsQuerySchema = z.object({
  page:  z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  labeled: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')),
});

export const appetiteBurstLabelSchema = z.object({
  label: z.enum(['TINGGI', 'SEDANG', 'RENDAH']).nullable(),
});

export const appetiteSweepSchema = z.object({
  tau:      z.array(z.number().min(0.05).max(0.95)).min(1).optional(),
  freqHigh: z.array(z.number().min(0.05).max(1.00)).min(1).optional(),
  freqMed:  z.array(z.number().min(0.05).max(1.00)).min(1).optional(),
});

export type ThresholdInput = z.infer<typeof thresholdSchema>;
export type SettingsInput = z.infer<typeof settingsSchema>;
export type FeedingScheduleTimesInput = z.infer<typeof feedingScheduleTimesSchema>;

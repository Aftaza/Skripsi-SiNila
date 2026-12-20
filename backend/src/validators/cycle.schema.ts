import { z } from 'zod';

// Domain siklus budidaya + FCR (skripsi). Pola sama control.schema.ts.

export const cycleCreateSchema = z.object({
  name:               z.string().min(1),
  fishType:           z.enum(['nila', 'lele']),
  mode:               z.enum(['baseline', 'adaptive']),
  seedCount:          z.number().int().min(1),
  initialWeightG:     z.number().positive(),
  targetFcr:          z.number().min(0.1).max(5).default(1.4),
  feedingRatePercent: z.number().min(0.1).max(20).default(5),
  // Opsional: tak semua siklus dimulai persis saat form disubmit (mis. entri retroaktif).
  startedAt:          z.coerce.date().optional(),
  notes:              z.string().optional(),
});

export const cycleCloseSchema = z.object({
  endedAt: z.coerce.date().optional(),
});

export const sampleCreateSchema = z.object({
  sampledAt:    z.coerce.date(),
  fishCount:    z.number().int().min(1),
  totalWeightG: z.number().positive(),
  note:         z.string().optional(),
});

export const mortalityCreateSchema = z.object({
  recordedAt: z.coerce.date(),
  deadCount:  z.number().int().min(1),
  avgWeightG: z.number().positive().optional(),
  cause:      z.string().optional(),
});

export const cycleIdParamSchema = z.object({ id: z.string().min(1) });
export const sampleIdParamSchema = z.object({ id: z.string().min(1), sampleId: z.string().min(1) });

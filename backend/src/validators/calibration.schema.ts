import { z } from 'zod';

export const calibrationSchema = z.object({
  ph_v4:           z.number().min(0).max(5).optional(),
  ph_v7:           z.number().min(0).max(5).optional(),
  ph_v10:          z.number().min(0).max(5).optional(),
  mq135_r0:        z.number().min(1).max(500).optional(),
  mq135_rl:        z.number().min(0.1).max(100).optional(),
  tinggi_sensor:   z.number().min(10).max(300).optional(),
  mq135_reg_a:     z.number().min(0.0001).max(10000).optional(),
  mq135_reg_b:     z.number().min(-100).max(-0.0001).optional(),
  mq135_warmup_ms: z.number().int().min(0).max(2 * 60 * 60 * 1000).optional(),
}).refine(
  (data) => Object.keys(data).length > 0,
  { message: 'Minimal satu field kalibrasi harus diisi' }
);

export type CalibrationInput = z.infer<typeof calibrationSchema>;

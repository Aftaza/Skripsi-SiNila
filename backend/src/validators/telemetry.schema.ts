import { z } from 'zod';

export const queryParamsSchema = z.object({
  nodeId: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  startDate: z.string().datetime({ offset: true }).optional(),
  endDate: z.string().datetime({ offset: true }).optional(),
});

export const nodeIdParamSchema = z.object({
  nodeId: z.string().min(1, 'nodeId is required'),
});

export const exportQueryParamsSchema = z.object({
  nodeId: z.string().optional(),
  startDate: z.string().datetime({ offset: true }),
  endDate: z.string().datetime({ offset: true }),
});

import { Router, Request, Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { SnapshotService } from '../services/snapshotService';
import { SnapshotRepository } from '../repositories/SnapshotRepository';
import { WaterClarityRepository } from '../repositories/WaterClarityRepository';
import { LeftoverRepository } from '../repositories/LeftoverRepository';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';
import { authMiddleware } from '../middleware/auth';

const upload = multer({ storage: multer.memoryStorage() });

const snapshotBodySchema = z.object({
  node_id: z.string().min(1, 'node_id is required'),
  mode: z.enum(['DAY', 'NIGHT']),
  trigger: z.enum(['manual', 'pre_feeding', 'post_feeding']).optional(),
  session_id: z.string().optional(),
  ph_value: z.coerce.number().optional(),
  temperature_value: z.coerce.number().optional(),
  uploaded_at: z.string().optional(),
});

export const createSnapshotRoutes = (
  service: SnapshotService,
  snapshotRepo: SnapshotRepository,
  clarityRepo: WaterClarityRepository,
  leftoverRepo: LeftoverRepository,
): Router => {
  const router = Router();

  // GET /api/snapshot/:filename/inference — hasil inferensi terbaru untuk snapshot ini (no auth)
  router.get(
    '/:filename/inference',
    asyncErrorWrapper(async (req: Request, res: Response) => {
      const { filename } = req.params;
      const [clarity, leftover] = await Promise.all([
        clarityRepo.findBySnapshotFilename(filename),
        leftoverRepo.findBySnapshotFilename(filename),
      ]);
      res.status(200).json({ success: true, data: { clarity: clarity ?? null, leftover: leftover ?? null } });
    }),
  );

  // GET /api/snapshot/ — list snapshots (with auth)
  router.get(
    '/',
    authMiddleware,
    asyncErrorWrapper(async (req: Request, res: Response) => {
      const {
        nodeId,
        startDate,
        endDate,
        page = '1',
        limit = '50',
        sessionId,
      } = req.query as Record<string, string | undefined>;

      const { data, total } = await snapshotRepo.findMany({
        nodeId,
        startDate,
        endDate,
        sessionId,
        page: parseInt(page),
        limit: Math.min(parseInt(limit), 500),
      });

      const backendHost = process.env.BACKEND_PUBLIC_URL ?? 'http://localhost';
      const mapped = data.map((s) => ({
        snapshotId: s.id,
        nodeId: s.nodeId,
        filename: s.filename,
        url: `${backendHost}/uploads/snapshots/${s.filename}`,
        mode: s.mode,
        triggerReason: s.triggerReason,
        sessionId: s.sessionId,
        phValue: s.phValue,
        temperatureValue: s.temperatureValue,
        uploadedAt: s.uploadedAt.toISOString(),
      }));

      res.status(200).json({
        success: true,
        data: mapped,
        meta: { page: parseInt(page), limit: Math.min(parseInt(limit), 500), total },
      });
    }),
  );

  // GET /api/snapshot/download-zip — download ZIP of snapshots (with auth)
  router.get(
    '/download-zip',
    authMiddleware,
    asyncErrorWrapper(async (req: Request, res: Response) => {
      const { nodeId, startDate, endDate } = req.query as Record<string, string | undefined>;
      await service.streamZip(res, { nodeId, startDate, endDate });
    }),
  );

  // POST /api/snapshot/upload — upload snapshot from node (no auth, node calls this)
  router.post(
    '/upload',
    upload.single('file'),
    asyncErrorWrapper(async (req: Request, res: Response) => {
      if (!req.file) {
        res.status(400).json({ success: false, error: { message: 'No file uploaded' } });
        return;
      }

      const parseResult = snapshotBodySchema.safeParse(req.body);
      if (!parseResult.success) {
        res.status(400).json({
          success: false,
          error: { message: parseResult.error.issues[0].message },
        });
        return;
      }

      const body = parseResult.data;

      try {
        const record = await service.saveSnapshot({
          nodeId: body.node_id,
          mode: body.mode,
          trigger: body.trigger,
          sessionId: body.session_id,
          phValue: body.ph_value,
          temperatureValue: body.temperature_value,
          uploadedAt: body.uploaded_at ? new Date(body.uploaded_at) : undefined,
          fileBuffer: req.file.buffer,
          mimetype: req.file.mimetype,
          fileSize: req.file.size,
        });

        // Phase 6: burst kejernihan — node3 hanya butuh 200, tidak ada SnapshotRecord.
        if ('clarityBurst' in record) {
          res.status(200).json({ success: true, data: { clarity_burst: true } });
          return;
        }

        res.status(200).json({
          success: true,
          data: {
            snapshot_id: record.id,
            filename: record.filename,
            uploadedAt: record.uploadedAt,
          },
        });
      } catch (err) {
        const e = err as { statusCode?: number; message?: string };
        res.status(e.statusCode || 500).json({
          success: false,
          error: { message: e.message || 'Internal Server Error' },
        });
      }
    }),
  );

  return router;
};

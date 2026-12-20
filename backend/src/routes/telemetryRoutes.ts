import { Router } from 'express';
import { WaterQualityController } from '../controllers/WaterQualityController';
import { FeedingController } from '../controllers/FeedingController';
import { AppetiteController } from '../controllers/AppetiteController';
import { LeftoverController } from '../controllers/LeftoverController';
import { NodeStatusRepository } from '../repositories/NodeStatusRepository';
import { WaterQualityRepository } from '../repositories/WaterQualityRepository';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';
import { authMiddleware } from '../middleware/auth';
import { queryParamsSchema } from '../validators/telemetry.schema';
import prisma from '../config/prisma';

export const createTelemetryRoutes = (
  waterQualityController: WaterQualityController,
  feedingController: FeedingController,
  appetiteController: AppetiteController,
  leftoverController: LeftoverController,
  nodeStatusRepository: NodeStatusRepository,
  waterQualityRepository: WaterQualityRepository,
): Router => {
  const router = Router();

  router.use(authMiddleware);

  // Water Quality (Node 1)
  router.get('/water-quality', asyncErrorWrapper((req, res) => waterQualityController.getHistory(req, res)));
  router.get('/water-quality/export', asyncErrorWrapper((req, res) => waterQualityController.exportCsv(req, res)));
  router.get('/water-quality/:nodeId', asyncErrorWrapper((req, res) => waterQualityController.getLatest(req, res)));

  // Feeding (Node 2)
  router.get('/feeding', asyncErrorWrapper((req, res) => feedingController.getHistory(req, res)));
  router.get('/feeding/:nodeId', asyncErrorWrapper((req, res) => feedingController.getLatest(req, res)));

  // Appetite (Node 3 — CV pre-feeding)
  router.get('/appetite', asyncErrorWrapper((req, res) => appetiteController.getHistory(req, res)));
  router.get('/appetite/:nodeId', asyncErrorWrapper((req, res) => appetiteController.getLatest(req, res)));

  // Leftover (Node 3 — CV post-feeding)
  router.get('/leftover', asyncErrorWrapper((req, res) => leftoverController.getHistory(req, res)));
  router.get('/leftover/:nodeId', asyncErrorWrapper((req, res) => leftoverController.getLatest(req, res)));

  // Inferensi gabungan (appetite + kejernihan + sisa pakan) untuk tabel Log Inferensi.
  // `value` sengaja TIDAK dinamai probabilitas: appetite mengirim confidence, clarity
  // mengirim P(bersih), leftover mengirim persentase luas area — tiga besaran berbeda,
  // jadi `unit` ikut dikirim supaya frontend tidak menyamakannya.
  // ponytail: gabung di memori, bukan VIEW/tabel union — pada skala data ini cukup.
  router.get(
    '/inference',
    asyncErrorWrapper(async (req, res) => {
      const { page, limit, startDate, endDate } = queryParamsSchema.parse(req.query);
      const where: { recordedAt?: { gte?: Date; lte?: Date } } = {};
      if (startDate || endDate) {
        where.recordedAt = {};
        if (startDate) where.recordedAt.gte = new Date(startDate);
        if (endDate) where.recordedAt.lte = new Date(endDate);
      }
      // Ambil page*limit teratas tiap tabel: cukup untuk memotong halaman ke-N dengan
      // benar setelah digabung, tanpa menarik seluruh tabel.
      const take = page * limit;
      const order = { recordedAt: 'desc' } as const;
      const [appetite, clarity, leftover, nAppetite, nClarity, nLeftover] = await Promise.all([
        prisma.appetiteLog.findMany({ where, orderBy: order, take }),
        prisma.waterClarityLog.findMany({ where, orderBy: order, take }),
        prisma.leftoverLog.findMany({ where, orderBy: order, take }),
        prisma.appetiteLog.count({ where }),
        prisma.waterClarityLog.count({ where }),
        prisma.leftoverLog.count({ where }),
      ]);

      const rows = [
        ...appetite.map((r) => ({
          id: r.id, kind: 'appetite', nodeId: r.nodeId, recordedAt: r.recordedAt,
          result: r.score, value: r.confidence, unit: 'confidence', source: 'edge',
        })),
        ...clarity.map((r) => ({
          id: r.id, kind: 'clarity', nodeId: r.nodeId, recordedAt: r.recordedAt,
          // clarityIndex = P(bersih) x 100, jadi pembagian ini eksak.
          result: r.status, value: r.clarityIndex != null ? r.clarityIndex / 100 : null,
          unit: 'p_bersih', source: 'backend',
        })),
        ...leftover.map((r) => ({
          id: r.id, kind: 'leftover', nodeId: r.nodeId, recordedAt: r.recordedAt,
          result: r.detected ? 'ADA_SISA' : 'BERSIH', value: r.coveragePercent,
          unit: 'coverage_percent', source: r.source ?? 'backend',
        })),
      ].sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime());

      res.status(200).json({
        success: true,
        data: rows.slice((page - 1) * limit, page * limit),
        meta: { page, limit, total: nAppetite + nClarity + nLeftover },
      });
    }),
  );

  // Phase 8 (PLAN §2.2, §4 W-BE #6) — log aktuator, turunan riwayat state (bukan
  // command log). Paginasi di sini (bukan SQL) karena repo mengembalikan transisi
  // yang sudah diekspansi (bisa >1 per baris telemetry).
  router.get(
    '/actuator-log',
    asyncErrorWrapper(async (req, res) => {
      const { page, limit, startDate, endDate } = queryParamsSchema.parse(req.query);
      const transitions = await waterQualityRepository.findActuatorTransitions({ startDate, endDate });
      const start = (page - 1) * limit;
      res.status(200).json({
        success: true,
        data: transitions.slice(start, start + limit),
        meta: { page, limit, total: transitions.length },
      });
    }),
  );

  // Node Status (LWT history — all nodes)
  router.get(
    '/node-status',
    asyncErrorWrapper(async (req, res) => {
      const filters = queryParamsSchema.parse(req.query);
      const { data, total } = await nodeStatusRepository.findMany({
        nodeId: filters.nodeId,
        page: filters.page,
        limit: filters.limit,
      });
      res.status(200).json({
        success: true,
        data,
        meta: { page: filters.page, limit: filters.limit, total },
      });
    }),
  );

  return router;
};

import { Router } from 'express';
import { AppetiteController } from '../controllers/AppetiteController';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';
import { authMiddleware } from '../middleware/auth';

// Phase 7 (PLAN §1.2) — kalibrasi burst appetite. GET publik (pola clarityScheduleRoutes),
// PUT/POST auth.
export const createAppetiteRoutes = (controller: AppetiteController): Router => {
  const router = Router();
  router.get('/bursts', asyncErrorWrapper((req, res) => controller.getBursts(req, res)));
  router.put('/bursts/:id/label', authMiddleware, asyncErrorWrapper((req, res) => controller.labelBurst(req, res)));
  router.post('/sweep', authMiddleware, asyncErrorWrapper((req, res) => controller.sweep(req, res)));
  return router;
};

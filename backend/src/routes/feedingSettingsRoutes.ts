import { Router } from 'express';
import { FeedingSettingsController } from '../controllers/FeedingSettingsController';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';
import { authMiddleware } from '../middleware/auth';

// Phase 7 (PLAN §1.1) — pola sama clarityScheduleRoutes: GET publik, PUT auth.
export const createFeedingSettingsRoutes = (controller: FeedingSettingsController): Router => {
  const router = Router();
  router.get('/', asyncErrorWrapper((req, res) => controller.get(req, res)));
  router.put('/', authMiddleware, asyncErrorWrapper((req, res) => controller.update(req, res)));
  return router;
};

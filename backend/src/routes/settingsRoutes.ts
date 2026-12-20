import { Router } from 'express';
import { SettingsController } from '../controllers/SettingsController';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';
import { authMiddleware } from '../middleware/auth';

export const createSettingsRoutes = (controller: SettingsController): Router => {
  const router = Router();
  router.get('/inference', asyncErrorWrapper((req, res) => controller.getInferenceSettings(req, res)));
  router.put('/inference', authMiddleware, asyncErrorWrapper((req, res) => controller.updateInferenceSettings(req, res)));
  return router;
};

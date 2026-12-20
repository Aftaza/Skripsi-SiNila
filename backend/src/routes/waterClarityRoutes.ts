import { Router } from 'express';
import { WaterClarityController } from '../controllers/WaterClarityController';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';
import { authMiddleware } from '../middleware/auth';

export const createWaterClarityRoutes = (controller: WaterClarityController): Router => {
  const router = Router();
  router.get('/latest',  asyncErrorWrapper((req, res) => controller.getLatest(req, res)));
  router.get('/history', asyncErrorWrapper((req, res) => controller.getHistory(req, res)));
  router.get('/drain-recommendation', asyncErrorWrapper((req, res) => controller.getDrainRecommendation(req, res)));
  router.post('/drain-recommendation/ack', authMiddleware, asyncErrorWrapper((req, res) => controller.ackDrainRecommendation(req, res)));
  return router;
};

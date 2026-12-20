import { Router } from 'express';
import { CalibrationController } from '../controllers/CalibrationController';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';
import { authMiddleware } from '../middleware/auth';

export const createCalibrationRoutes = (
  controller: CalibrationController,
): Router => {
  const router = Router();
  router.use(authMiddleware);
  router.get( '/:nodeId', asyncErrorWrapper((req, res) => controller.getCalibration(req, res)));
  router.post('/:nodeId', asyncErrorWrapper((req, res) => controller.updateCalibration(req, res)));
  return router;
};

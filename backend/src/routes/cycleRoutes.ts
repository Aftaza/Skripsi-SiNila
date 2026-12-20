import { Router } from 'express';
import { CycleController } from '../controllers/CycleController';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';
import { authMiddleware } from '../middleware/auth';

// Domain siklus budidaya + FCR (skripsi). Pola sama feedingSettingsRoutes:
// GET publik, mutasi (POST/PATCH/DELETE) auth.
export const createCycleRoutes = (controller: CycleController): Router => {
  const router = Router();

  router.get('/', asyncErrorWrapper((req, res) => controller.list(req, res)));
  router.post('/', authMiddleware, asyncErrorWrapper((req, res) => controller.create(req, res)));
  router.get('/active', asyncErrorWrapper((req, res) => controller.getActive(req, res)));
  router.get('/comparison', asyncErrorWrapper((req, res) => controller.getComparison(req, res)));

  router.patch('/:id/close', authMiddleware, asyncErrorWrapper((req, res) => controller.close(req, res)));

  router.get('/:id/samples', asyncErrorWrapper((req, res) => controller.listSamples(req, res)));
  router.post('/:id/samples', authMiddleware, asyncErrorWrapper((req, res) => controller.addSample(req, res)));
  router.delete('/:id/samples/:sampleId', authMiddleware, asyncErrorWrapper((req, res) => controller.deleteSample(req, res)));

  router.get('/:id/mortality', asyncErrorWrapper((req, res) => controller.listMortality(req, res)));
  router.post('/:id/mortality', authMiddleware, asyncErrorWrapper((req, res) => controller.addMortality(req, res)));

  router.get('/:id/fcr', asyncErrorWrapper((req, res) => controller.getFcr(req, res)));

  return router;
};

import { Router } from 'express';
import { ControlController } from '../controllers/ControlController';
import { SettingsController } from '../controllers/SettingsController';
import { FeedingSessionController } from '../controllers/FeedingSessionController';
import { asyncErrorWrapper } from '../utils/asyncErrorWrapper';
import { authMiddleware } from '../middleware/auth';

export const createControlRoutes = (
  controller: ControlController,
  settingsController: SettingsController,
  feedingSessionController: FeedingSessionController,
): Router => {
  const router = Router();

  router.use(authMiddleware);

  router.post('/feeding-session/start', asyncErrorWrapper((req, res) => feedingSessionController.start(req, res)));
  router.post('/feeding-session/stop',  asyncErrorWrapper((req, res) => feedingSessionController.stop(req, res)));

  router.post('/valve',            asyncErrorWrapper((req, res) => controller.controlValve(req, res)));
  router.post('/mode',             asyncErrorWrapper((req, res) => controller.controlMode(req, res)));
  router.post('/feeding/override', asyncErrorWrapper((req, res) => controller.overrideFeeding(req, res)));
  router.post('/feeding/manual',   asyncErrorWrapper((req, res) => controller.manualFeed(req, res)));
  router.post('/vision/snapshot',  asyncErrorWrapper((req, res) => controller.requestSnapshot(req, res)));
  router.post('/vision/ir-led',    asyncErrorWrapper((req, res) => controller.controlIrLed(req, res)));
  router.post('/vision/dataset',   asyncErrorWrapper((req, res) => controller.startDatasetCollection(req, res)));
  router.post('/camera/pantilt',   asyncErrorWrapper((req, res) => controller.panTilt(req, res)));
  router.post('/feeding/duration', asyncErrorWrapper((req, res) => controller.setFeedingDuration(req, res)));
  router.post('/feeding/angle',   asyncErrorWrapper((req, res) => controller.setDispenserAngle(req, res)));
  router.post('/feeding/schedule', asyncErrorWrapper((req, res) => controller.setFeedingSchedule(req, res)));
  router.post('/threshold',        asyncErrorWrapper((req, res) => controller.controlThreshold(req, res)));
  router.get('/threshold/:nodeId', asyncErrorWrapper((req, res) => controller.getThreshold(req, res)));
  router.post('/node1/auto-drain', asyncErrorWrapper((req, res) => controller.autoDrain(req, res)));
  router.post('/node1/sampling',   asyncErrorWrapper((req, res) => controller.node1SamplingConfig(req, res)));
  router.post('/node1/pump',       asyncErrorWrapper((req, res) => controller.node1PumpCommand(req, res)));
  router.post('/cv/test-burst',    asyncErrorWrapper((req, res) => controller.testCvBurst(req, res)));
  router.post('/appetite/burst-now', asyncErrorWrapper((req, res) => controller.burstAppetiteNow(req, res)));
  router.post('/clarity/inference-now', asyncErrorWrapper((req, res) => controller.clarityInferenceNow(req, res)));

  router.get('/settings',  asyncErrorWrapper((req, res) => settingsController.getSettings(req, res)));
  router.put('/settings',  asyncErrorWrapper((req, res) => settingsController.updateSettings(req, res)));
  router.get('/schedule',  asyncErrorWrapper((req, res) => settingsController.getSchedules(req, res)));
  router.put('/schedule',  asyncErrorWrapper((req, res) => settingsController.replaceSchedules(req, res)));

  return router;
};

import express from 'express';
import cors from 'cors';

// Repositories
import { UserRepository } from './repositories/UserRepository';
import { WaterQualityRepository } from './repositories/WaterQualityRepository';
import { FeedingLogRepository } from './repositories/FeedingLogRepository';
import { AppetiteRepository } from './repositories/AppetiteRepository';
import { LeftoverRepository } from './repositories/LeftoverRepository';
import { SnapshotRepository } from './repositories/SnapshotRepository';
import { NodeStatusRepository } from './repositories/NodeStatusRepository';
import { SystemSettingsRepository } from './repositories/SystemSettingsRepository';
import { FeedingScheduleRepository } from './repositories/FeedingScheduleRepository';
import { CalibrationRepository } from './repositories/CalibrationRepository';
import { ThresholdRepository } from './repositories/ThresholdRepository';
import { WaterClarityRepository } from './repositories/WaterClarityRepository';
import { FeedingSessionRepository } from './repositories/FeedingSessionRepository';
import { ClarityScheduleRepository } from './repositories/ClarityScheduleRepository';
import { DrainRecommendationRepository } from './repositories/DrainRecommendationRepository';
import { CultivationCycleRepository } from './repositories/CultivationCycleRepository';

// Services
import { AuthService } from './services/authService';
import { WaterQualityService } from './services/waterQualityService';
import { FeedingService } from './services/feedingService';
import { AppetiteService } from './services/appetiteService';
import { LeftoverService } from './services/leftoverService';
import { SnapshotService } from './services/snapshotService';
import { MqttService } from './services/mqttService';
import { SettingsService } from './services/settingsService';
import { FeedingScheduleService } from './services/feedingScheduleService';
import { WaterClarityService } from './services/waterClarityService';
import { LeftoverDetectionService } from './services/leftoverDetectionService';
import { FeedingSessionService } from './services/feedingSessionService';
import { ClarityBurstService } from './services/clarityBurstService';
import { ClaritySnapshotScheduler } from './services/claritySnapshotScheduler';
import { ClarityScheduleService } from './services/clarityScheduleService';
import { DrainRecommendationService } from './services/drainRecommendationService';
import { FeedingSettingsService } from './services/feedingSettingsService';
import { CycleService } from './services/cycleService';
import { FcrService } from './services/fcrService';

// Controllers
import { AuthController } from './controllers/AuthController';
import { WaterQualityController } from './controllers/WaterQualityController';
import { FeedingController } from './controllers/FeedingController';
import { AppetiteController } from './controllers/AppetiteController';
import { LeftoverController } from './controllers/LeftoverController';
import { ControlController } from './controllers/ControlController';
import { SettingsController } from './controllers/SettingsController';
import { CalibrationController } from './controllers/CalibrationController';
import { WaterClarityController } from './controllers/WaterClarityController';
import { FeedingSessionController } from './controllers/FeedingSessionController';
import { ClarityScheduleController } from './controllers/ClarityScheduleController';
import { FeedingSettingsController } from './controllers/FeedingSettingsController';
import { CycleController } from './controllers/CycleController';

// Routes
import { createAuthRoutes } from './routes/authRoutes';
import { createTelemetryRoutes } from './routes/telemetryRoutes';
import { createControlRoutes } from './routes/controlRoutes';
import { createOtaRoutes } from './routes/otaRoutes';
import { createSnapshotRoutes } from './routes/snapshotRoutes';
import { createCalibrationRoutes } from './routes/calibrationRoutes';
import { createWaterClarityRoutes } from './routes/waterClarityRoutes';
import { createFeedingSessionRoutes } from './routes/feedingSessionRoutes';
import { createSettingsRoutes } from './routes/settingsRoutes';
import { createClarityScheduleRoutes } from './routes/clarityScheduleRoutes';
import { createFeedingSettingsRoutes } from './routes/feedingSettingsRoutes';
import { createAppetiteRoutes } from './routes/appetiteRoutes';
import { createCycleRoutes } from './routes/cycleRoutes';

// Middleware
import { errorHandler } from './middleware/errorHandler';
import path from 'path';

// Dependency Injection
const userRepository            = new UserRepository();
const waterQualityRepository    = new WaterQualityRepository();
const feedingLogRepository      = new FeedingLogRepository();
const appetiteRepository        = new AppetiteRepository();
const leftoverRepository        = new LeftoverRepository();
const snapshotRepository        = new SnapshotRepository();
const nodeStatusRepository      = new NodeStatusRepository();
const systemSettingsRepository  = new SystemSettingsRepository();
const feedingScheduleRepository = new FeedingScheduleRepository();
const calibrationRepository   = new CalibrationRepository();
const thresholdRepository     = new ThresholdRepository();
const waterClarityRepository  = new WaterClarityRepository();
const feedingSessionRepository = new FeedingSessionRepository();
const clarityScheduleRepository = new ClarityScheduleRepository();
const drainRecommendationRepository = new DrainRecommendationRepository();
const cultivationCycleRepository = new CultivationCycleRepository();

const authService          = new AuthService(userRepository);
const waterQualityService  = new WaterQualityService(waterQualityRepository);
const feedingService       = new FeedingService(feedingLogRepository);
const appetiteService      = new AppetiteService(appetiteRepository);
const leftoverService      = new LeftoverService(leftoverRepository);
const waterClarityService  = new WaterClarityService(waterClarityRepository);
const leftoverDetectionService = new LeftoverDetectionService(leftoverRepository, systemSettingsRepository);
const mqttService          = new MqttService(
  waterQualityRepository,
  feedingLogRepository,
  appetiteRepository,
  leftoverRepository,
  snapshotRepository,
  nodeStatusRepository,
  systemSettingsRepository,
  feedingScheduleRepository,
  calibrationRepository,
  thresholdRepository,
);
const clarityBurstService  = new ClarityBurstService(
  mqttService,
  waterClarityService,
  waterClarityRepository,
  systemSettingsRepository,
);
const snapshotService      = new SnapshotService(
  snapshotRepository,
  waterClarityService,
  leftoverDetectionService,
  mqttService,
  systemSettingsRepository,
  clarityBurstService,
);
clarityBurstService.saveFrame = (frame, sessionId, mode) =>
  snapshotService.saveBurstFrame('node3', frame, sessionId, mode);
const feedingSessionService = new FeedingSessionService(
  mqttService,
  feedingSessionRepository,
  leftoverRepository,
  feedingScheduleRepository,
  systemSettingsRepository,
);
mqttService.setOnAppetite((payload) => feedingSessionService.onAppetite(payload));
const settingsService       = new SettingsService(systemSettingsRepository);
const feedingScheduleService = new FeedingScheduleService(feedingScheduleRepository, mqttService);
const clarityScheduleService = new ClarityScheduleService(clarityScheduleRepository, systemSettingsRepository);
const drainRecommendationService = new DrainRecommendationService(drainRecommendationRepository, waterClarityRepository);
const claritySnapshotScheduler = new ClaritySnapshotScheduler(clarityScheduleRepository, systemSettingsRepository, clarityBurstService);
const feedingSettingsService = new FeedingSettingsService(systemSettingsRepository);
const cycleService = new CycleService(cultivationCycleRepository);
const fcrService = new FcrService(cultivationCycleRepository, systemSettingsRepository);

const authController          = new AuthController(authService);
const waterQualityController  = new WaterQualityController(waterQualityService);
const feedingController       = new FeedingController(feedingService);
const appetiteController      = new AppetiteController(appetiteService);
const leftoverController      = new LeftoverController(leftoverService);
const controlController       = new ControlController(mqttService, clarityBurstService, systemSettingsRepository, thresholdRepository, feedingSessionService);
const settingsController      = new SettingsController(settingsService, feedingScheduleService);
const calibrationController   = new CalibrationController(calibrationRepository, mqttService);
const waterClarityController  = new WaterClarityController(waterClarityRepository, drainRecommendationService);
const feedingSessionController = new FeedingSessionController(feedingSessionService, feedingSessionRepository);
const clarityScheduleController = new ClarityScheduleController(clarityScheduleService);
const feedingSettingsController = new FeedingSettingsController(feedingSettingsService);
const cycleController = new CycleController(cycleService, fcrService);

// Express App
const app = express();

app.use(cors({
  origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Authorization', 'Content-Type', 'Accept'],
  maxAge: 86400,
}));
app.use(express.json());

const healthHandler = (_req: express.Request, res: express.Response): void => {
  res.status(200).json({ status: 'OK', message: 'SiNila API is running' });
};
app.get('/health', healthHandler);
app.get('/api/health', healthHandler);

app.use('/api/auth', createAuthRoutes(authController));
app.use(
  '/api/telemetry',
  createTelemetryRoutes(
    waterQualityController,
    feedingController,
    appetiteController,
    leftoverController,
    nodeStatusRepository,
    waterQualityRepository,
  ),
);
app.use('/api/control', createControlRoutes(controlController, settingsController, feedingSessionController));
app.use('/api/feeding-session', createFeedingSessionRoutes(feedingSessionController));
app.use('/api/ota', createOtaRoutes());
app.use('/api/snapshot', createSnapshotRoutes(snapshotService, snapshotRepository, waterClarityRepository, leftoverRepository));
app.use('/api/calibration',   createCalibrationRoutes(calibrationController));
app.use('/api/water-clarity', createWaterClarityRoutes(waterClarityController));
app.use('/api/settings',      createSettingsRoutes(settingsController));
app.use('/api/clarity-schedule', createClarityScheduleRoutes(clarityScheduleController));
app.use('/api/feeding-settings', createFeedingSettingsRoutes(feedingSettingsController));
app.use('/api/appetite', createAppetiteRoutes(appetiteController));
app.use('/api/cycles', createCycleRoutes(cycleController));

app.use('/uploads', express.static(path.join(process.cwd(), 'uploads')));

app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: { message: `Route ${req.method} ${req.originalUrl} not found` },
  });
});

app.use(errorHandler);

export { app, mqttService, feedingSessionService, claritySnapshotScheduler };

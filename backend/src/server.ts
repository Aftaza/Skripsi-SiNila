import { app, mqttService, feedingSessionService, claritySnapshotScheduler } from './app';
import { config } from './config/unifiedConfig';

const PORT = config.port;

app.listen(PORT, () => {
  console.log(`[Server] SiNila API running on port ${PORT}`);
  console.log(`[Server] Environment: ${config.env}`);

  // Connect MQTT worker
  mqttService.connect();

  // Phase 4C: tutup sesi yatim sisa restart, lalu scheduler adaptif
  // (scheduler no-op bila ADAPTIVE_FEEDING_ENABLED != 'true'; sweep selalu jalan)
  feedingSessionService.sweepOrphaned().catch((err) => {
    console.error('[FeedingSession] Orphan sweep failed:', err);
  });
  feedingSessionService.startScheduler().catch((err) => {
    console.error('[FeedingSession] Scheduler start failed:', err);
  });

  // Phase 6: scheduler burst snapshot kejernihan (in-process, no-op bila flag off)
  claritySnapshotScheduler.startScheduler();
});

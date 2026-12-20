import { ClarityScheduleRepository } from '../repositories/ClarityScheduleRepository';
import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';
import { ClarityBurstService } from './clarityBurstService';
import { wibNow } from '../utils/wibTime';

// Mirror feedingSessionService.startScheduler: cek tiap menit, tanpa lib cron.
export class ClaritySnapshotScheduler {
  private lastTick = '';

  constructor(
    private readonly scheduleRepo: ClarityScheduleRepository,
    private readonly settingsRepo: SystemSettingsRepository,
    private readonly burstService: ClarityBurstService,
  ) {}

  startScheduler(): void {
    setInterval(async () => {
      const { hh, mm } = wibNow();
      const tick = `${hh}:${mm}`;
      if (tick === this.lastTick) return; // guard double-fire dalam menit sama
      this.lastTick = tick;

      try {
        const settings = await this.settingsRepo.get();
        if (!settings.claritySnapshotScheduleEnabled) return;

        const entries = await this.scheduleRepo.findAll();
        const match = entries.some((e) => e.hour === hh && e.minute === mm);
        if (match) {
          console.log('[ClaritySchedule] Scheduled burst triggered');
          await this.burstService.triggerBurst('scheduled');
        }
      } catch (err) {
        console.error('[ClaritySchedule] Scheduler tick failed:', err);
      }
    }, 60_000).unref();
  }
}

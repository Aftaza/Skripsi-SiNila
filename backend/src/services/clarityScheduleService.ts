import { ClarityScheduleRepository } from '../repositories/ClarityScheduleRepository';
import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';

export class ClarityScheduleService {
  constructor(
    private readonly scheduleRepo: ClarityScheduleRepository,
    private readonly settingsRepo: SystemSettingsRepository,
  ) {}

  async get() {
    const [settings, entries] = await Promise.all([
      this.settingsRepo.get(),
      this.scheduleRepo.findAll(),
    ]);
    return {
      enabled: settings.claritySnapshotScheduleEnabled,
      entries: entries.map((e) => ({ hour: e.hour, minute: e.minute })),
    };
  }

  async update(enabled: boolean, entries: { hour: number; minute: number }[]) {
    await Promise.all([
      this.settingsRepo.updateClaritySchedule(enabled),
      this.scheduleRepo.replaceAll(entries),
    ]);
    return this.get();
  }
}

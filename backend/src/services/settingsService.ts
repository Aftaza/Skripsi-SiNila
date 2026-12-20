import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';

export class SettingsService {
  constructor(private readonly settingsRepo: SystemSettingsRepository) {}

  async getSettings() {
    return this.settingsRepo.get();
  }

  async updateSettings(feedMaxDistanceCm: number) {
    return this.settingsRepo.update(feedMaxDistanceCm);
  }

  private toInferenceResponse(row: { clarityInferenceEnabled: boolean; leftoverInferenceEnabled: boolean }) {
    return {
      clarity: { enabled: row.clarityInferenceEnabled, envEnabled: process.env.WATER_CLARITY_ENABLED === 'true' },
      leftover: { enabled: row.leftoverInferenceEnabled, envEnabled: process.env.LEFTOVER_DETECTION_ENABLED === 'true' },
    };
  }

  async getInferenceSettings() {
    return this.toInferenceResponse(await this.settingsRepo.get());
  }

  async updateInferenceSettings(input: { clarityEnabled?: boolean; leftoverEnabled?: boolean }) {
    const data: { clarityInferenceEnabled?: boolean; leftoverInferenceEnabled?: boolean } = {};
    if (input.clarityEnabled !== undefined) data.clarityInferenceEnabled = input.clarityEnabled;
    if (input.leftoverEnabled !== undefined) data.leftoverInferenceEnabled = input.leftoverEnabled;
    return this.toInferenceResponse(await this.settingsRepo.updateInference(data));
  }
}

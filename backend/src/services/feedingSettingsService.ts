import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';
import { SystemSettings } from '@prisma/client';

interface FeedingSettingsInput {
  appetite?: {
    tau?: number;
    freqHigh?: number;
    freqMed?: number;
    frames?: number;
    intervalMs?: number;
  };
  leftover?: {
    enabled?: boolean;
    cellThreshold?: number;
    coverageMin?: number;
  };
  adaptiveFeeding?: {
    enabled?: boolean;
    doseDurationS?: number;
    maxDoses?: number;
    doseGapS?: number;
    stopEnabled?: boolean;
    doseSmoothingEnabled?: boolean;
  };
  dispenser?: {
    gramPerSecond?: number;
  };
}

// Phase 7 (PLAN §1.1, §6) — pola sama ClarityScheduleService: bungkus
// SystemSettingsRepository ke bentuk kontrak REST tab Inferensi.
export class FeedingSettingsService {
  constructor(private readonly settingsRepo: SystemSettingsRepository) {}

  private toResponse(row: SystemSettings) {
    return {
      appetite: {
        tau:        row.appetiteTau,
        freqHigh:   row.appetiteFreqHigh,
        freqMed:    row.appetiteFreqMed,
        frames:     row.appetiteFrames,
        intervalMs: row.appetiteIntervalMs,
      },
      leftover: {
        enabled:       row.leftoverInferenceEnabled,
        cellThreshold: row.leftoverCellThreshold,
        coverageMin:   row.leftoverCoverageMin,
      },
      adaptiveFeeding: {
        enabled:              row.adaptiveFeedingEnabled,
        doseDurationS:        row.feedDoseDurationS,
        maxDoses:             row.feedMaxDoses,
        doseGapS:             row.feedDoseGapS,
        stopEnabled:          row.adaptiveStopEnabled,
        doseSmoothingEnabled: row.doseSmoothingEnabled,
      },
      dispenser: {
        gramPerSecond: row.feedGramPerSecond,
        calibratedAt:  row.feedCalibratedAt?.toISOString() ?? null,
      },
    };
  }

  async get() {
    return this.toResponse(await this.settingsRepo.get());
  }

  async update(input: FeedingSettingsInput) {
    const current = await this.settingsRepo.get();

    // Invarian (PLAN §1.1): freqMed < freqHigh, dicek atas nilai EFEKTIF
    // (input baru bila ada, kalau tidak nilai DB saat ini) — jadi tetap benar
    // walau PUT hanya mengirim salah satu dari keduanya.
    const effectiveFreqHigh = input.appetite?.freqHigh ?? current.appetiteFreqHigh;
    const effectiveFreqMed  = input.appetite?.freqMed  ?? current.appetiteFreqMed;
    if (!(effectiveFreqMed < effectiveFreqHigh)) {
      const err = new Error('freqMed harus < freqHigh') as Error & { statusCode: number };
      err.statusCode = 400;
      throw err;
    }

    const data: Parameters<SystemSettingsRepository['updateFeedingSettings']>[0] = {};
    if (input.appetite) {
      if (input.appetite.tau        !== undefined) data.appetiteTau = input.appetite.tau;
      if (input.appetite.freqHigh   !== undefined) data.appetiteFreqHigh = input.appetite.freqHigh;
      if (input.appetite.freqMed    !== undefined) data.appetiteFreqMed = input.appetite.freqMed;
      if (input.appetite.frames     !== undefined) data.appetiteFrames = input.appetite.frames;
      if (input.appetite.intervalMs !== undefined) data.appetiteIntervalMs = input.appetite.intervalMs;
    }
    if (input.leftover) {
      if (input.leftover.enabled       !== undefined) data.leftoverInferenceEnabled = input.leftover.enabled;
      if (input.leftover.cellThreshold !== undefined) data.leftoverCellThreshold = input.leftover.cellThreshold;
      if (input.leftover.coverageMin   !== undefined) data.leftoverCoverageMin = input.leftover.coverageMin;
    }
    if (input.adaptiveFeeding) {
      if (input.adaptiveFeeding.enabled       !== undefined) data.adaptiveFeedingEnabled = input.adaptiveFeeding.enabled;
      if (input.adaptiveFeeding.doseDurationS !== undefined) data.feedDoseDurationS = input.adaptiveFeeding.doseDurationS;
      if (input.adaptiveFeeding.maxDoses      !== undefined) data.feedMaxDoses = input.adaptiveFeeding.maxDoses;
      if (input.adaptiveFeeding.doseGapS      !== undefined) data.feedDoseGapS = input.adaptiveFeeding.doseGapS;
      if (input.adaptiveFeeding.stopEnabled          !== undefined) data.adaptiveStopEnabled = input.adaptiveFeeding.stopEnabled;
      if (input.adaptiveFeeding.doseSmoothingEnabled !== undefined) data.doseSmoothingEnabled = input.adaptiveFeeding.doseSmoothingEnabled;
    }
    // Kalibrasi dispenser: pindah dari localStorage frontend ke DB supaya bertahan
    // lintas browser dan backend bisa membekukan feedGrams per dosis (lihat
    // computeFeedGrams di mqttService.ts). Tanggal kalibrasi diset otomatis di sini —
    // klien tidak perlu (dan tidak boleh) mengirimnya sendiri.
    if (input.dispenser?.gramPerSecond !== undefined) {
      const g = input.dispenser.gramPerSecond;
      if (!(g > 0 && g < 1000)) {
        const err = new Error('gramPerSecond harus > 0 dan < 1000') as Error & { statusCode: number };
        err.statusCode = 400;
        throw err;
      }
      data.feedGramPerSecond = g;
      data.feedCalibratedAt = new Date();
    }

    return this.toResponse(await this.settingsRepo.updateFeedingSettings(data));
  }
}

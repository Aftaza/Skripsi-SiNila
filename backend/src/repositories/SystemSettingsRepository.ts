import prisma from '../config/prisma';

export class SystemSettingsRepository {
  // Phase 7 (PLAN §3): baris pertama kali dibuat memakai env lama sebagai nilai
  // awal, supaya deployment yang sudah jalan dengan env custom tidak diam-diam
  // berubah perilaku begitu kolom DB ini ditambahkan. Setelah baris ada, PUT
  // /api/feeding-settings jadi satu-satunya cara mengubahnya — env tak dibaca lagi.
  async get() {
    return prisma.systemSettings.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        feedMaxDistanceCm: 9.0,
        leftoverCellThreshold: parseFloat(process.env.LEFTOVER_CELL_THRESHOLD ?? '0.8'),
        leftoverCoverageMin: parseInt(process.env.LEFTOVER_COVERAGE_MIN ?? '1', 10),
        adaptiveFeedingEnabled: process.env.ADAPTIVE_FEEDING_ENABLED === 'true',
        feedDoseDurationS: parseInt(process.env.FEED_DOSE_DURATION_S ?? '3', 10),
        feedMaxDoses: parseInt(process.env.FEED_MAX_DOSES ?? '5', 10),
        feedDoseGapS: parseInt(process.env.FEED_DOSE_GAP_S ?? '120', 10),
      },
      update: {},
    });
  }

  async updateFeedingSettings(data: {
    appetiteTau?: number;
    appetiteFreqHigh?: number;
    appetiteFreqMed?: number;
    appetiteFrames?: number;
    appetiteIntervalMs?: number;
    leftoverInferenceEnabled?: boolean;
    leftoverCellThreshold?: number;
    leftoverCoverageMin?: number;
    adaptiveFeedingEnabled?: boolean;
    feedDoseDurationS?: number;
    feedMaxDoses?: number;
    feedDoseGapS?: number;
    feedGramPerSecond?: number;
    feedCalibratedAt?: Date;
    adaptiveStopEnabled?: boolean;
    doseSmoothingEnabled?: boolean;
  }) {
    return prisma.systemSettings.upsert({
      where: { id: 1 },
      create: { id: 1, ...data },
      update: data,
    });
  }

  async update(feedMaxDistanceCm: number) {
    return prisma.systemSettings.upsert({
      where: { id: 1 },
      create: { id: 1, feedMaxDistanceCm },
      update: { feedMaxDistanceCm },
    });
  }

  async updateInference(data: { clarityInferenceEnabled?: boolean; leftoverInferenceEnabled?: boolean }) {
    return prisma.systemSettings.upsert({
      where: { id: 1 },
      create: { id: 1, ...data },
      update: data,
    });
  }

  async updateClaritySchedule(enabled: boolean) {
    return prisma.systemSettings.upsert({
      where: { id: 1 },
      create: { id: 1, claritySnapshotScheduleEnabled: enabled },
      update: { claritySnapshotScheduleEnabled: enabled },
    });
  }
}

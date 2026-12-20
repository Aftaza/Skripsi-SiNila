// Cek runnable untuk fcrService (tidak ada test runner di package.json -- lihat
// laporan worker). Jalankan: npx tsx src/services/__fcrService.check.ts
// (atau: npx ts-node src/services/__fcrService.check.ts)
import assert from 'assert';
import { FcrService } from './fcrService';
import { CultivationCycleRepository } from '../repositories/CultivationCycleRepository';
import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';
import { CultivationCycle } from '@prisma/client';

const CYCLE_ID = 'cycle-1';
const DAY0 = new Date('2026-01-01T00:00:00Z');
const DAY10 = new Date('2026-01-11T00:00:00Z');

function baseCycle(overrides: Partial<CultivationCycle> = {}): CultivationCycle {
  return {
    id: CYCLE_ID,
    name: 'Siklus Uji',
    fishType: 'nila',
    mode: 'baseline',
    seedCount: 100,
    initialWeightG: 10,
    targetFcr: 1.4,
    feedingRatePercent: 5,
    startedAt: DAY0,
    endedAt: DAY10,
    notes: null,
    createdAt: DAY0,
    ...overrides,
  } as CultivationCycle;
}

// Repo/settings palsu -- hanya method yang benar-benar dipanggil fcrService.
// Cast lewat unknown karena ini duck-type minimal, bukan implementasi penuh.
function makeService(opts: {
  cycle: CultivationCycle;
  samples: { sampledAt: Date; fishCount: number; totalWeightG: number }[];
  mortality?: { recordedAt: Date; deadCount: number; avgWeightG: number | null }[];
  feedGramPerSecond: number;
  feedLogs?: { recordedAt: Date; feedGrams: number | null }[];
  sessions?: { startedAt: Date; stopReason: string | null; baselineGrams: number | null }[];
}) {
  const fakeRepo = {
    findById: async () => opts.cycle,
    findMany: async () => [opts.cycle],
    findSamples: async () => opts.samples,
    findMortality: async () => opts.mortality ?? [],
    findFeedingLogsInRange: async () => opts.feedLogs ?? [],
    findSessionsByCycle: async () => opts.sessions ?? [],
  } as unknown as CultivationCycleRepository;

  const fakeSettings = {
    get: async () => ({ feedGramPerSecond: opts.feedGramPerSecond, feedCalibratedAt: null }),
  } as unknown as SystemSettingsRepository;

  return new FcrService(fakeRepo, fakeSettings);
}

async function main() {
  // 1) Belum kalibrasi -> status no_calibration, fcr null, walau data pertumbuhan valid.
  {
    const service = makeService({
      cycle: baseCycle(),
      samples: [
        { sampledAt: DAY0, fishCount: 10, totalWeightG: 100 },
        { sampledAt: DAY10, fishCount: 10, totalWeightG: 150 },
      ],
      feedGramPerSecond: 0,
      feedLogs: [{ recordedAt: DAY0, feedGrams: 700 }],
    });
    const result = await service.compute(CYCLE_ID);
    assert.strictEqual(result.status, 'no_calibration');
    assert.strictEqual(result.fcr, null);
  }

  // 2) Sample < 2 -> status insufficient_samples, fcr null.
  {
    const service = makeService({
      cycle: baseCycle(),
      samples: [{ sampledAt: DAY0, fishCount: 10, totalWeightG: 100 }],
      feedGramPerSecond: 2,
    });
    const result = await service.compute(CYCLE_ID);
    assert.strictEqual(result.status, 'insufficient_samples');
    assert.strictEqual(result.fcr, null);
  }

  // 3) gainG negatif (bobot menyusut, tanpa kematian) -> status no_growth, fcr null,
  //    BUKAN Infinity/NaN/negatif.
  {
    const service = makeService({
      cycle: baseCycle(),
      samples: [
        { sampledAt: DAY0, fishCount: 10, totalWeightG: 100 }, // avg 10 g/ekor
        { sampledAt: DAY10, fishCount: 10, totalWeightG: 80 }, // avg 8 g/ekor -> susut
      ],
      feedGramPerSecond: 2,
      feedLogs: [{ recordedAt: DAY0, feedGrams: 500 }],
    });
    const result = await service.compute(CYCLE_ID);
    assert.strictEqual(result.gainG, -200);
    assert.strictEqual(result.status, 'no_growth');
    assert.strictEqual(result.fcr, null);
  }

  // 4) Kasus normal -> FCR = feedGrams / gainG, dihitung benar.
  //    seedCount=100, initialWeightG=10 -> initialBiomassG=1000.
  //    sample terakhir: avg 15 g/ekor, alive=100 -> currentBiomassG=1500, gainG=500.
  //    feedGrams = 300+400=700 -> fcr = 700/500 = 1.4
  {
    const service = makeService({
      cycle: baseCycle(),
      samples: [
        { sampledAt: DAY0, fishCount: 10, totalWeightG: 100 },
        { sampledAt: DAY10, fishCount: 10, totalWeightG: 150 },
      ],
      feedGramPerSecond: 2,
      feedLogs: [
        { recordedAt: new Date('2026-01-02T00:00:00Z'), feedGrams: 300 },
        { recordedAt: new Date('2026-01-06T00:00:00Z'), feedGrams: 400 },
      ],
    });
    const result = await service.compute(CYCLE_ID);
    assert.strictEqual(result.status, 'ok');
    assert.strictEqual(result.gainG, 500);
    assert.strictEqual(result.feedGrams, 700);
    assert.strictEqual(result.fcr, 1.4);
    assert.strictEqual(result.days, 10);
    assert.strictEqual(result.survivalPercent, 100);
  }

  console.log('OK: semua cek fcrService lulus (no_calibration, insufficient_samples, no_growth, kasus normal).');
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});

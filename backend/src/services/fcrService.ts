import { CultivationCycleRepository } from '../repositories/CultivationCycleRepository';
import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';
import { CultivationCycle } from '@prisma/client';
import { wibDayStr } from '../utils/wibTime';

const MS_PER_DAY = 86_400_000;

type Sample = { sampledAt: Date; fishCount: number; totalWeightG: number };
type Mortality = { recordedAt: Date; deadCount: number; avgWeightG: number | null };
type FeedRow = { recordedAt: Date; feedGrams: number | null };
type SessionRow = { startedAt: Date; stopReason: string | null; baselineGrams: number | null };

export type FcrStatus = 'ok' | 'no_calibration' | 'insufficient_samples' | 'no_growth';

function httpError(statusCode: number, message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

const avgWeight = (s: Sample) => s.totalWeightG / s.fishCount;

// aliveCount(t) = seedCount - Σ deadCount s/d t
function aliveCountAt(seedCount: number, mortality: Mortality[], cutoff: Date) {
  const dead = mortality
    .filter((m) => m.recordedAt <= cutoff)
    .reduce((sum, m) => sum + m.deadCount, 0);
  return seedCount - dead;
}

// samples terurut asc (dari repo) -- ambil sample TERAKHIR pada/sebelum cutoff.
// Dipakai juga sebagai basis "sample terdekat sebelumnya" untuk fallback deadBiomassG.
function latestSampleAt(samples: Sample[], cutoff: Date): Sample | null {
  let result: Sample | null = null;
  for (const s of samples) {
    if (s.sampledAt.getTime() <= cutoff.getTime()) result = s;
    else break;
  }
  return result;
}

// deadBiomassG s/d cutoff = Σ deadCount * (avgWeightG log ?? avgWeightG sample
// terdekat SEBELUM kematian ?? initialWeightG). "Sample terdekat sebelum kematian"
// dicari atas SELURUH samples (bukan dibatasi cutoff luar) -- itu soal kapan
// kematian terjadi, bukan soal titik waktu yang sedang dihitung.
function deadBiomassAt(mortality: Mortality[], samples: Sample[], initialWeightG: number, cutoff: Date) {
  let total = 0;
  for (const m of mortality) {
    if (m.recordedAt > cutoff) continue;
    if (m.avgWeightG != null) {
      total += m.deadCount * m.avgWeightG;
      continue;
    }
    const prior = latestSampleAt(samples, m.recordedAt);
    total += m.deadCount * (prior ? avgWeight(prior) : initialWeightG);
  }
  return total;
}

function buildFeedDaily(feedLogs: FeedRow[], sessions: SessionRow[]) {
  const actualByDay = new Map<string, number>();
  for (const r of feedLogs) {
    if (r.feedGrams == null) continue;
    const day = wibDayStr(r.recordedAt);
    actualByDay.set(day, (actualByDay.get(day) ?? 0) + r.feedGrams);
  }
  const baselineByDay = new Map<string, number>();
  for (const s of sessions) {
    if (s.baselineGrams == null) continue;
    const day = wibDayStr(s.startedAt);
    baselineByDay.set(day, (baselineByDay.get(day) ?? 0) + s.baselineGrams);
  }
  const days = new Set([...actualByDay.keys(), ...baselineByDay.keys()]);
  return [...days].sort().map((date) => ({
    date,
    actualG: actualByDay.get(date) ?? 0,
    baselineG: baselineByDay.get(date) ?? null,
  }));
}

// Perhitungan FCR + turunan-turunannya (skripsi inti -- lihat RUMUS di brief
// worker). Dipisah dari cycleService: ini murni kalkulasi, bukan CRUD.
export class FcrService {
  constructor(
    private readonly repo: CultivationCycleRepository,
    private readonly settingsRepo: SystemSettingsRepository,
  ) {}

  async compute(cycleId: string) {
    const cycle = await this.repo.findById(cycleId);
    if (!cycle) throw httpError(404, 'Siklus tidak ditemukan');
    const { baselineGramsSum: _unused, ...metrics } = await this.computeRaw(cycle);
    return metrics;
  }

  async compareAll() {
    const cycles = await this.repo.findMany();
    const rows = await Promise.all(cycles.map((c) => this.computeRaw(c)));
    return rows.map((r, i) => {
      const cycle = cycles[i];
      const baselineGrams = r.baselineGramsSum;
      const savingsPercent =
        baselineGrams != null && baselineGrams > 0
          ? ((baselineGrams - r.feedGrams) / baselineGrams) * 100
          : null;
      return {
        cycleId: r.cycleId,
        name: cycle.name,
        mode: cycle.mode as 'baseline' | 'adaptive',
        days: r.days,
        feedGrams: r.feedGrams,
        gainG: r.gainG,
        fcr: r.fcr,
        sgrPercentPerDay: r.sgrPercentPerDay,
        survivalPercent: r.survivalPercent,
        baselineGrams,
        savingsPercent,
      };
    });
  }

  // Superset internal (+ baselineGramsSum, dipakai compareAll saja) -- satu
  // sumber kebenaran dipakai baik GET .../fcr maupun GET .../comparison, tidak
  // menghitung dua kali.
  private async computeRaw(cycle: CultivationCycle) {
    const periodEnd = cycle.endedAt ?? new Date();
    const [samples, mortality, settings, feedLogs, sessions] = await Promise.all([
      this.repo.findSamples(cycle.id),
      this.repo.findMortality(cycle.id),
      this.settingsRepo.get(),
      this.repo.findFeedingLogsInRange(cycle.startedAt, periodEnd),
      this.repo.findSessionsByCycle(cycle.id),
    ]);

    const days = Math.max(0, (periodEnd.getTime() - cycle.startedAt.getTime()) / MS_PER_DAY);

    const aliveCount = aliveCountAt(cycle.seedCount, mortality, periodEnd);
    const deadCount = cycle.seedCount - aliveCount;
    const survivalPercent = (aliveCount / cycle.seedCount) * 100;
    const initialBiomassG = cycle.seedCount * cycle.initialWeightG;
    const deadBiomassG = deadBiomassAt(mortality, samples, cycle.initialWeightG, periodEnd);

    const lastSample = latestSampleAt(samples, periodEnd);
    const avgWeightG = lastSample ? avgWeight(lastSample) : null;
    const currentBiomassG = lastSample ? aliveCount * (avgWeightG as number) : null;
    const gainG = lastSample ? (currentBiomassG as number) - initialBiomassG + deadBiomassG : null;

    // W1 = initialWeightG siklus; W2 = avgWeightG sampling terakhir. days === 0 -> null (jangan bagi nol).
    let sgrPercentPerDay: number | null = null;
    let adgG: number | null = null;
    if (lastSample && days > 0) {
      const w1 = cycle.initialWeightG;
      const w2 = avgWeightG as number;
      sgrPercentPerDay = ((Math.log(w2) - Math.log(w1)) / days) * 100;
      adgG = (w2 - w1) / days;
    }

    const feedGrams = feedLogs.reduce((sum, r) => sum + (r.feedGrams ?? 0), 0);
    const feedRowsMissingGrams = feedLogs.filter((r) => r.feedGrams == null).length;

    // Tiga penjaga wajib, urutan sesuai kontrak -- angka jujur, bukan sampah.
    let status: FcrStatus;
    if (settings.feedGramPerSecond <= 0) {
      status = 'no_calibration';
    } else if (samples.length < 2) {
      status = 'insufficient_samples';
    } else if (gainG === null || gainG <= 0) {
      status = 'no_growth';
    } else {
      status = 'ok';
    }
    const fcr = status === 'ok' ? feedGrams / (gainG as number) : null;

    // series per tanggal sampling (bukan per hari) -- cukup, hindari interpolasi mengarang data.
    const series = samples.map((s) => {
      const cutoff = s.sampledAt;
      const aliveAtSample = aliveCountAt(cycle.seedCount, mortality, cutoff);
      const avgW = avgWeight(s);
      const biomassG = aliveAtSample * avgW;
      const deadBioAtSample = deadBiomassAt(mortality, samples, cycle.initialWeightG, cutoff);
      const gainAtSample = biomassG - initialBiomassG + deadBioAtSample;
      const cumFeedG = feedLogs
        .filter((r) => r.recordedAt <= cutoff)
        .reduce((sum, r) => sum + (r.feedGrams ?? 0), 0);
      return {
        date: s.sampledAt.toISOString(),
        biomassG,
        avgWeightG: avgW,
        cumFeedG,
        fcr: gainAtSample > 0 ? cumFeedG / gainAtSample : null,
      };
    });

    const feedDaily = buildFeedDaily(feedLogs, sessions);

    // stopReasons -- bukti utama skripsi (CV menghentikan pemberian pakan lebih awal).
    const stopReasonCounts = new Map<string, number>();
    for (const s of sessions) {
      if (!s.stopReason) continue;
      stopReasonCounts.set(s.stopReason, (stopReasonCounts.get(s.stopReason) ?? 0) + 1);
    }
    const stopReasons = [...stopReasonCounts.entries()].map(([reason, count]) => ({ reason, count }));

    const baselineRows = sessions.filter((s) => s.baselineGrams != null);
    const baselineGramsSum = baselineRows.length
      ? baselineRows.reduce((sum, s) => sum + (s.baselineGrams as number), 0)
      : null;

    return {
      cycleId: cycle.id,
      status,
      gramPerSecond: settings.feedGramPerSecond,
      calibratedAt: settings.feedCalibratedAt ? settings.feedCalibratedAt.toISOString() : null,
      days,
      feedGrams,
      feedRowsMissingGrams,
      seedCount: cycle.seedCount,
      aliveCount,
      deadCount,
      initialBiomassG,
      currentBiomassG,
      deadBiomassG,
      gainG,
      fcr,
      targetFcr: cycle.targetFcr,
      avgWeightG,
      sgrPercentPerDay,
      adgG,
      survivalPercent,
      series,
      feedDaily,
      stopReasons,
      baselineGramsSum,
    };
  }
}

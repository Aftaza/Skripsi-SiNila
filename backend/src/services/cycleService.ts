import { CultivationCycleRepository } from '../repositories/CultivationCycleRepository';
import { CultivationCycle, BiomassSample, MortalityLog } from '@prisma/client';

interface CycleCreateInput {
  name: string;
  fishType: 'nila' | 'lele';
  mode: 'baseline' | 'adaptive';
  seedCount: number;
  initialWeightG: number;
  targetFcr: number;
  feedingRatePercent: number;
  startedAt?: Date;
  notes?: string;
}

interface SampleInput {
  sampledAt: Date;
  fishCount: number;
  totalWeightG: number;
  note?: string;
}

interface MortalityInput {
  recordedAt: Date;
  deadCount: number;
  avgWeightG?: number;
  cause?: string;
}

function httpError(statusCode: number, message: string): Error & { statusCode: number } {
  const err = new Error(message) as Error & { statusCode: number };
  err.statusCode = statusCode;
  return err;
}

// CRUD siklus budidaya + sample/mortalitas. Perhitungan FCR sendiri ada di
// fcrService.ts (dipisah -- domain berbeda, satu CRUD satu kalkulasi berat).
export class CycleService {
  constructor(private readonly repo: CultivationCycleRepository) {}

  private toDto(cycle: CultivationCycle) {
    return {
      id: cycle.id,
      name: cycle.name,
      fishType: cycle.fishType as 'nila' | 'lele',
      mode: cycle.mode as 'baseline' | 'adaptive',
      seedCount: cycle.seedCount,
      initialWeightG: cycle.initialWeightG,
      targetFcr: cycle.targetFcr,
      feedingRatePercent: cycle.feedingRatePercent,
      startedAt: cycle.startedAt.toISOString(),
      endedAt: cycle.endedAt ? cycle.endedAt.toISOString() : null,
      notes: cycle.notes,
      createdAt: cycle.createdAt.toISOString(),
    };
  }

  private toSampleDto(s: BiomassSample) {
    return {
      id: s.id,
      cycleId: s.cycleId,
      sampledAt: s.sampledAt.toISOString(),
      fishCount: s.fishCount,
      totalWeightG: s.totalWeightG,
      avgWeightG: s.totalWeightG / s.fishCount, // turunan -- tidak disimpan di DB
      note: s.note,
    };
  }

  private toMortalityDto(m: MortalityLog) {
    return {
      id: m.id,
      cycleId: m.cycleId,
      recordedAt: m.recordedAt.toISOString(),
      deadCount: m.deadCount,
      avgWeightG: m.avgWeightG,
      cause: m.cause,
    };
  }

  private async findCycleOrThrow(cycleId: string): Promise<CultivationCycle> {
    const cycle = await this.repo.findById(cycleId);
    if (!cycle) throw httpError(404, 'Siklus tidak ditemukan');
    return cycle;
  }

  async list() {
    const cycles = await this.repo.findMany();
    return cycles.map((c) => this.toDto(c));
  }

  async getActive() {
    const cycle = await this.repo.findActive();
    return cycle ? this.toDto(cycle) : null;
  }

  async create(input: CycleCreateInput) {
    // Partial unique index one_active_cultivation_cycle -- cek eksplisit di sini
    // supaya error Prisma mentah (constraint violation) tak bocor ke user.
    const active = await this.repo.findActive();
    if (active) throw httpError(409, 'Sudah ada siklus aktif');

    const cycle = await this.repo.create({
      name: input.name,
      fishType: input.fishType,
      mode: input.mode,
      seedCount: input.seedCount,
      initialWeightG: input.initialWeightG,
      targetFcr: input.targetFcr,
      feedingRatePercent: input.feedingRatePercent,
      startedAt: input.startedAt ?? new Date(),
      notes: input.notes,
    });
    return this.toDto(cycle);
  }

  async close(cycleId: string, endedAtInput?: Date) {
    const cycle = await this.findCycleOrThrow(cycleId);
    if (cycle.endedAt) throw httpError(409, 'Siklus sudah ditutup');

    const endedAt = endedAtInput ?? new Date();
    if (endedAt < cycle.startedAt) throw httpError(400, 'endedAt tidak boleh sebelum startedAt siklus');

    const updated = await this.repo.close(cycleId, endedAt);
    return this.toDto(updated);
  }

  async listSamples(cycleId: string) {
    await this.findCycleOrThrow(cycleId);
    const samples = await this.repo.findSamples(cycleId);
    return samples.map((s) => this.toSampleDto(s));
  }

  async addSample(cycleId: string, input: SampleInput) {
    const cycle = await this.findCycleOrThrow(cycleId);
    // Data mustahil (sebelum siklus mulai) akan merusak grafik -- tolak di sini.
    if (input.sampledAt < cycle.startedAt) {
      throw httpError(400, 'sampledAt tidak boleh sebelum siklus dimulai');
    }
    const sample = await this.repo.createSample({
      cycleId,
      sampledAt: input.sampledAt,
      fishCount: input.fishCount,
      totalWeightG: input.totalWeightG,
      note: input.note,
    });
    return this.toSampleDto(sample);
  }

  async deleteSample(cycleId: string, sampleId: string) {
    await this.findCycleOrThrow(cycleId);
    const result = await this.repo.deleteSample(cycleId, sampleId);
    if (result.count === 0) throw httpError(404, 'Sample tidak ditemukan');
  }

  async listMortality(cycleId: string) {
    await this.findCycleOrThrow(cycleId);
    const rows = await this.repo.findMortality(cycleId);
    return rows.map((m) => this.toMortalityDto(m));
  }

  async addMortality(cycleId: string, input: MortalityInput) {
    const cycle = await this.findCycleOrThrow(cycleId);
    if (input.recordedAt < cycle.startedAt) {
      throw httpError(400, 'recordedAt tidak boleh sebelum siklus dimulai');
    }
    const row = await this.repo.createMortality({
      cycleId,
      recordedAt: input.recordedAt,
      deadCount: input.deadCount,
      avgWeightG: input.avgWeightG,
      cause: input.cause,
    });
    return this.toMortalityDto(row);
  }
}

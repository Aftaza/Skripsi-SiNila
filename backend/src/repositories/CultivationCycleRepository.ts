import prisma from '../config/prisma';
import { Prisma } from '@prisma/client';

// Domain siklus budidaya + FCR (skripsi). Pola sama repository lain: bungkus
// prisma tipis, tanpa logika bisnis (itu tugas cycleService/fcrService).
export class CultivationCycleRepository {
  async findActive() {
    return prisma.cultivationCycle.findFirst({ where: { endedAt: null } });
  }

  async findMany() {
    return prisma.cultivationCycle.findMany({ orderBy: { startedAt: 'desc' } });
  }

  async findById(id: string) {
    return prisma.cultivationCycle.findUnique({ where: { id } });
  }

  async create(data: Prisma.CultivationCycleCreateInput) {
    return prisma.cultivationCycle.create({ data });
  }

  async close(id: string, endedAt: Date) {
    return prisma.cultivationCycle.update({ where: { id }, data: { endedAt } });
  }

  async findSamples(cycleId: string) {
    return prisma.biomassSample.findMany({ where: { cycleId }, orderBy: { sampledAt: 'asc' } });
  }

  async createSample(data: Prisma.BiomassSampleUncheckedCreateInput) {
    return prisma.biomassSample.create({ data });
  }

  // deleteMany + guard cycleId sekaligus -> tak perlu findUnique dulu untuk
  // memastikan sample memang milik cycle ini (count 0 = bukan milik/gak ada).
  async deleteSample(cycleId: string, sampleId: string) {
    return prisma.biomassSample.deleteMany({ where: { id: sampleId, cycleId } });
  }

  async findMortality(cycleId: string) {
    return prisma.mortalityLog.findMany({ where: { cycleId }, orderBy: { recordedAt: 'asc' } });
  }

  async createMortality(data: Prisma.MortalityLogUncheckedCreateInput) {
    return prisma.mortalityLog.create({ data });
  }

  // Pembilang FCR (RUMUS §feedGrams). feedEvent bukan null = dispense nyata,
  // bukan heartbeat 30 detik (lihat komentar schema feeding_logs).
  async findFeedingLogsInRange(start: Date, end: Date) {
    return prisma.feedingLog.findMany({
      where: { feedEvent: { not: null }, recordedAt: { gte: start, lte: end } },
      select: { recordedAt: true, feedGrams: true },
      orderBy: { recordedAt: 'asc' },
    });
  }

  // stopReasons + baseline kontrafaktual (Phase 9) -- sesi terhubung via cycleId,
  // jadi tak perlu filter tanggal terpisah.
  async findSessionsByCycle(cycleId: string) {
    return prisma.feedingSession.findMany({ where: { cycleId }, orderBy: { startedAt: 'asc' } });
  }
}

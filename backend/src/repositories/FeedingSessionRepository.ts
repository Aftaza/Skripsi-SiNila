import prisma from '../config/prisma';
import { Prisma } from '@prisma/client';

export class FeedingSessionRepository {
  async create(data: Prisma.FeedingSessionCreateInput) {
    return prisma.feedingSession.create({ data });
  }

  async update(sessionId: string, data: Prisma.FeedingSessionUpdateInput) {
    return prisma.feedingSession.update({ where: { sessionId }, data });
  }

  async findMany(page: number, limit: number) {
    const [data, total] = await Promise.all([
      prisma.feedingSession.findMany({
        orderBy: { startedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.feedingSession.count(),
    ]);
    return { data, total };
  }

  // Startup sweep: baris sesi yatim (backend restart di tengah sesi) → error
  async closeOrphaned() {
    return prisma.feedingSession.updateMany({
      where: { endedAt: null },
      data: { endedAt: new Date(), stopReason: 'error' },
    });
  }

  async findRecentCompleted(count: number) {
    return prisma.feedingSession.findMany({
      where: { endedAt: { not: null } },
      orderBy: { startedAt: 'desc' },
      take: count,
    });
  }

  // Phase 9 — siklus budidaya aktif untuk tag baseline kontrafaktual. Lookup
  // TIDAK BOLEH pernah membatalkan sesi pakan (ikan harus tetap makan walau
  // metadata penelitian gagal dibaca) -> tangkap error di sini, bukan di caller.
  async findActiveCycleId(): Promise<string | null> {
    try {
      const cycle = await prisma.cultivationCycle.findFirst({ where: { endedAt: null } });
      return cycle?.id ?? null;
    } catch (err) {
      console.error('[FeedingSessionRepository] findActiveCycleId failed:', err);
      return null;
    }
  }
}

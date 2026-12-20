import prisma from '../config/prisma';

export class DrainRecommendationRepository {
  async findAckByDay(day: Date) {
    return prisma.drainRecommendationAck.findUnique({ where: { day } });
  }

  async upsertAck(day: Date, status: string) {
    return prisma.drainRecommendationAck.upsert({
      where: { day },
      // createdAt eksplisit (jam proses Node) — konsisten saat FAKETIME aktif.
      create: { day, status, createdAt: new Date() },
      update: { status },
    });
  }
}

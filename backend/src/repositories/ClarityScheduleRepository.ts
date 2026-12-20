import prisma from '../config/prisma';

// Mirror FeedingScheduleRepository
export class ClarityScheduleRepository {
  async findAll() {
    return prisma.clarityScheduleEntry.findMany({
      orderBy: [{ hour: 'asc' }, { minute: 'asc' }],
    });
  }

  async replaceAll(entries: { hour: number; minute: number }[]) {
    return prisma.$transaction([
      prisma.clarityScheduleEntry.deleteMany(),
      prisma.clarityScheduleEntry.createMany({ data: entries }),
    ]);
  }
}

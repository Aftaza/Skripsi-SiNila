import prisma from '../config/prisma';

export class FeedingScheduleRepository {
  async findAll() {
    return prisma.feedingScheduleEntry.findMany({
      orderBy: [{ hour: 'asc' }, { minute: 'asc' }],
    });
  }

  async replaceAll(schedules: { hour: number; minute: number }[]) {
    return prisma.$transaction([
      prisma.feedingScheduleEntry.deleteMany(),
      prisma.feedingScheduleEntry.createMany({ data: schedules }),
    ]);
  }
}

import prisma from '../config/prisma';

export class WaterClarityRepository {
  async create(data: {
    nodeId:            string;
    status:            string;
    clarityIndex?:     number;
    snapshotFilename?: string;
    metrics?:          Record<string, number>;
    recordedAt?:       Date;
  }) {
    return prisma.waterClarityLog.create({
      data: {
        ...data,
        recordedAt: data.recordedAt ?? new Date(),
      },
    });
  }

  async findLatest(nodeId: string) {
    return prisma.waterClarityLog.findFirst({
      where: { nodeId },
      orderBy: { recordedAt: 'desc' },
    });
  }

  async findBySnapshotFilename(filename: string) {
    return prisma.waterClarityLog.findFirst({
      where: { snapshotFilename: filename },
      orderBy: { recordedAt: 'desc' },
    });
  }

  async countByStatusInRange(nodeId: string, status: string, startUtc: Date, endUtc: Date) {
    return prisma.waterClarityLog.count({
      where: { nodeId, status, recordedAt: { gte: startUtc, lt: endUtc } },
    });
  }

  async findMany(params: {
    nodeId?:    string;
    startDate?: string;
    endDate?:   string;
    page?:      number;
    limit?:     number;
  }) {
    const { nodeId, startDate, endDate, page = 1, limit = 50 } = params;
    const where = {
      ...(nodeId && { nodeId }),
      ...(startDate || endDate
        ? {
            recordedAt: {
              ...(startDate && { gte: new Date(startDate) }),
              ...(endDate   && { lte: new Date(endDate)   }),
            },
          }
        : {}),
    };
    const [data, total] = await Promise.all([
      prisma.waterClarityLog.findMany({
        where,
        orderBy: { recordedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.waterClarityLog.count({ where }),
    ]);
    return { data, total };
  }
}

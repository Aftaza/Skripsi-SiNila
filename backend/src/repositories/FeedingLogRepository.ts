import prisma from '../config/prisma';
import { Prisma } from '@prisma/client';

interface QueryFilters {
  nodeId?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
  /** true = hanya dispense nyata, buang baris heartbeat (feedEvent null). */
  eventsOnly?: boolean;
}

export class FeedingLogRepository {
  async create(data: Prisma.FeedingLogCreateInput) {
    return prisma.feedingLog.create({
      data: {
        ...data,
        recordedAt: data.recordedAt ?? new Date(),
      },
    });
  }

  async findMany(filters: QueryFilters) {
    const where: Prisma.FeedingLogWhereInput = {};

    if (filters.nodeId) where.nodeId = filters.nodeId;
    if (filters.eventsOnly) where.feedEvent = { not: null };
    if (filters.startDate || filters.endDate) {
      where.recordedAt = {};
      if (filters.startDate) where.recordedAt.gte = new Date(filters.startDate);
      if (filters.endDate) where.recordedAt.lte = new Date(filters.endDate);
    }

    const [data, total] = await Promise.all([
      prisma.feedingLog.findMany({
        where,
        orderBy: { recordedAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.feedingLog.count({ where }),
    ]);

    return { data, total };
  }

  async findLatestByNode(nodeId: string) {
    return prisma.feedingLog.findFirst({
      where: { nodeId },
      orderBy: { recordedAt: 'desc' },
    });
  }
}

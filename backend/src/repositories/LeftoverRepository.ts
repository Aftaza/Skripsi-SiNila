import prisma from '../config/prisma';
import { Prisma } from '@prisma/client';

interface QueryFilters {
  nodeId?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
}

export class LeftoverRepository {
  async create(data: Prisma.LeftoverLogCreateInput) {
    return prisma.leftoverLog.create({
      data: {
        ...data,
        recordedAt: data.recordedAt ?? new Date(),
      },
    });
  }

  async findMany(filters: QueryFilters) {
    const where: Prisma.LeftoverLogWhereInput = {};

    if (filters.nodeId) where.nodeId = filters.nodeId;
    if (filters.startDate || filters.endDate) {
      where.recordedAt = {};
      if (filters.startDate) where.recordedAt.gte = new Date(filters.startDate);
      if (filters.endDate) where.recordedAt.lte = new Date(filters.endDate);
    }

    const [data, total] = await Promise.all([
      prisma.leftoverLog.findMany({
        where,
        orderBy: { recordedAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.leftoverLog.count({ where }),
    ]);

    return { data, total };
  }

  async findLatestByNode(nodeId: string) {
    return prisma.leftoverLog.findFirst({
      where: { nodeId },
      orderBy: { recordedAt: 'desc' },
    });
  }

  async findBySnapshotFilename(filename: string) {
    return prisma.leftoverLog.findFirst({
      where: { snapshotFilename: filename },
      orderBy: { recordedAt: 'desc' },
    });
  }
}

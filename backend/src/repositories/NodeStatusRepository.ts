import prisma from '../config/prisma';
import { Prisma } from '@prisma/client';

interface QueryFilters {
  nodeId?: string;
  page: number;
  limit: number;
}

export class NodeStatusRepository {
  async create(data: Prisma.NodeStatusCreateInput) {
    return prisma.nodeStatus.create({ data });
  }

  async findMany(filters: QueryFilters) {
    const where: Prisma.NodeStatusWhereInput = {};

    if (filters.nodeId) where.nodeId = filters.nodeId;

    const [data, total] = await Promise.all([
      prisma.nodeStatus.findMany({
        where,
        orderBy: { recordedAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.nodeStatus.count({ where }),
    ]);

    return { data, total };
  }

  async findLatestByNode(nodeId: string) {
    return prisma.nodeStatus.findFirst({
      where: { nodeId },
      orderBy: { recordedAt: 'desc' },
    });
  }
}

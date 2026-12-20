import prisma from '../config/prisma';
import { Prisma } from '@prisma/client';

interface QueryFilters {
  nodeId?: string;
  startDate?: string;
  endDate?: string;
  sessionId?: string;
  page: number;
  limit: number;
}

export class SnapshotRepository {
  async create(data: Prisma.SnapshotRecordCreateInput) {
    return prisma.snapshotRecord.create({ data });
  }

  async findBySessionId(sessionId: string) {
    // Dataset collection: semua frame satu sesi berbagi sessionId — ambil yang
    // terbaru agar broadcast snapshot/ready tidak mengirim frame pertama terus.
    return prisma.snapshotRecord.findFirst({
      where: { sessionId },
      orderBy: { uploadedAt: 'desc' },
    });
  }

  async findMany(filters: QueryFilters) {
    const where: Prisma.SnapshotRecordWhereInput = {};

    if (filters.nodeId) where.nodeId = filters.nodeId;
    if (filters.sessionId) where.sessionId = filters.sessionId;
    if (filters.startDate || filters.endDate) {
      where.uploadedAt = {};
      if (filters.startDate) where.uploadedAt.gte = new Date(filters.startDate);
      if (filters.endDate) where.uploadedAt.lte = new Date(filters.endDate);
    }

    const [data, total] = await Promise.all([
      prisma.snapshotRecord.findMany({
        where,
        orderBy: { uploadedAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.snapshotRecord.count({ where }),
    ]);

    return { data, total };
  }
}

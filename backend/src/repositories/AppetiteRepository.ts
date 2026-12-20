import prisma from '../config/prisma';
import { Prisma } from '@prisma/client';

interface QueryFilters {
  nodeId?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
}

export class AppetiteRepository {
  async create(data: Prisma.AppetiteLogCreateInput) {
    return prisma.appetiteLog.create({
      data: {
        ...data,
        recordedAt: data.recordedAt ?? new Date(),
      },
    });
  }

  async findMany(filters: QueryFilters) {
    const where: Prisma.AppetiteLogWhereInput = {};

    if (filters.nodeId) where.nodeId = filters.nodeId;
    if (filters.startDate || filters.endDate) {
      where.recordedAt = {};
      if (filters.startDate) where.recordedAt.gte = new Date(filters.startDate);
      if (filters.endDate) where.recordedAt.lte = new Date(filters.endDate);
    }

    const [data, total] = await Promise.all([
      prisma.appetiteLog.findMany({
        where,
        orderBy: { recordedAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.appetiteLog.count({ where }),
    ]);

    return { data, total };
  }

  async findLatestByNode(nodeId: string) {
    return prisma.appetiteLog.findFirst({
      where: { nodeId },
      orderBy: { recordedAt: 'desc' },
    });
  }

  // Phase 7 (PLAN §1.2) — riwayat burst untuk tab Kalibrasi (probs per frame).
  async findBursts(filters: { page: number; limit: number; labeled?: boolean }) {
    const where: Prisma.AppetiteLogWhereInput = {};
    if (filters.labeled === true) where.label = { not: null };
    if (filters.labeled === false) where.label = null;

    const [data, total] = await Promise.all([
      prisma.appetiteLog.findMany({
        where,
        orderBy: { recordedAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.appetiteLog.count({ where }),
    ]);

    return { data, total };
  }

  async findById(id: string) {
    return prisma.appetiteLog.findUnique({ where: { id } });
  }

  async updateLabel(id: string, label: string | null) {
    return prisma.appetiteLog.update({
      where: { id },
      data: { label, labeledAt: label ? new Date() : null },
    });
  }

  // Ground truth untuk sweep: hanya burst berlabel dengan probs tersimpan
  // (baris lama pra-Phase 7 punya probs=[] — tak bisa dinilai ulang).
  async findLabeledForSweep(): Promise<{ probs: number[]; label: string }[]> {
    const rows = await prisma.appetiteLog.findMany({
      where: { label: { not: null }, probs: { isEmpty: false } },
      select: { probs: true, label: true },
    });
    return rows as { probs: number[]; label: string }[];
  }
}

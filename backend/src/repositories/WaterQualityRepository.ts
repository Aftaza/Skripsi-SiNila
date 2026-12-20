import prisma from '../config/prisma';
import { Prisma } from '@prisma/client';
import { ActuatorTransition } from '../types';

interface QueryFilters {
  nodeId?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
}

// Satu baris = satu titik telemetry dengan nilai SEKARANG ("Curr") dan nilai
// SEBELUMNYA ("Prev", dari LAG() OVER (ORDER BY recorded_at) di SQL). Baris paling
// awal (tidak ada baris sebelumnya) punya *Prev = null dari LAG — dianggap transisi
// hanya bila state pertamanya ON; state awal OFF bukan aktivitas aktuator.
export type ActuatorDiffRow = {
  recordedAt:     Date;
  waterMode:      string | null;
  waterLevel:     number | null;
  drainSeq:       string | null;
  valveIsiCurr:   boolean | null;
  valveIsiPrev:   boolean | null;
  valveKurasCurr: boolean | null;
  valveKurasPrev: boolean | null;
  pumpFillCurr:   boolean | null;
  pumpFillPrev:   boolean | null;
  pumpDrainCurr:  boolean | null;
  pumpDrainPrev:  boolean | null;
};

const ACTUATOR_FIELDS: {
  actuator: ActuatorTransition['actuator'];
  curr: keyof ActuatorDiffRow;
  prev: keyof ActuatorDiffRow;
}[] = [
  { actuator: 'valve_isi',   curr: 'valveIsiCurr',   prev: 'valveIsiPrev' },
  { actuator: 'valve_kuras', curr: 'valveKurasCurr', prev: 'valveKurasPrev' },
  { actuator: 'pump_fill',   curr: 'pumpFillCurr',   prev: 'pumpFillPrev' },
  { actuator: 'pump_drain',  curr: 'pumpDrainCurr',  prev: 'pumpDrainPrev' },
];

// Log aktuator (PLAN Phase 8 §4 W-BE #6, D5) = turunan riwayat state, BUKAN command
// log — mencatat KENYATAAN (telemetry), bukan NIAT (klik user). Diekspor terpisah dari
// query DB supaya bisa diuji tanpa DB (lihat scripts/check-actuator-transitions.ts).
// Satu baris telemetry bisa menghasilkan >1 transisi (dua aktuator berubah bersamaan
// dalam satu interval 28.8 detik) — diemit dalam urutan tetap valve_isi -> valve_kuras
// -> pump_fill -> pump_drain.
export function expandActuatorTransitions(rows: ActuatorDiffRow[]): ActuatorTransition[] {
  const out: ActuatorTransition[] = [];
  for (const row of rows) {
    for (const f of ACTUATOR_FIELDS) {
      const curr = row[f.curr] as boolean | null;
      const prev = row[f.prev] as boolean | null;
      if (curr !== null && curr !== prev && !(prev === null && curr === false)) {
        out.push({
          recordedAt: row.recordedAt.toISOString(),
          actuator:   f.actuator,
          toState:    curr,
          waterMode:  row.waterMode,
          waterLevel: row.waterLevel,
          drainSeq:   row.drainSeq,
        });
      }
    }
  }
  return out;
}

export class WaterQualityRepository {
  async create(data: Prisma.WaterQualityTelemetryCreateInput) {
    return prisma.waterQualityTelemetry.create({ data });
  }

  async findMany(filters: QueryFilters) {
    const where: Prisma.WaterQualityTelemetryWhereInput = {};

    if (filters.nodeId) where.nodeId = filters.nodeId;
    if (filters.startDate || filters.endDate) {
      where.recordedAt = {};
      if (filters.startDate) where.recordedAt.gte = new Date(filters.startDate);
      if (filters.endDate) where.recordedAt.lte = new Date(filters.endDate);
    }

    const [data, total] = await Promise.all([
      prisma.waterQualityTelemetry.findMany({
        where,
        orderBy: { recordedAt: 'desc' },
        skip: (filters.page - 1) * filters.limit,
        take: filters.limit,
      }),
      prisma.waterQualityTelemetry.count({ where }),
    ]);

    return { data, total };
  }

  async findManyForExport(filters: { nodeId?: string; startDate: string; endDate: string }, maxRows: number) {
    const where: Prisma.WaterQualityTelemetryWhereInput = {
      recordedAt: { gte: new Date(filters.startDate), lte: new Date(filters.endDate) },
    };
    if (filters.nodeId) where.nodeId = filters.nodeId;

    return prisma.waterQualityTelemetry.findMany({
      where,
      orderBy: { recordedAt: 'asc' },
      take: maxRows,
    });
  }

  async findLatestByNode(nodeId: string) {
    return prisma.waterQualityTelemetry.findFirst({
      where: { nodeId },
      orderBy: { recordedAt: 'desc' },
    });
  }

  // GET /api/telemetry/actuator-log (PLAN Phase 8 §4 W-BE #6). LAG() OVER (ORDER BY
  // recorded_at) menghitung nilai sebelumnya per kolom aktuator di satu $queryRaw;
  // filter IS DISTINCT FROM (aman terhadap NULL, beda dengan !=) menyisakan hanya baris
  // yang benar-benar berubah. Ekspansi ke ActuatorTransition[] & pagination di JS
  // (expandActuatorTransitions) karena satu baris berubah bisa jadi >1 transisi —
  // memaginasi di level SQL akan memotong di tengah baris yang punya 2 transisi.
  async findActuatorTransitions(filters: { startDate?: string; endDate?: string }): Promise<ActuatorTransition[]> {
    const conditions: Prisma.Sql[] = [];
    if (filters.startDate) conditions.push(Prisma.sql`"recordedAt" >= ${new Date(filters.startDate)}`);
    if (filters.endDate) conditions.push(Prisma.sql`"recordedAt" <= ${new Date(filters.endDate)}`);
    const whereClause = conditions.length
      ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`
      : Prisma.empty;

    // Filter tanggal dipasang SETELAH LAG supaya baris pertama di rentang tetap
    // dibandingkan dengan baris sebelum rentang (bukan dianggap tanpa histori).
    const rows = await prisma.$queryRaw<ActuatorDiffRow[]>`
      WITH diffs AS (
        SELECT
          recorded_at        AS "recordedAt",
          water_mode         AS "waterMode",
          water_level        AS "waterLevel",
          drain_seq          AS "drainSeq",
          valve_isi_status   AS "valveIsiCurr",
          LAG(valve_isi_status)   OVER (ORDER BY recorded_at) AS "valveIsiPrev",
          valve_kuras_status AS "valveKurasCurr",
          LAG(valve_kuras_status) OVER (ORDER BY recorded_at) AS "valveKurasPrev",
          pump_fill_status   AS "pumpFillCurr",
          LAG(pump_fill_status)   OVER (ORDER BY recorded_at) AS "pumpFillPrev",
          pump_drain_status  AS "pumpDrainCurr",
          LAG(pump_drain_status)  OVER (ORDER BY recorded_at) AS "pumpDrainPrev"
        FROM water_quality_telemetry
      )
      SELECT * FROM (SELECT * FROM diffs ${whereClause}) d
      WHERE "valveIsiCurr"   IS DISTINCT FROM "valveIsiPrev"
         OR "valveKurasCurr" IS DISTINCT FROM "valveKurasPrev"
         OR "pumpFillCurr"   IS DISTINCT FROM "pumpFillPrev"
         OR "pumpDrainCurr"  IS DISTINCT FROM "pumpDrainPrev"
      ORDER BY "recordedAt" DESC
    `;

    return expandActuatorTransitions(rows);
  }
}

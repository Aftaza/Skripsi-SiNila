import { DrainRecommendationRepository } from '../repositories/DrainRecommendationRepository';
import { WaterClarityRepository } from '../repositories/WaterClarityRepository';
import { wibDayRangeUtc } from '../utils/wibTime';

export class DrainRecommendationService {
  constructor(
    private readonly drainRepo: DrainRecommendationRepository,
    private readonly clarityRepo: WaterClarityRepository,
  ) {}

  async getToday() {
    const { startUtc, endUtc, dayStr } = wibDayRangeUtc();
    const [keruhCount, bersihCount, ack] = await Promise.all([
      this.clarityRepo.countByStatusInRange('node3', 'KERUH', startUtc, endUtc),
      this.clarityRepo.countByStatusInRange('node3', 'BERSIH', startUtc, endUtc),
      this.drainRepo.findAckByDay(new Date(`${dayStr}T00:00:00.000Z`)),
    ]);

    const dominant: 'KERUH' | 'BERSIH' | null =
      keruhCount === bersihCount ? null : keruhCount > bersihCount ? 'KERUH' : 'BERSIH';
    const acknowledgedStatus = (ack?.status as 'drained' | 'false_positive' | undefined) ?? null;

    return {
      date: dayStr,
      keruhCount,
      bersihCount,
      dominant,
      active: dominant === 'KERUH' && acknowledgedStatus === null,
      acknowledgedStatus,
    };
  }

  async ack(status: 'drained' | 'false_positive') {
    const { dayStr } = wibDayRangeUtc();
    await this.drainRepo.upsertAck(new Date(`${dayStr}T00:00:00.000Z`), status);
    return this.getToday();
  }
}

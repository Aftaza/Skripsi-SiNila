import { FeedingLogRepository } from '../repositories/FeedingLogRepository';

interface QueryFilters {
  nodeId?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
}

export class FeedingService {
  constructor(private readonly repository: FeedingLogRepository) {}

  // Riwayat = pemberian pakan saja. Baris heartbeat 30 detik tetap disimpan (dipakai
  // getLatest untuk level tangki & status jadwal, dan sebagai jejak counter), tapi
  // tidak boleh muncul di log — itulah yang membuat log tampak berisi ribuan
  // "pemberian pakan" padahal feeder tidak pernah jalan.
  async getHistory(filters: QueryFilters) {
    return this.repository.findMany({ ...filters, eventsOnly: true });
  }

  async getLatest(nodeId: string) {
    const data = await this.repository.findLatestByNode(nodeId);
    if (!data) {
      const error = new Error(`No feeding data found for node: ${nodeId}`) as Error & { statusCode: number };
      error.statusCode = 404;
      throw error;
    }
    return data;
  }
}

import { LeftoverRepository } from '../repositories/LeftoverRepository';

interface QueryFilters {
  nodeId?: string;
  startDate?: string;
  endDate?: string;
  page: number;
  limit: number;
}

export class LeftoverService {
  constructor(private readonly repository: LeftoverRepository) {}

  async getHistory(filters: QueryFilters) {
    return this.repository.findMany(filters);
  }

  async getLatest(nodeId: string) {
    const data = await this.repository.findLatestByNode(nodeId);
    if (!data) {
      const error = new Error(`No leftover data found for node: ${nodeId}`) as Error & { statusCode: number };
      error.statusCode = 404;
      throw error;
    }
    return data;
  }
}

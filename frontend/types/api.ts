export interface ApiResponse<T> {
  success: boolean;
  data: T;
}

export interface PaginatedResponse<T> {
  success: boolean;
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
  };
}

export interface QueryParams {
  nodeId?: string;
  page?: number;
  limit?: number;
  startDate?: string;
  endDate?: string;
  sessionId?: string;
}

import { Response } from 'express';
import { ApiResponse } from '../types';

export abstract class BaseController {
  protected handleSuccess<T>(res: Response, data: T, statusCode: number = 200): void {
    const response: ApiResponse<T> = {
      success: true,
      data,
    };
    res.status(statusCode).json(response);
  }

  protected handlePaginated<T>(
    res: Response,
    data: T[],
    meta: { page: number; limit: number; total: number }
  ): void {
    const response: ApiResponse<T[]> = {
      success: true,
      data,
      meta,
    };
    res.status(200).json(response);
  }

  protected handleError(error: unknown, res: Response, context: string): void {
    // TODO: Replace with Sentry.captureException(error) in production
    console.error(`[${context}]`, error);

    const err = error as { statusCode?: number; message?: string };
    const statusCode = err.statusCode || 500;
    const message = err.message || 'Internal Server Error';

    const response: ApiResponse = {
      success: false,
      error: { message, context },
    };
    res.status(statusCode).json(response);
  }
}

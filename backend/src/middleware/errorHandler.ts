import { Request, Response, NextFunction } from 'express';

export const errorHandler = (err: Error, _req: Request, res: Response, _next: NextFunction): void => {
  // TODO: Replace with Sentry.captureException(err) in production
  console.error('[GlobalErrorHandler]', err);

  res.status(500).json({
    success: false,
    error: {
      message: 'An unexpected error occurred.',
    },
  });
};

import { Router, Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { config } from '../config/unifiedConfig';

/**
 * OTA Routes — HTTP GET endpoint for ESP32 firmware downloads.
 * Per SRS Section 4.4: Nodes pull firmware via HTTP GET.
 * No auth required — ESP32 nodes may not have JWT capability.
 */
export const createOtaRoutes = (): Router => {
  const router = Router();

  router.get('/firmware/:filename', (req: Request, res: Response) => {
    const { filename } = req.params;

    // Sanitize filename to prevent path traversal
    const sanitized = path.basename(filename);
    const filePath = path.join(config.ota.firmwareDir, sanitized);

    if (!fs.existsSync(filePath)) {
      res.status(404).json({
        success: false,
        error: { message: 'Firmware file not found' },
      });
      return;
    }

    res.download(filePath);
  });

  return router;
};

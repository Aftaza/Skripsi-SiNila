import { Request, Response } from 'express';
import { BaseController } from './BaseController';
import { MqttService } from '../services/mqttService';
import { ClarityBurstService } from '../services/clarityBurstService';
import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';
import { ThresholdRepository } from '../repositories/ThresholdRepository';
import { FeedingSessionService } from '../services/feedingSessionService';
import {
  valveControlSchema,
  modeControlSchema,
  feedingOverrideSchema,
  snapshotRequestSchema,
  panTiltSchema,
  feedingDurationSchema,
  feedingScheduleSchema,
  feedingManualSchema,
  thresholdSchema,
  autoDrainSchema,
  irLedControlSchema,
  datasetCollectSchema,
  dispenserAngleSchema,
  node1SamplingSchema,
  node1PumpSchema,
} from '../validators/control.schema';
import { Node1SamplingConfig, Node1PumpCommand } from '../types';

export class ControlController extends BaseController {
  constructor(
    private readonly mqttService: MqttService,
    private readonly clarityBurstService: ClarityBurstService,
    private readonly settingsRepo: SystemSettingsRepository,
    private readonly thresholdRepo: ThresholdRepository,
    private readonly feedingSessionService: FeedingSessionService,
  ) {
    super();
  }

  async controlValve(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId, open_isi, open_kuras } = valveControlSchema.parse(req.body);
      this.mqttService.publishValveCommand(nodeId, open_isi, open_kuras);
      this.handleSuccess(res, {
        message: `Valve command sent: ISI=${open_isi ? 'OPEN' : 'CLOSE'}, KURAS=${open_kuras ? 'OPEN' : 'CLOSE'}`,
        nodeId,
      });
    } catch (error) {
      this.handleError(error, res, 'ControlController.controlValve');
    }
  }

  async controlMode(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId, mode } = modeControlSchema.parse(req.body);
      this.mqttService.publishModeCommand(nodeId, mode);
      this.handleSuccess(res, {
        message: `Mode command sent: ${mode}`,
        nodeId,
      });
    } catch (error) {
      this.handleError(error, res, 'ControlController.controlMode');
    }
  }

  async overrideFeeding(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId, override, reason } = feedingOverrideSchema.parse(req.body);
      this.mqttService.publishFeedingOverride(nodeId, override, reason);
      this.handleSuccess(res, {
        message: `Feeding override ${override ? 'ENABLED' : 'DISABLED'}`,
        nodeId,
        reason,
      });
    } catch (error) {
      this.handleError(error, res, 'ControlController.overrideFeeding');
    }
  }

  async requestSnapshot(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId, session_id, inference_type } = snapshotRequestSchema.parse(req.body);
      // Tanpa tipe eksplisit (snapshot manual dari FE), derivasi dari toggle
      // inferensi: hanya clarity ON → 'clarity', selain itu → 'leftover'.
      let resolvedType = inference_type;
      if (!resolvedType) {
        try {
          const settings = await this.settingsRepo.get();
          if (settings.clarityInferenceEnabled && !settings.leftoverInferenceEnabled) {
            resolvedType = 'clarity';
          } else if (settings.leftoverInferenceEnabled) {
            resolvedType = 'leftover';
          }
        } catch (err) {
          console.error('[ControlController] Failed to load inference settings for snapshot type derivation:', err);
        }
      }
      this.mqttService.publishSnapshotRequest(nodeId, session_id, resolvedType);
      this.handleSuccess(res, {
        message: 'Snapshot request sent',
        nodeId,
        ...(resolvedType ? { inference_type: resolvedType } : {}),
      });
    } catch (error) {
      this.handleError(error, res, 'ControlController.requestSnapshot');
    }
  }

  async panTilt(req: Request, res: Response): Promise<void> {
    try {
      const { pan_angle, tilt_angle } = panTiltSchema.parse(req.body);
      this.mqttService.publishPanTiltCommand(pan_angle, tilt_angle);
      this.handleSuccess(res, {
        message: `Pan/Tilt command sent: pan=${pan_angle}° tilt=${tilt_angle}°`,
        pan_angle,
        tilt_angle,
      });
    } catch (error) {
      this.handleError(error, res, 'ControlController.panTilt');
    }
  }

  async setDispenserAngle(req: Request, res: Response): Promise<void> {
    try {
      const { dispense_angle } = dispenserAngleSchema.parse(req.body);
      this.mqttService.publishAngleCommand(dispense_angle);
      this.handleSuccess(res, {
        message: `Dispenser angle set to ${dispense_angle}°`,
        dispense_angle,
      });
    } catch (error) {
      this.handleError(error, res, 'ControlController.setDispenserAngle');
    }
  }

  async setFeedingDuration(req: Request, res: Response): Promise<void> {
    try {
      const { duration_seconds, session_id } = feedingDurationSchema.parse(req.body);
      this.mqttService.publishFeedingDuration(duration_seconds, session_id);
      this.handleSuccess(res, {
        message: `Feeding duration command sent: ${duration_seconds}s`,
        duration_seconds,
        session_id,
      });
    } catch (error) {
      this.handleError(error, res, 'ControlController.setFeedingDuration');
    }
  }

  async setFeedingSchedule(req: Request, res: Response): Promise<void> {
    try {
      const { enabled } = feedingScheduleSchema.parse(req.body);
      this.mqttService.publishScheduleCommand(enabled);
      this.handleSuccess(res, {
        message: `Feeding schedule ${enabled ? 'ENABLED' : 'DISABLED'}`,
        enabled,
      });
    } catch (error) {
      this.handleError(error, res, 'ControlController.setFeedingSchedule');
    }
  }

  async manualFeed(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId } = feedingManualSchema.parse(req.body);
      // NF2: dosis manual di tengah sesi akan menembus dosis_maks sesi -> tolak.
      if (this.feedingSessionService.isActive()) {
        res.status(409).json({
          success: false,
          error: { message: 'Sesi pakan sedang berjalan; pakan manual ditolak', context: 'ControlController.manualFeed' },
        });
        return;
      }
      this.mqttService.publishManualFeedCommand(nodeId);
      this.handleSuccess(res, {
        message: 'Manual feed command sent',
        nodeId,
      });
    } catch (error) {
      this.handleError(error, res, 'ControlController.manualFeed');
    }
  }

  // Phase 8 (PLAN §4 W-BE #3): persist DULU, baru publish — controlThreshold lama
  // fire-and-forget (bug: firmware simpan di RAM, reboot -> balik ke default 59/50
  // sementara UI tampilkan angka lama).
  async controlThreshold(req: Request, res: Response): Promise<void> {
    const parsed = thresholdSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, errors: parsed.error.issues });
      return;
    }
    const { nodeId, batas_atas, batas_bawah, batas_nh3, batas_kotor, batas_bersih, timeout_isi_ms, timeout_kuras_ms } = parsed.data;
    await this.thresholdRepo.upsert(nodeId, {
      batas_atas, batas_bawah, batas_nh3, batas_kotor, batas_bersih, timeout_isi_ms, timeout_kuras_ms,
    });
    this.mqttService.publishThresholdCommand(nodeId, {
      batas_atas, batas_bawah, batas_nh3, batas_kotor, batas_bersih, timeout_isi_ms, timeout_kuras_ms,
    });
    res.status(200).json({ success: true, message: 'Threshold command sent' });
  }

  // Phase 8 (PLAN §2.2) — GET /api/control/threshold/:nodeId: FE membaca nilai
  // persisten saat mount, bukan default hardcoded yang tak pernah disinkron dari mana pun.
  async getThreshold(req: Request, res: Response): Promise<void> {
    try {
      const { nodeId } = req.params;
      const record = await this.thresholdRepo.findOrDefault(nodeId);
      this.handleSuccess(res, record);
    } catch (error) {
      this.handleError(error, res, 'ControlController.getThreshold');
    }
  }

  // Phase 8 (PLAN §2.1/§2.2, D2/D3) — POST /api/control/node1/auto-drain: memicu/batalkan
  // state machine kuras->isi di firmware node1 via field opsional `auto_drain` pada
  // topic valve/command yang sudah ada (firmware menolak bila g_mode != AUTO).
  async autoDrain(req: Request, res: Response): Promise<void> {
    try {
      const { start } = autoDrainSchema.parse(req.body);
      this.mqttService.publishValveCommand('node1', false, false, start);
      this.handleSuccess(res, { message: `Auto-drain ${start ? 'dimulai' : 'dibatalkan'}` });
    } catch (error) {
      this.handleError(error, res, 'ControlController.autoDrain');
    }
  }

  async controlIrLed(req: Request, res: Response): Promise<void> {
    try {
      const { enabled } = irLedControlSchema.parse(req.body);
      this.mqttService.publishIrLedControl(enabled);
      this.handleSuccess(res, {
        message: `IR LED ${enabled ? 'ENABLED' : 'DISABLED'}`,
        enabled,
      });
    } catch (error) {
      this.handleError(error, res, 'ControlController.controlIrLed');
    }
  }

  async node1SamplingConfig(req: Request, res: Response): Promise<void> {
    try {
      const cfg = node1SamplingSchema.parse(req.body);
      const toPublish: Node1SamplingConfig = { ...cfg };
      if (cfg.samplesPerDay) {
        toPublish.intervalMs = Math.max(
          Math.floor(86400000 / cfg.samplesPerDay),
          120000,
        );
      }
      this.mqttService.publishNode1SamplingConfig(toPublish);
      this.handleSuccess(res, { message: 'Sampling config sent', config: toPublish });
    } catch (error) {
      this.handleError(error, res, 'ControlController.node1SamplingConfig');
    }
  }

  async node1PumpCommand(req: Request, res: Response): Promise<void> {
    try {
      const cmd = node1PumpSchema.parse(req.body);
      this.mqttService.publishNode1PumpCommand(cmd as Node1PumpCommand);
      this.handleSuccess(res, { message: 'Pump command sent' });
    } catch (error) {
      this.handleError(error, res, 'ControlController.node1PumpCommand');
    }
  }

  async startDatasetCollection(req: Request, res: Response): Promise<void> {
    try {
      const { count, intervalMs, sessionId } = datasetCollectSchema.parse(req.body);

      // Respond immediately — loop berjalan di background
      this.handleSuccess(res, {
        message: `Dataset collection started: ${count} frames`,
        count,
        intervalMs,
        sessionId,
      });

      // Loop publish snapshot/command satu per satu dengan jeda intervalMs.
      // Firmware hanya handle single-shot command; backend yang mengatur laju pengambilan.
      for (let i = 0; i < count; i++) {
        if (i > 0) await new Promise<void>((r) => setTimeout(r, intervalMs));
        this.mqttService.publishSnapshotRequest('node3', sessionId);
      }
    } catch (error) {
      this.handleError(error, res, 'ControlController.startDatasetCollection');
    }
  }

  async clarityInferenceNow(req: Request, res: Response): Promise<void> {
    try {
      await this.clarityBurstService.triggerBurst('manual');
      this.handleSuccess(res, {});
    } catch (error) {
      this.handleError(error, res, 'ControlController.clarityInferenceNow');
    }
  }

  async testCvBurst(req: Request, res: Response): Promise<void> {
    try {
      this.mqttService.publishCvCommand('node3', `manual-${Date.now()}`);
      res.status(200).json({ success: true });
    } catch (error) {
      this.handleError(error, res, 'ControlController.testCvBurst');
    }
  }

  // Phase 7 (PLAN §1.2) — POST /api/control/appetite/burst-now: burst manual untuk
  // tab Kalibrasi, memakai frames/intervalMs dari DB (bukan default firmware).
  async burstAppetiteNow(req: Request, res: Response): Promise<void> {
    try {
      const settings = await this.settingsRepo.get();
      const sessionId = `manual-${Date.now()}`;
      this.mqttService.publishCvCommand('node3', sessionId, settings.appetiteFrames, settings.appetiteIntervalMs);
      this.handleSuccess(res, { message: 'Burst appetite dimulai', sessionId });
    } catch (error) {
      this.handleError(error, res, 'ControlController.burstAppetiteNow');
    }
  }
}

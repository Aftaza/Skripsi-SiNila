import { MqttService } from './mqttService';
import { WaterClarityService } from './waterClarityService';
import { WaterClarityRepository } from '../repositories/WaterClarityRepository';
import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';

const BURST_FRAMES = 5;
// ponytail: jeda tetap antar publish (pola ControlController.startDatasetCollection);
// jadikan konfigurabel bila node3 butuh laju berbeda.
const BURST_INTERVAL_MS = 2000;
const BURST_TIMEOUT_MS = 30_000;

interface PendingBurst {
  statuses: ('BERSIH' | 'KERUH')[];
  lastClarityIndex: number | null;
  lastFrame: Buffer | null;
  lastMode: string;
  expected: number;
  timer: NodeJS.Timeout;
  finalized: boolean;
}

// Phase 6: satu run (terjadwal ATAU manual) = burst maks 5 foto, 1 baris WaterClarityLog
// per run (PLAN §0.2/§2.3). Hanya frame terakhir (pemilik clarityIndex di log) yang
// disimpan ke disk/galeri lewat saveFrame, supaya hasil inferensi punya bukti foto.
export class ClarityBurstService {
  private pending = new Map<string, PendingBurst>();
  // Di-set di app.ts (SnapshotService dibuat setelah service ini); mengembalikan filename.
  saveFrame?: (frame: Buffer, sessionId: string, mode: string) => Promise<string>;

  constructor(
    private readonly mqttService: MqttService,
    private readonly clarityService: WaterClarityService,
    private readonly clarityRepo: WaterClarityRepository,
    private readonly settingsRepo: SystemSettingsRepository,
  ) {}

  isBurstSession(sessionId?: string): boolean {
    return !!sessionId && sessionId.startsWith('clarity-');
  }

  private async gateOpen(): Promise<boolean> {
    if (process.env.WATER_CLARITY_ENABLED !== 'true') return false;
    try {
      const settings = await this.settingsRepo.get();
      return settings.clarityInferenceEnabled;
    } catch (err) {
      // Aksi kontrol (bukan hook pasif) — gagal cek gate = jangan picu (fail closed).
      console.error('[ClarityBurst] Gate check failed, skip trigger:', err);
      return false;
    }
  }

  async triggerBurst(reason: 'manual' | 'scheduled'): Promise<string | null> {
    if (!(await this.gateOpen())) {
      console.log(`[ClarityBurst] Gate closed, skip trigger (${reason})`);
      return null;
    }

    const sessionId = `clarity-${Date.now()}`;
    const timer = setTimeout(() => {
      this.finalize(sessionId).catch((err) => console.error('[ClarityBurst] Timeout finalize failed:', err));
    }, BURST_TIMEOUT_MS);
    timer.unref();
    this.pending.set(sessionId, { statuses: [], lastClarityIndex: null, lastFrame: null, lastMode: 'clarity', expected: BURST_FRAMES, timer, finalized: false });

    console.log(`[ClarityBurst] Triggered (${reason}) session=${sessionId}`);

    // Loop publish snapshot/command satu per satu dengan jeda; berjalan di background
    // (pola ControlController.startDatasetCollection) — triggerBurst tidak menunggunya.
    (async () => {
      for (let i = 0; i < BURST_FRAMES; i++) {
        if (i > 0) await new Promise<void>((r) => setTimeout(r, BURST_INTERVAL_MS));
        this.mqttService.publishSnapshotRequest('node3', sessionId, 'clarity');
      }
    })().catch((err) => console.error('[ClarityBurst] Publish loop failed:', err));

    return sessionId;
  }

  async ingestFrame(sessionId: string, rotatedBuffer: Buffer, mode = 'clarity'): Promise<void> {
    const pending = this.pending.get(sessionId);
    if (!pending || pending.finalized) return;

    const result = await this.clarityService.analyzeBuffer(rotatedBuffer);
    if (result.status) {
      pending.statuses.push(result.status);
      pending.lastClarityIndex = result.clarityIndex;
      pending.lastFrame = rotatedBuffer;
      pending.lastMode = mode;
    }

    if (pending.statuses.length >= pending.expected) {
      await this.finalize(sessionId);
    }
  }

  private async finalize(sessionId: string): Promise<void> {
    const pending = this.pending.get(sessionId);
    if (!pending || pending.finalized) return;
    pending.finalized = true;
    clearTimeout(pending.timer);
    this.pending.delete(sessionId);

    if (pending.statuses.length === 0) {
      console.log(`[ClarityBurst] session=${sessionId} — semua frame ke-guard, tidak ada reading`);
      return;
    }

    const votesKeruh = pending.statuses.filter((s) => s === 'KERUH').length;
    const votesBersih = pending.statuses.length - votesKeruh;
    // Mayoritas; seri → status frame terakhir (PLAN §0.3)
    const status: 'BERSIH' | 'KERUH' =
      votesKeruh === votesBersih
        ? pending.statuses[pending.statuses.length - 1]
        : votesKeruh > votesBersih ? 'KERUH' : 'BERSIH';

    let snapshotFilename: string | undefined;
    if (pending.lastFrame && this.saveFrame) {
      try {
        snapshotFilename = await this.saveFrame(pending.lastFrame, sessionId, pending.lastMode);
      } catch (err) {
        console.error('[ClarityBurst] Simpan frame gagal (non-fatal):', err);
      }
    }

    await this.clarityRepo.create({
      nodeId: 'node3',
      status,
      clarityIndex: pending.lastClarityIndex ?? undefined,
      snapshotFilename,
      metrics: { burst: 1, frames: pending.statuses.length, votesKeruh, votesBersih },
    });
    console.log(`[ClarityBurst] session=${sessionId} finalized status=${status} frames=${pending.statuses.length}/${pending.expected}`);
  }
}

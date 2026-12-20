import { randomUUID } from 'crypto';
import { Prisma, SystemSettings } from '@prisma/client';
import { MqttService } from './mqttService';
import { FeedingSessionRepository } from '../repositories/FeedingSessionRepository';
import { LeftoverRepository } from '../repositories/LeftoverRepository';
import { FeedingScheduleRepository } from '../repositories/FeedingScheduleRepository';
import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';
import { AppetitePayload } from '../types';

// Latensi inferensi node3 terukur 1068 ms/frame (PLAN Phase 7 §5); dibulatkan ke
// 1100 untuk jitter. Sejak burst memakai jendela panjang (default 180 frame,
// jeda 0 -> ~3,2 menit) timeout tetap 30 detik akan SELALU meleset: sesi akan
// mengira node3 mati, mencatat appetiteTimeout, dan berhenti walau burst-nya
// sehat. Jadi timeout harus ikut lebar burst yang diminta.
// Terukur di lapangan 2026-07-29 pada burst 180 frame: 1051–1487 ms, rata-rata
// ~1160 ms (lebih tinggi dari 1068 ms hasil bench sunyi karena TaskMQTT/WiFi ikut
// jalan). 1300 memberi margin di atas rata-rata. Timeout kelebaran tidak berbiaya
// apa pun — ia hanya menyala saat node3 benar-benar mati; timeout kesempitan
// membunuh sesi pakan yang sehat.
const APPETITE_FRAME_MS = 1300;
const APPETITE_TIMEOUT_MARGIN_MS = 30_000; // encode frame bukti (~382 ms) + unggah + slack
function appetiteTimeoutMs(frames: number, intervalMs: number): number {
  return frames * APPETITE_FRAME_MS
       + Math.max(0, frames - 1) * intervalMs
       + APPETITE_TIMEOUT_MARGIN_MS;
}
// ponytail: tunggu tetap (fixed wait) untuk upload snapshot + analisis leftover;
// event-based (hook leftover → callback) bila fixed wait terbukti kurang andal.
const LEFTOVER_WAIT_MS = 20_000;
const VERIFY_SNAPSHOT_DELAY_MS = 15 * 60_000; // T+15 menit pasca-sesi

interface DoseMetric {
  dose:             number;
  appetiteScore:    string | null;
  appetiteTimeout:  boolean;
  leftoverDetected: boolean | null;
  coveragePercent:  number | null;
}

interface ActiveSession {
  sessionId:     string;
  nodeId:        string;
  stopRequested: boolean;
}

export class FeedingSessionService {
  private active: ActiveSession | null = null;
  private appetiteWaiter: ((p: AppetitePayload) => void) | null = null;
  private lastScheduleTick = '';
  // Phase 7 fix: state terakhir adaptiveFeedingEnabled yang DIKETAHUI, dipakai untuk
  // deteksi transisi di setiap tick scheduler (bukan sekali saat boot).
  private adaptiveEnabledLast = false;
  // Epoch ms reassert publishScheduleCommand(false) terakhir selama flag ON —
  // dipakai untuk reassert periodik (lihat SCHEDULE_REASSERT_MS di startScheduler).
  private lastScheduleReassertAt = 0;

  constructor(
    private readonly mqttService: MqttService,
    private readonly sessionRepo: FeedingSessionRepository,
    private readonly leftoverRepo: LeftoverRepository,
    private readonly scheduleRepo: FeedingScheduleRepository,
    private readonly settingsRepo: SystemSettingsRepository,
  ) {}

  // Dipanggil dari mqttService.handleAppetite (in-process, pola handleSnapshotDone)
  onAppetite(payload: AppetitePayload): void {
    if (this.active && payload.session_id === this.active.sessionId) {
      this.appetiteWaiter?.(payload);
    }
  }

  isActive(): boolean {
    return this.active !== null;
  }

  async start(nodeId = 'node2'): Promise<string> {
    if (this.active) {
      const err = new Error('Feeding session already active') as Error & { statusCode: number };
      err.statusCode = 409;
      throw err;
    }
    const sessionId = randomUUID();
    this.active = { sessionId, nodeId, stopRequested: false };

    // Phase 9 — baseline kontrafaktual: berapa dosis/gram yang AKAN diberi jadwal
    // tetap (feedMaxDoses penuh, tanpa henti dini adaptif), dicatat SEKALI saat
    // sesi mulai (bukan dihitung ulang saat dibaca — settings bisa berubah
    // sebelum sesi ini selesai). Selisih vs realisasi = penghematan pakan.
    const settings = await this.settingsRepo.get();
    const baselineDoses = settings.feedMaxDoses;
    const baselineGrams = settings.feedGramPerSecond > 0
      ? baselineDoses * settings.feedDoseDurationS * settings.feedGramPerSecond
      : null; // belum dikalibrasi -> tidak diketahui, BUKAN nol (nol = "hemat 100%", bohong)
    const cycleId = await this.sessionRepo.findActiveCycleId();
    // Phase 10 (PLAN §3.2): mode diturunkan dari sakelar, bukan input terpisah --
    // satu sumber kebenaran, tak bisa tidak sinkron dengan perilaku loop di bawah.
    const mode = settings.adaptiveStopEnabled ? 'adaptive' : 'baseline';

    await this.sessionRepo.create({ sessionId, nodeId, cycleId, baselineDoses, baselineGrams, mode });

    // Loop berjalan di background; start() langsung return sessionId
    this.runSession(sessionId, nodeId, settings).catch(async (err) => {
      console.error('[FeedingSession] Session error:', err);
      await this.finishSession(sessionId, 0, 'error', []).catch(() => {});
    });

    return sessionId;
  }

  stop(): boolean {
    if (!this.active) return false;
    this.active.stopRequested = true;
    // Bangunkan waiter yang sedang menunggu agar loop segera cek flag
    this.appetiteWaiter?.({ node_id: 'node3', score: '' });
    return true;
  }

  private async runSession(sessionId: string, nodeId: string, settings: SystemSettings): Promise<void> {
    // Phase 7 (PLAN §3/§6): parameter dosis + burst appetite dari DB, bukan process.env.
    // settings dioper dari start() (sudah di-fetch di sana untuk baseline Phase 9) —
    // tidak di-fetch ulang di sini supaya baseline & loop pakai snapshot settings yang sama.
    const doseDurationS = settings.feedDoseDurationS;
    const doseGapS      = settings.feedDoseGapS;
    // Phase 10 (PLAN §3.2): tangga smoothing hanya aktif kalau sakelarnya ON --
    // mode baseline pengujian butuh maxDoses = settings.feedMaxDoses apa adanya,
    // tak boleh bergeser sendiri di tengah trial (Cacat 2, PLAN §1).
    const maxDoses      = settings.doseSmoothingEnabled
      ? await this.effectiveMaxDoses(settings.feedMaxDoses)
      : settings.feedMaxDoses;

    const doses: DoseMetric[] = [];
    let stopReason = 'max_cap';
    let doseCount = 0;

    for (let dose = 1; dose <= maxDoses; dose++) {
      if (this.active?.stopRequested) { stopReason = 'manual'; break; }

      const doseTime = new Date();
      this.mqttService.publishFeedingDuration(doseDurationS, sessionId);
      this.mqttService.publishManualFeedCommand(nodeId, 'adaptive');
      doseCount = dose;
      console.log(`[FeedingSession] Dose ${dose}/${maxDoses} dispensed (session=${sessionId})`);

      await this.sleep(doseGapS * 1000);
      if (this.active?.stopRequested) { stopReason = 'manual'; doses.push({ dose, appetiteScore: null, appetiteTimeout: false, leftoverDetected: null, coveragePercent: null }); break; }

      // Cek appetite via burst inferensi node3 — frames/interval_ms dari DB (PLAN §5)
      this.mqttService.publishCvCommand('node3', sessionId, settings.appetiteFrames, settings.appetiteIntervalMs);
      const appetite = await this.waitForAppetite(settings.appetiteFrames, settings.appetiteIntervalMs);
      if (this.active?.stopRequested) { stopReason = 'manual'; doses.push({ dose, appetiteScore: appetite?.score ?? null, appetiteTimeout: !appetite, leftoverDetected: null, coveragePercent: null }); break; }

      // Cek leftover: minta snapshot → hook leftoverDetectionService menganalisis → baca repo
      this.mqttService.publishSnapshotRequest('node3', sessionId, 'leftover');
      await this.sleep(LEFTOVER_WAIT_MS);

      const leftover = await this.latestBackendLeftoverSince(doseTime);

      doses.push({
        dose,
        appetiteScore:    appetite?.score ?? null,
        appetiteTimeout:  !appetite,
        leftoverDetected: leftover?.detected ?? null,
        coveragePercent:  leftover?.coveragePercent ?? null,
      });

      if (this.active?.stopRequested) { stopReason = 'manual'; break; }
      // Phase 10 (PLAN §3.2/§4 WS-B): HANYA henti dini yang dipagari sakelar.
      // Burst appetite, snapshot leftover, dan doses.push di atas tetap jalan
      // tanpa syarat di kedua mode -- datanya bukti Tingkat 2 laporan (baseline
      // butuh bukti sisa pakan yang sama seperti hari adaptif, PLAN §1 Cacat 1).
      if (settings.adaptiveStopEnabled) {
        if (appetite?.score === 'RENDAH') { stopReason = 'appetite_low'; break; }
        if (leftover?.detected) { stopReason = 'leftover'; break; }
      }
      // Kedua sinyal gagal (atau sakelar off) → pagar max_cap (NF2) tetap menghentikan di batas loop
    }

    await this.finishSession(sessionId, doseCount * doseDurationS, stopReason, doses, doseCount);

    // Snapshot verifikasi pasca-sesi (input smoothing / leftover T+15mnt)
    const timer = setTimeout(() => {
      this.mqttService.publishSnapshotRequest('node3', sessionId, 'leftover');
    }, VERIFY_SNAPSHOT_DELAY_MS);
    timer.unref();
  }

  private async finishSession(
    sessionId: string,
    totalDurationSeconds: number,
    stopReason: string,
    doses: DoseMetric[],
    doseCount = doses.length,
  ): Promise<void> {
    this.active = null;
    this.appetiteWaiter = null;
    await this.sessionRepo.update(sessionId, {
      endedAt: new Date(),
      doseCount,
      totalDurationSeconds,
      stopReason,
      metrics: { doses } as unknown as Prisma.InputJsonValue,
    });
    console.log(`[FeedingSession] Session ${sessionId} ended: ${stopReason} (${doseCount} doses)`);
  }

  // Bisa diinterupsi stop(): cek flag tiap detik. Tanpa ini tombol Stop baru
  // terasa setelah jeda dosis selesai (FEED_DOSE_GAP_S, default 120 detik).
  private async sleep(ms: number): Promise<void> {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      if (this.active?.stopRequested) return;
      await new Promise((r) => setTimeout(r, Math.min(1000, deadline - Date.now())));
    }
  }

  private waitForAppetite(frames: number, intervalMs: number): Promise<AppetitePayload | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.appetiteWaiter = null;
        resolve(null); // node3 offline → lanjut pakai leftover saja (plan §5.14)
      }, appetiteTimeoutMs(frames, intervalMs));
      this.appetiteWaiter = (p) => {
        clearTimeout(timer);
        this.appetiteWaiter = null;
        resolve(p.score ? p : null);
      };
    });
  }

  private async latestBackendLeftoverSince(since: Date) {
    const latest = await this.leftoverRepo.findLatestByNode('node3');
    if (!latest || latest.source !== 'backend' || latest.recordedAt < since) return null;
    return latest;
  }

  // Smoothing 3-sesi (SRS §5.1.2): stateless — dihitung dari 3 sesi selesai terakhir.
  // ponytail: aturan tangga ±1 dari base (DB); formula kontinu bila data uji menunjukkan perlu.
  private async effectiveMaxDoses(base: number): Promise<number> {
    const recent = await this.sessionRepo.findRecentCompleted(3);
    if (recent.length === 3) {
      if (recent.every((s) => s.stopReason === 'leftover')) return Math.max(1, base - 1);
      if (recent.every((s) => s.stopReason === 'max_cap')) return base + 1;
    }
    return base;
  }

  // Startup sweep: backend restart di tengah sesi meninggalkan baris endedAt=null —
  // frontend membacanya sebagai "sesi aktif selamanya". Tandai error (plan §5 acceptance).
  async sweepOrphaned(): Promise<void> {
    const { count } = await this.sessionRepo.closeOrphaned();
    if (count > 0) console.log(`[FeedingSession] Swept ${count} orphaned session(s) -> error`);
  }

  // Node2 subscribes TOPIC_SCHEDULE_CMD fresh on every reconnect (non-retained) — a
  // node2 reboot mid-adaptive-ON re-arms its firmware schedule and there is no other
  // signal that tells it to disable again except us re-publishing. Overfeeding from
  // that double-dispense corrupts the 7-10 day FCR trial (the thesis' core measurement)
  // and can go unnoticed for days, so it needs a floor, not just edge-triggered publish.
  private static readonly SCHEDULE_REASSERT_MS = 10 * 60_000; // ~10 min = max exposure window

  // Scheduler: cek tiap menit terhadap FeedingScheduleEntry (tanpa lib cron).
  // Phase 7 fix: adaptiveFeedingEnabled dibaca dari DB DI SETIAP TICK, bukan sekali
  // saat boot — toggle di UI dulunya butuh restart backend untuk berlaku (permukaan
  // kegagalan senyap: PUT sukses 200, DB tersimpan, tapi scheduler tak pernah jalan).
  // interval selalu jalan; tick jadi no-op saat flag off (perilaku lama saat off).
  async startScheduler(): Promise<void> {
    setInterval(async () => {
      try {
        const settings = await this.settingsRepo.get();
        const enabled = settings.adaptiveFeedingEnabled;

        if (enabled !== this.adaptiveEnabledLast) {
          this.adaptiveEnabledLast = enabled;
          // Transisi dua arah (plan §5.15): ON matikan schedule internal node2 supaya
          // tak dobel dispense; OFF kembalikan, kalau tidak node2 berhenti memberi
          // pakan sama sekali setelah mode adaptif dimatikan.
          this.mqttService.publishScheduleCommand(!enabled);
          this.lastScheduleReassertAt = Date.now();
          console.log(`[FeedingSession] Adaptive feeding ${enabled ? 'ON' : 'OFF'} — firmware schedule ${enabled ? 'disabled' : 'restored'}`);
        } else if (enabled && Date.now() - this.lastScheduleReassertAt >= FeedingSessionService.SCHEDULE_REASSERT_MS) {
          // Periodic reassert while ON (~6 msg/jam, topik retensi-rendah — bukan beban
          // broker): menutup celah node2 reboot-tanpa-toggle dalam maks ~10 menit,
          // bukan berhari-hari. ponytail: polling reassert, bukan retained MQTT — node2
          // (PubSubClient, clean-session default true) resubscribe tiap reconnect jadi
          // retained kemungkinan besar akan sampai juga, tapi itu juga mengubah retensi
          // publishScheduleCommand's OTHER caller (toggle manual /feeding/schedule) tanpa
          // verifikasi end-to-end di hardware — upgrade ke retained kalau itu sudah dites.
          this.mqttService.publishScheduleCommand(false);
          this.lastScheduleReassertAt = Date.now();
          console.log('[FeedingSession] Periodic schedule reassert (adaptive ON)');
        }

        if (!enabled) return;

        const now = new Date();
        const tick = `${now.getHours()}:${now.getMinutes()}`;
        if (tick === this.lastScheduleTick) return; // guard double-fire dalam menit sama
        this.lastScheduleTick = tick;

        const entries = await this.scheduleRepo.findAll();
        const match = entries.some((e) => e.hour === now.getHours() && e.minute === now.getMinutes());
        if (match && !this.active) {
          console.log('[FeedingSession] Scheduled adaptive session starting');
          await this.start();
        }
      } catch (err) {
        console.error('[FeedingSession] Scheduler tick failed:', err);
      }
    }, 60_000).unref();
  }
}

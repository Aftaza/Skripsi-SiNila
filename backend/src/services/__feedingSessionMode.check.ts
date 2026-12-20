// Cek runnable untuk mode baseline terkontrol Phase 10 (PLAN "Mode Baseline
// Terkontrol untuk Uji Penghematan Pakan", §4 WS-B). Gaya sama seperti
// __fcrService.check.ts -- assert biasa, tanpa framework.
// Jalankan: npx tsx src/services/__feedingSessionMode.check.ts
//
// CATATAN WAKTU: LEFTOVER_WAIT_MS (konstanta produksi, 20 detik) sengaja TIDAK
// di-mock -- ini menjalankan runSession() sungguhan lewat start() publik, bukan
// tiruan logikanya. Total waktu jalan ~1-1.5 menit; wajar untuk cek sekali-jalan
// (tak ada test runner/CI di proyek ini, lihat catatan di __fcrService.check.ts).
import assert from 'assert';
import { FeedingSessionService } from './feedingSessionService';
import { FeedingSessionRepository } from '../repositories/FeedingSessionRepository';
import { LeftoverRepository } from '../repositories/LeftoverRepository';
import { FeedingScheduleRepository } from '../repositories/FeedingScheduleRepository';
import { SystemSettingsRepository } from '../repositories/SystemSettingsRepository';
import { MqttService } from './mqttService';
import { SystemSettings } from '@prisma/client';

// Cast lewat unknown (pola __fcrService.check.ts) -- duck-type minimal, hanya
// field yang benar-benar dibaca feedingSessionService. adaptiveStopEnabled &
// doseSmoothingEnabled disediakan WS-A; tsc akan komplain sampai WS-A selesai,
// itu diharapkan (lihat laporan).
function baseSettings(overrides: Partial<SystemSettings> = {}): SystemSettings {
  return {
    feedDoseDurationS:     1,
    feedDoseGapS:          0,
    feedMaxDoses:          2,
    feedGramPerSecond:     0,
    appetiteFrames:        1,
    appetiteIntervalMs:    100,
    adaptiveFeedingEnabled: true,
    adaptiveStopEnabled:   true,
    doseSmoothingEnabled:  true,
    ...overrides,
  } as unknown as SystemSettings;
}

interface RunResult {
  createArgs: { mode?: string; [k: string]: unknown };
  updateArgs: { doseCount: number; stopReason: string; metrics: { doses: Array<{ appetiteScore: string | null; leftoverDetected: boolean | null }> } };
}

// Menjalankan satu sesi penuh lewat start() publik (bukan memanggil runSession
// private langsung) supaya penurunan `mode` (PLAN §3.2) ikut teruji lewat jalur
// nyata. appetite dipaksa selalu RENDAH & leftover selalu "terdeteksi" --
// skenario paling ketat untuk membuktikan pagar adaptiveStopEnabled bekerja
// TANPA ikut mematikan burst appetite / snapshot leftover / doses.push.
function runSession(
  settings: SystemSettings,
  opts: { findRecentCompletedThrows?: boolean } = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    let createArgs: RunResult['createArgs'] = {};
    let service!: FeedingSessionService;

    const fakeMqtt = {
      publishFeedingDuration: () => {},
      publishManualFeedCommand: () => {},
      publishCvCommand: (_nodeId: string, sessionId: string) => {
        setTimeout(() => service.onAppetite({ node_id: 'node3', score: 'RENDAH', session_id: sessionId }), 0);
      },
      publishSnapshotRequest: () => {},
      publishScheduleCommand: () => {},
    } as unknown as MqttService;

    const fakeLeftoverRepo = {
      findLatestByNode: async () => ({
        source:          'backend',
        recordedAt:      new Date(),
        detected:        true,
        coveragePercent: 42,
      }),
    } as unknown as LeftoverRepository;

    const fakeSessionRepo = {
      create: async (data: RunResult['createArgs']) => { createArgs = data; },
      findActiveCycleId: async () => null,
      findRecentCompleted: async () => {
        if (opts.findRecentCompletedThrows) {
          reject(new Error('effectiveMaxDoses terpanggil walau doseSmoothingEnabled=false'));
        }
        return [];
      },
      update: async (_sessionId: string, data: RunResult['updateArgs'] & { endedAt?: Date }) => {
        if (data.endedAt) resolve({ createArgs, updateArgs: data });
      },
    } as unknown as FeedingSessionRepository;

    const fakeScheduleRepo = {} as unknown as FeedingScheduleRepository;
    const fakeSettingsRepo = { get: async () => settings } as unknown as SystemSettingsRepository;

    service = new FeedingSessionService(fakeMqtt, fakeSessionRepo, fakeLeftoverRepo, fakeScheduleRepo, fakeSettingsRepo);
    service.start().catch(reject);
  });
}

async function main() {
  // (a) adaptiveStopEnabled:false + appetite RENDAH + leftover terdeteksi ->
  // loop TIDAK boleh berhenti dini: habiskan maxDoses penuh, stopReason
  // max_cap, DAN burst/leftover/doses.push tetap tercatat di metrics (Cacat 1,
  // PLAN §1) -- ini bagian yang "paling mudah salah" kalau ikut dipagari.
  {
    const settings = baseSettings({ adaptiveStopEnabled: false, feedMaxDoses: 2, doseSmoothingEnabled: true });
    const { createArgs, updateArgs } = await runSession(settings);
    assert.strictEqual(createArgs.mode, 'baseline');
    assert.strictEqual(updateArgs.doseCount, 2);
    assert.strictEqual(updateArgs.stopReason, 'max_cap');
    const doses = updateArgs.metrics.doses;
    assert.strictEqual(doses.length, 2);
    for (const d of doses) {
      assert.strictEqual(d.appetiteScore, 'RENDAH');
      assert.strictEqual(d.leftoverDetected, true);
    }
  }

  // (b) adaptiveStopEnabled:true + appetite RENDAH -> berhenti dini pada dosis 1.
  {
    const settings = baseSettings({ adaptiveStopEnabled: true, feedMaxDoses: 5, doseSmoothingEnabled: true });
    const { createArgs, updateArgs } = await runSession(settings);
    assert.strictEqual(createArgs.mode, 'adaptive');
    assert.strictEqual(updateArgs.doseCount, 1);
    assert.strictEqual(updateArgs.stopReason, 'appetite_low');
  }

  // (c) doseSmoothingEnabled:false -> effectiveMaxDoses (sessionRepo.findRecentCompleted)
  // TIDAK PERNAH dipanggil; maxDoses = settings.feedMaxDoses apa adanya (Cacat 2, PLAN §1).
  {
    const settings = baseSettings({ adaptiveStopEnabled: true, feedMaxDoses: 1, doseSmoothingEnabled: false });
    await runSession(settings, { findRecentCompletedThrows: true });
  }

  console.log('OK: semua cek feedingSessionService mode Phase 10 lulus (pagar adaptiveStopEnabled, doseSmoothingEnabled, mode).');
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});

// Cek runnable F3-04: pakan manual ditolak (409) selama sesi pakan berjalan.
// Gaya sama seperti __fcrService.check.ts -- assert biasa, tanpa framework.
// Jalankan: npx tsx src/controllers/__manualFeedLock.check.ts
import assert from 'assert';
import { Request, Response } from 'express';
import { ControlController } from './ControlController';

let published = 0;
let active = false;
const fakeMqtt = { publishManualFeedCommand: () => { published++; } };
const fakeSession = { isActive: () => active };
const ctl = new ControlController(
  fakeMqtt as never, {} as never, {} as never, {} as never, fakeSession as never,
);

function call(): Promise<{ status: number; body: { success: boolean } }> {
  return new Promise((resolve) => {
    let status = 200;
    const res = {
      status(c: number) { status = c; return this; },
      json(body: { success: boolean }) { resolve({ status, body }); return this; },
    };
    void ctl.manualFeed({ body: { nodeId: 'node2' } } as Request, res as unknown as Response);
  });
}

(async () => {
  active = true;
  const ditolak = await call();
  assert.strictEqual(ditolak.status, 409);
  assert.strictEqual(ditolak.body.success, false);
  assert.strictEqual(published, 0, 'perintah tidak boleh terkirim saat sesi aktif');

  active = false;
  const diterima = await call();
  assert.strictEqual(diterima.status, 200);
  assert.strictEqual(published, 1);

  console.log('OK: manual feed 409 saat sesi aktif, 200 saat idle');
})();

'use client';
import { useState, useEffect, useCallback } from 'react';
import { useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api } from '@/lib/api';
import { useSensorStore } from '@/stores/sensor-store';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import type { CycleDto } from '@/types/fcr';
import type { FeedingSettings } from '@/types/sensor';
import { calibrationStats } from '@/lib/feed-calc';
import { ProfilGuide, KalibrasiGuide, NodeGuide, PenggunaGuide } from '@/components/features/settings/guides';

// Tab "Jadwal & Threshold" dihapus: form-nya menulis ke localStorage yang tidak
// dibaca siapa pun, dan nilainya menduplikasi SENSOR_PARAMS di lib/constants.ts.
// Ambang Node 1 yang sungguh berlaku diatur di halaman Kualitas Air.
type Tab = 'profil' | 'kalibrasi' | 'node' | 'pengguna';

// Form di kiri, kartu panduan di kanan; menumpuk di layar sempit.
const TWO_COL = 'grid gap-6 items-start lg:grid-cols-[minmax(0,26rem)_minmax(0,24rem)]';

const cycleSchema = z.object({
  name: z.string().min(1, 'Nama siklus wajib diisi'),
  fishType: z.enum(['nila', 'lele']),
  mode: z.enum(['baseline', 'adaptive']),
  seedCount: z.coerce.number().min(1),
  initialWeightG: z.coerce.number().min(0.1),
  targetFcr: z.coerce.number().min(0.1).max(5),
  feedingRatePercent: z.coerce.number().min(0.1).max(20),
  startedAt: z.string().min(1, 'Tanggal tebar wajib diisi'),
  notes: z.string().optional(),
});

const userSchema = z.object({
  email: z.string().email('Format email tidak valid'),
  password: z.string().min(8, 'Password minimal 8 karakter'),
});

type CycleFormData = z.infer<typeof cycleSchema>;

// ── Tab Profil: dulu FcrProfile ke localStorage, kini siklus budidaya di DB
// (kontrak /api/cycles). Siklus aktif dicegah dobel di sisi UI; 409 dari
// backend tetap ditangani jelas kalau race terjadi. ──────────────────────
function ProfileTab() {
  const form = useForm<CycleFormData>({
    resolver: zodResolver(cycleSchema) as Resolver<CycleFormData>,
    defaultValues: { fishType: 'nila', mode: 'baseline', startedAt: new Date().toISOString().slice(0, 10) },
  });
  const [activeCycle, setActiveCycle] = useState<CycleDto | null>(null);
  const [loadingActive, setLoadingActive] = useState(true);
  const [saved, setSaved] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  // Kartu panduan butuh kalibrasi + setelan loop adaptif untuk menghitung dosis maks
  // dan mendeteksi mode yang tidak sinkron. Gagal muat -> kartu diam, form tetap jalan.
  const [settings, setSettings] = useState<FeedingSettings | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.feedingSettings.get()
      .then((res) => { if (!cancelled) setSettings(res.data); })
      .catch(() => { /* kartu menampilkan em dash */ });
    return () => { cancelled = true; };
  }, []);

  const refetchActive = useCallback(async () => {
    setLoadingActive(true);
    try {
      const res = await api.cycles.getActive();
      setActiveCycle(res.data);
    } catch {
      setActiveCycle(null);
    } finally {
      setLoadingActive(false);
    }
  }, []);

  useEffect(() => { refetchActive(); }, [refetchActive]);

  async function onSubmit(data: CycleFormData) {
    setSubmitError(null);
    try {
      await api.cycles.create({
        name: data.name,
        fishType: data.fishType,
        mode: data.mode,
        seedCount: data.seedCount,
        initialWeightG: data.initialWeightG,
        targetFcr: data.targetFcr,
        feedingRatePercent: data.feedingRatePercent,
        startedAt: new Date(data.startedAt).toISOString(),
        notes: data.notes || null,
      });
      form.reset();
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      refetchActive();
    } catch (err) {
      // Backend membalas 409 saat siklus aktif lain masih berjalan.
      const msg = err instanceof Error ? err.message : 'Gagal membuat siklus.';
      setSubmitError(/409|conflict|aktif/i.test(msg) ? 'Masih ada siklus aktif — tutup dulu siklus tersebut sebelum membuat yang baru.' : msg);
    }
  }

  if (loadingActive) return <p className="text-sm text-slate-400">Memuat...</p>;

  if (activeCycle) {
    return (
      <div className={TWO_COL}>
        <Card className="p-4">
          <h3 className="font-semibold mb-2">Siklus Aktif</h3>
          <div className="space-y-1 text-sm">
            <p><span className="text-slate-500">Nama:</span> {activeCycle.name}</p>
            <p><span className="text-slate-500">Jenis:</span> {activeCycle.fishType === 'nila' ? 'Nila' : 'Lele'}</p>
            <p>
              <span className="text-slate-500">Mode:</span>{' '}
              <Badge className={activeCycle.mode === 'adaptive' ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'}>
                {activeCycle.mode === 'adaptive' ? 'Adaptif' : 'Baseline'}
              </Badge>
            </p>
            <p><span className="text-slate-500">Bibit:</span> {activeCycle.seedCount.toLocaleString('id-ID')} ekor @ {activeCycle.initialWeightG} g</p>
            <p><span className="text-slate-500">Feeding rate:</span> {activeCycle.feedingRatePercent}% &middot; <span className="text-slate-500">target FCR</span> {activeCycle.targetFcr}</p>
            <p><span className="text-slate-500">Mulai:</span> {new Date(activeCycle.startedAt).toLocaleDateString('id-ID')}</p>
          </div>
          <p className="text-xs text-slate-400 mt-3 border-t pt-2">
            Tutup siklus ini di halaman Analitik FCR sebelum membuat siklus baru.
          </p>
        </Card>
        {/* Kartu tetap tampil untuk siklus berjalan: angkanya dipakai memeriksa apakah
            dosis maks di tab Inferensi masih sesuai setelah ikan membesar. */}
        <ProfilGuide values={activeCycle} settings={settings} />
      </div>
    );
  }

  return (
    <div className={TWO_COL}>
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
      <div>
        <label className="block text-sm font-medium mb-1">Nama Siklus</label>
        <Input {...form.register('name')} placeholder="Siklus 2026-Q1" />
        {form.formState.errors.name && <p className="text-red-500 text-xs mt-1">{form.formState.errors.name.message}</p>}
      </div>
      <div>
        <label className="block text-sm font-medium mb-1">Jenis Ikan</label>
        <select {...form.register('fishType')} className="w-full border rounded px-3 py-2 text-sm dark:bg-slate-800">
          <option value="nila">Nila</option>
          <option value="lele">Lele</option>
        </select>
      </div>
      <div>
        <label className="block text-sm font-medium mb-1">Mode</label>
        <select {...form.register('mode')} className="w-full border rounded px-3 py-2 text-sm dark:bg-slate-800">
          <option value="baseline">Baseline (jadwal tetap)</option>
          <option value="adaptive">Adaptif (loop CV)</option>
        </select>
      </div>
      {([
        ['Jumlah Bibit (ekor)', 'seedCount', '1'],
        ['Bobot Awal (gram/ekor)', 'initialWeightG', '0.1'],
        ['Target FCR', 'targetFcr', '0.01'],
        ['Feeding Rate (%)', 'feedingRatePercent', '0.1'],
      ] as [string, keyof CycleFormData, string][]).map(([label, key, step]) => (
        <div key={key}>
          <label className="block text-sm font-medium mb-1">{label}</label>
          <Input type="number" step={step} {...form.register(key)} />
        </div>
      ))}
      <div>
        <label className="block text-sm font-medium mb-1">Tanggal Tebar</label>
        <Input type="date" {...form.register('startedAt')} />
        {form.formState.errors.startedAt && <p className="text-red-500 text-xs mt-1">{form.formState.errors.startedAt.message}</p>}
      </div>
      <div>
        <label className="block text-sm font-medium mb-1">Catatan (opsional)</label>
        <Input {...form.register('notes')} />
      </div>
      {submitError && <p className="text-red-500 text-sm">{submitError}</p>}
      <Button type="submit" disabled={form.formState.isSubmitting}>
        {saved ? 'Tersimpan!' : form.formState.isSubmitting ? 'Menyimpan...' : 'Mulai Siklus Baru'}
      </Button>
    </form>
    <ProfilGuide values={form.watch()} settings={settings} />
    </div>
  );
}

// ── Tab Kalibrasi: dulu gramPerSecond ke localStorage, kini blok `dispenser`
// pada GET/PUT /api/feeding-settings (kontrak brief). Alur test dispenser
// tetap: jalankan N detik -> timbang -> hitung -> simpan ke backend. ──────
function KalibrasiTab() {
  const [settings, setSettings] = useState<FeedingSettings | null>(null);
  const [loadingCurrent, setLoadingCurrent] = useState(true);
  const [duration, setDuration] = useState(10);
  const [weight, setWeight] = useState('');
  const [runs, setRuns] = useState<number[]>([]);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const current = settings?.dispenser ?? null;
  const stats = calibrationStats(runs, duration);

  useEffect(() => {
    let cancelled = false;
    api.feedingSettings.get()
      .then((res) => { if (!cancelled) setSettings(res.data); })
      .catch(() => { /* current tetap null -> tampil "belum dikalibrasi" */ })
      .finally(() => { if (!cancelled) setLoadingCurrent(false); });
    return () => { cancelled = true; };
  }, []);

  async function runTest() {
    setRunning(true);
    try { await api.control.feedingDuration(duration); }
    finally { setRunning(false); }
  }

  function addRun() {
    const w = parseFloat(weight);
    if (!Number.isFinite(w) || w <= 0) return;
    setRuns((r) => [...r, w]);
    setWeight('');
  }

  // Ulangan hanya sah untuk satu durasi. Mengubah durasi memulai seri baru,
  // kalau tidak rata-ratanya mencampur dua takaran yang berbeda.
  function changeDuration(v: number) {
    setDuration(v);
    setRuns([]);
    setWeight('');
  }

  async function saveCalibration() {
    if (stats == null || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      // calibratedAt sengaja TIDAK dikirim — server yang menetapkannya saat
      // gramPerSecond berubah, dan zod backend membuang key ini diam-diam.
      const body: Partial<FeedingSettings> = {
        dispenser: { gramPerSecond: stats.gramPerSecond, calibratedAt: null },
      };
      const res = await api.feedingSettings.update(body);
      setSettings(res.data);
      setRuns([]);
      setWeight('');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Gagal menyimpan kalibrasi.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={TWO_COL}>
      <div className="space-y-4">
        <Card className="p-4">
          <h3 className="font-semibold mb-2">Kalibrasi Tersimpan</h3>
          {loadingCurrent ? (
            <p className="text-sm text-slate-400">Memuat...</p>
          ) : current && current.gramPerSecond > 0 ? (
            <div className="text-sm space-y-1">
              <p><span className="text-slate-500">Faktor:</span> <span className="font-mono font-semibold">{current.gramPerSecond.toFixed(3)} gram/detik</span></p>
              <p><span className="text-slate-500">Dikalibrasi:</span> {current.calibratedAt ? new Date(current.calibratedAt).toLocaleString('id-ID') : '—'}</p>
            </div>
          ) : (
            <p className="text-sm text-amber-600 dark:text-amber-400">Belum dikalibrasi — perhitungan gram pakan nonaktif.</p>
          )}
        </Card>

        <p className="text-sm text-slate-500">Jalankan dispenser {duration} detik, timbang hasilnya, catat sebagai satu ulangan. Ulangi.</p>
        <div className="flex gap-2 items-center">
          <label className="text-sm" htmlFor="kalibrasi-durasi">Durasi test:</label>
          <Input
            id="kalibrasi-durasi"
            type="number"
            min={1}
            value={duration}
            onChange={(e) => changeDuration(Math.max(1, +e.target.value || 1))}
            className="w-24"
          />
          <span className="text-sm">detik</span>
        </div>
        <Button onClick={runTest} disabled={running}>{running ? 'Menjalankan...' : 'Jalankan Test Dispenser'}</Button>
        <div className="flex gap-2 items-center">
          <label className="text-sm" htmlFor="kalibrasi-bobot">Bobot hasil (gram):</label>
          <Input
            id="kalibrasi-bobot"
            type="number"
            step="0.1"
            value={weight}
            onChange={(e) => setWeight(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addRun(); } }}
            className="w-32"
          />
        </div>
        <Button variant="outline" onClick={addRun} disabled={!weight}>Tambah Ulangan</Button>

        {runs.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5">
              {runs.map((r, i) => (
                <Badge key={i} className="bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300 font-mono text-xs">
                  {r.toFixed(1)} g
                </Badge>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setRuns((r) => r.slice(0, -1))}>
                Hapus Terakhir
              </Button>
              <Button variant="outline" size="sm" onClick={() => setRuns([])}>Kosongkan</Button>
            </div>
            <p className="text-sm font-medium text-green-600">
              Faktor dari {runs.length} ulangan: {stats!.gramPerSecond.toFixed(3)} gram/detik
            </p>
            {saveError && <p className="text-xs text-red-500">{saveError}</p>}
            <Button onClick={saveCalibration} disabled={saving}>{saving ? 'Menyimpan...' : 'Simpan Kalibrasi'}</Button>
          </div>
        )}
      </div>

      <KalibrasiGuide runs={runs} durationS={duration} settings={settings} />
    </div>
  );
}

function InfoNodeTab() {
  const nodes = useSensorStore((s) => s.nodes);
  const labels: Record<1 | 2 | 3, string> = {
    1: 'Node 1 — Kualitas Air',
    2: 'Node 2 — Auto Feeder',
    3: 'Node 3 — Vision',
  };
  return (
    <div className="grid gap-6 items-start xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {([1, 2, 3] as (1 | 2 | 3)[]).map((id) => (
        <Card key={id} className="p-4">
          <h3 className="font-semibold mb-3">{labels[id]}</h3>
          <Badge className={nodes[id].status === 'online' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}>
            {nodes[id].status === 'online' ? 'Online' : 'Offline'}
          </Badge>
          <div className="text-sm mt-2 space-y-1 text-slate-500">
            <p>MCU: ESP32</p>
            <p>Firmware: <span className="text-slate-400">–</span></p>
            <p className="text-xs">Terakhir: {nodes[id].lastSeen ? new Date(nodes[id].lastSeen).toLocaleString('id-ID') : '–'}</p>
          </div>
          <p className="text-xs text-slate-400 mt-3 border-t pt-2">Pembaruan firmware dilakukan manual via USB.</p>
        </Card>
      ))}
    </div>
    <NodeGuide />
    </div>
  );
}

function PenggunaTab() {
  const form = useForm<{ email: string; password: string }>({ resolver: zodResolver(userSchema) });
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  async function onSubmit(data: { email: string; password: string }) {
    setMsg(null);
    try {
      await api.auth.register(data.email, data.password);
      setMsg({ type: 'success', text: 'Pengguna berhasil ditambahkan.' });
      form.reset();
    } catch (err: unknown) {
      setMsg({ type: 'error', text: err instanceof Error ? err.message : 'Gagal menambahkan pengguna.' });
    }
  }
  return (
    <div className={TWO_COL}>
    <div className="space-y-4">
      <h3 className="font-semibold">Tambah Pengguna Baru</h3>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
        <div>
          <label className="block text-sm font-medium mb-1">Email</label>
          <Input type="email" {...form.register('email')} />
          {form.formState.errors.email && <p className="text-red-500 text-xs mt-1">{form.formState.errors.email.message}</p>}
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">Password</label>
          <Input type="password" {...form.register('password')} />
          {form.formState.errors.password && <p className="text-red-500 text-xs mt-1">{form.formState.errors.password.message}</p>}
        </div>
        {msg && <p className={`text-sm ${msg.type === 'success' ? 'text-green-600' : 'text-red-500'}`}>{msg.text}</p>}
        <Button type="submit" disabled={form.formState.isSubmitting}>
          {form.formState.isSubmitting ? 'Menyimpan...' : 'Tambah Pengguna'}
        </Button>
      </form>
    </div>
    <PenggunaGuide />
    </div>
  );
}

const TABS: { key: Tab; label: string }[] = [
  { key: 'profil', label: 'Profil Budidaya' },
  { key: 'kalibrasi', label: 'Kalibrasi Dispenser' },
  { key: 'node', label: 'Info Node' },
  { key: 'pengguna', label: 'Manajemen Pengguna' },
];

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<Tab>('profil');
  return (
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-semibold">Pengaturan</h1>
      <div className="flex gap-1 border-b overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key)}
            className={`px-4 py-2 text-sm font-medium whitespace-nowrap -mb-px border-b-2 transition-colors
              ${activeTab === t.key ? 'border-blue-500 text-blue-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div>
        {activeTab === 'profil' && <ProfileTab />}
        {activeTab === 'kalibrasi' && <KalibrasiTab />}
        {activeTab === 'node' && <InfoNodeTab />}
        {activeTab === 'pengguna' && <PenggunaTab />}
      </div>
    </div>
  );
}

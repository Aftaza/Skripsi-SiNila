'use client';

// Kartu pendamping form Pengaturan: perincian tiap input + angka turunannya.
//
// Alasan kartu Profil menghitung dosis maks: draft skripsi Bab 5 menyatakan
// "dosis_maks diturunkan dari feeding rate (persentase biomassa)", tapi feeding
// rate diisi di sini sedangkan maxDoses diisi di Feeder > Inferensi — dua halaman
// tanpa penghubung. Angkanya penting karena baselineGrams (pembanding
// kontrafaktual penghematan pakan) = maxDoses x doseDurationS x gramPerSecond.

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Info } from 'lucide-react';
import { Card, Input } from '@/components/ui';
import {
  recommendedMaxDoses,
  calibrationStats,
  feedToTargetG,
  feedingRateBand,
  FEEDING_RATE_TABLE,
  FEEDING_RATE_SOURCE,
  SCALE_RESOLUTION_G,
} from '@/lib/feed-calc';
import type { FeedingSettings } from '@/types/sensor';

// ── Primitif tampilan ──────────────────────────────────────────────────────
export function GuideCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="p-4 space-y-3 bg-slate-50/60 dark:bg-slate-800/40">
      <div className="flex items-center gap-2">
        <Info className="h-4 w-4 text-blue-500 shrink-0" />
        <h3 className="font-semibold text-sm">{title}</h3>
      </div>
      {children}
    </Card>
  );
}

function Field({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div className="text-xs">
      <p className="font-medium text-slate-700 dark:text-slate-200">{name}</p>
      <p className="text-slate-500 dark:text-slate-400 leading-relaxed">{children}</p>
    </div>
  );
}

function Calc({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 text-xs py-1 ${strong ? 'border-y border-blue-200 dark:border-blue-800 bg-blue-50/60 dark:bg-blue-900/20 px-2 -mx-2' : ''}`}>
      <span className="text-slate-500 dark:text-slate-400">
        {label}
        {hint && <span className="block text-[10px] text-slate-400 dark:text-slate-500">{hint}</span>}
      </span>
      <span className={`font-mono whitespace-nowrap ${strong ? 'font-bold text-blue-700 dark:text-blue-300 text-sm' : 'text-slate-700 dark:text-slate-200'}`}>
        {value}
      </span>
    </div>
  );
}

function Note({ tone, children }: { tone: 'amber' | 'red' | 'slate'; children: React.ReactNode }) {
  const cls = {
    amber: 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300',
    red: 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300',
    slate: 'bg-slate-100 dark:bg-slate-700/40 border-slate-200 dark:border-slate-600 text-slate-600 dark:text-slate-300',
  }[tone];
  return (
    <div className={`flex items-start gap-2 rounded-lg border p-2 text-[11px] leading-relaxed ${cls}`}>
      {tone !== 'slate' && <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />}
      <div>{children}</div>
    </div>
  );
}

function Divider({ label }: { label: string }) {
  return <p className="text-[10px] uppercase tracking-wide text-slate-400 dark:text-slate-500 pt-1 font-medium">{label}</p>;
}

// Angka gaya Indonesia; em dash saat belum bisa dihitung supaya tidak ada "0" palsu.
const num = (v: number | null | undefined, digits = 1) =>
  v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('id-ID', { maximumFractionDigits: digits });
const gram = (v: number | null) => (v == null ? '—' : v >= 1000 ? `${num(v / 1000, 2)} kg` : `${num(v)} g`);

// Rentang FCR rujukan — Wicaksana et al. (2015), dikutip draft skripsi Bab 2.2.
const FCR_REF = { nila: '1,2 – 1,6', lele: '0,8 – 1,36' } as const;

// Tabel feeding rate rujukan; baris yang memuat bobot saat ini disorot.
function FeedingRateTable({ fishType, weightG }: { fishType: 'nila' | 'lele'; weightG: number }) {
  const active = feedingRateBand(fishType, weightG);
  const rows = FEEDING_RATE_TABLE[fishType];
  return (
    <div className="space-y-1">
      <table className="w-full text-[11px]">
        <thead>
          <tr className="text-slate-400 dark:text-slate-500 text-left">
            <th className="font-medium pb-1">Bobot (g/ekor)</th>
            <th className="font-medium pb-1 text-right">Feeding rate</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const lower = i === 0 ? 0 : rows[i - 1].upToG;
            const isActive = active === row;
            return (
              <tr
                key={row.upToG}
                className={isActive ? 'bg-blue-100/70 dark:bg-blue-900/30 font-semibold text-blue-800 dark:text-blue-300' : 'text-slate-600 dark:text-slate-300'}
              >
                <td className="py-0.5 px-1">{lower === 0 ? `≤ ${row.upToG}` : `${lower} – ${row.upToG}`}</td>
                <td className="py-0.5 px-1 text-right font-mono">
                  {row.maxPercent === row.minPercent
                    ? `${num(row.maxPercent)}%`
                    : `${num(row.maxPercent)} → ${num(row.minPercent)}%`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="text-[10px] text-slate-400 dark:text-slate-500 leading-snug">{FEEDING_RATE_SOURCE[fishType]}</p>
      {weightG > 0 && active == null && (
        <p className="text-[10px] text-amber-600 dark:text-amber-400">
          Bobot {num(weightG)} g di luar rentang tabel — tabelnya habis di {num(rows[rows.length - 1].upToG)} g.
          Jangan diekstrapolasi; pakai angka praktik pembudidaya mitra.
        </p>
      )}
    </div>
  );
}

// ── Tab Profil Budidaya ────────────────────────────────────────────────────
export interface ProfilValues {
  fishType?: 'nila' | 'lele';
  mode?: 'baseline' | 'adaptive';
  seedCount?: number | string;
  initialWeightG?: number | string;
  targetFcr?: number | string;
  feedingRatePercent?: number | string;
}

export function ProfilGuide({ values, settings }: { values: ProfilValues; settings: FeedingSettings | null }) {
  const [sessions, setSessions] = useState(3);
  const [harvestWeightG, setHarvestWeightG] = useState(250);
  const [survivalPercent, setSurvivalPercent] = useState(90);

  // Form react-hook-form mengirim string sebelum coerce zod jalan.
  const n = (v: number | string | undefined) => {
    const x = typeof v === 'string' ? parseFloat(v) : v;
    return Number.isFinite(x) ? (x as number) : 0;
  };
  const seed = n(values.seedCount);
  const w0 = n(values.initialWeightG);
  const fr = n(values.feedingRatePercent);
  const targetFcr = n(values.targetFcr);
  const fishType = values.fishType ?? 'nila';
  const band = feedingRateBand(fishType, w0);

  // Rantai penuh: respons lama pernah datang tanpa blok dispenser (lihat fallback
  // di KalibrasiTab), dan kartu tidak boleh menjatuhkan halaman karenanya.
  const gps = settings?.dispenser?.gramPerSecond ?? 0;
  const doseS = settings?.adaptiveFeeding?.doseDurationS ?? 0;
  const savedMaxDoses = settings?.adaptiveFeeding?.maxDoses ?? null;
  const adaptiveOn = settings?.adaptiveFeeding?.enabled ?? false;

  const b0 = seed * w0;
  const daily = (b0 * fr) / 100;
  const perSession = sessions > 0 ? daily / sessions : 0;
  const gramPerDose = doseS * gps;
  const recDoses = recommendedMaxDoses(perSession, doseS, gps);
  const harvestBiomass = seed * (survivalPercent / 100) * harvestWeightG;
  const totalFeed = feedToTargetG(targetFcr, harvestBiomass - b0);

  // settings null = belum termuat; jangan tuduh tidak sinkron sebelum tahu.
  const modeMismatch =
    settings == null
      ? null
      : values.mode === 'baseline' && adaptiveOn
        ? 'aktif-tapi-baseline'
        : values.mode === 'adaptive' && !adaptiveOn
          ? 'mati-tapi-adaptif'
          : null;

  return (
    <div className="space-y-3">
      <GuideCard title="Perincian Input">
        <Field name="Nama Siklus">
          Muncul sebagai baris di tabel banding Analitik FCR. Pakai penanda periode + mode agar dua
          siklus mudah dibedakan, mis. &ldquo;Baseline Agu-2026&rdquo;.
        </Field>
        <Field name="Jenis Ikan">
          Menentukan rentang FCR rujukan saat membaca hasil. Nila {FCR_REF.nila}; lele {FCR_REF.lele}{' '}
          (Wicaksana et al., 2015).
        </Field>
        <Field name="Mode">
          Hanya penanda pencatatan — <strong>tidak</strong> menyalakan atau mematikan apa pun. Sakelar
          sesungguhnya ada di{' '}
          <Link href="/feeder" className="text-blue-600 hover:underline">Feeder &gt; Inferensi &gt; Loop Adaptif</Link>.
          Samakan keduanya sebelum siklus mulai.
        </Field>
        <Field name="Jumlah Bibit">
          Dari nota tebar, bukan taksiran. Jadi penyebut Survival Rate sekaligus pengali seluruh
          biomassa — keliru di sini menggeser FCR sepanjang siklus.
        </Field>
        <Field name="Bobot Awal">
          Rata-rata hasil menimbang sampel (≥30 ekor), bukan klaim penjual benih. Dipakai sebagai W₀
          pada SGR dan sebagai bobot pengganti bila ada kematian sebelum sampling pertama.
        </Field>
        <Field name="Target FCR">
          Garis pembanding pada kartu metrik Analitik. Tidak membatasi pemberian pakan. Mulai dari
          tengah rentang rujukan jenis ikan yang dipilih.
        </Field>
        <Field name="Feeding Rate">
          Persen biomassa per hari. Menurun tajam seiring membesarnya ikan — satu angka tetap sepanjang
          siklus pasti keliru di salah satu ujungnya, jadi tinjau ulang tiap sampling. Backend hanya
          menyimpannya; satu-satunya yang memakainya untuk berhitung adalah kartu ini.
        </Field>
        <FeedingRateTable fishType={fishType} weightG={w0} />
        {band != null && fr > 0 && (fr > band.maxPercent || fr < band.minPercent) && (
          <Note tone="amber">
            {num(fr)}% di luar rentang rujukan {num(band.minPercent)}–{num(band.maxPercent)}% untuk bobot{' '}
            {num(w0)} g. Bukan berarti salah — praktik mitra dan mutu pakan bisa menggeser angka ini —
            tapi selisihnya perlu kamu jelaskan di Bab 6.
          </Note>
        )}
        <Field name="Tanggal Tebar">
          Titik t=0 untuk SGR, ADG, dan sumbu grafik. Isi tanggal tebar sebenarnya, bukan tanggal
          pemasangan alat.
        </Field>
        <Field name="Catatan">
          Merek dan kadar protein pakan, cuaca, kejadian tak biasa. Bahan Bab 6 saat menjelaskan kenapa
          dua siklus berbeda hasilnya.
        </Field>
      </GuideCard>

      <GuideCard title="Angka Turunan">
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Sesi pakan per hari</span>
          <Input
            type="number"
            min={1}
            value={sessions}
            onChange={(e) => setSessions(Math.max(1, +e.target.value || 1))}
            className="w-16 h-7 text-xs"
            aria-label="Jumlah sesi pakan per hari"
          />
        </div>

        <div>
          <Calc label="Biomassa awal" hint="jumlah bibit × bobot awal" value={gram(b0 || null)} />
          <Calc label="Ransum harian" hint={`biomassa × ${num(fr)}%`} value={gram(daily || null)} />
          <Calc label="Ransum per sesi" hint={`÷ ${sessions} sesi`} value={gram(perSession || null)} />
          <Calc
            label="Gram per dosis"
            hint={gps > 0 ? `${num(doseS)} detik × ${num(gps, 3)} g/detik` : 'dispenser belum dikalibrasi'}
            value={gramPerDose > 0 ? `${num(gramPerDose)} g` : '—'}
          />
          <Calc
            label="Dosis maks disarankan"
            hint="salin ke Feeder > Inferensi"
            value={recDoses != null ? `${recDoses} dosis` : '—'}
            strong
          />
        </div>

        {recDoses != null && savedMaxDoses != null && savedMaxDoses !== recDoses && (
          <Note tone="amber">
            Nilai tersimpan di tab Inferensi adalah <strong>{savedMaxDoses} dosis</strong> (≈{' '}
            {gram(savedMaxDoses * gramPerDose)} per sesi). Selisih ini ikut menggeser <em>baseline</em>{' '}
            kontrafaktual, jadi persentase penghematan pakan di Analitik akan terhitung dari angka yang
            salah.
          </Note>
        )}
        {settings != null && gps <= 0 && (
          <Note tone="red">
            Dispenser belum dikalibrasi — dosis maks tidak bisa dihitung, dan setiap pemberian pakan
            tercatat dengan gram <code>null</code> secara permanen. Selesaikan tab Kalibrasi lebih dulu.
          </Note>
        )}
        {modeMismatch === 'aktif-tapi-baseline' && (
          <Note tone="red">
            Mode ditandai <strong>Baseline</strong> tetapi loop adaptif sedang <strong>aktif</strong>.
            Periode baseline harus berjadwal tetap; matikan loop adaptif atau ubah mode, kalau tidak
            kedua periode jadi tak terbedakan.
          </Note>
        )}
        {modeMismatch === 'mati-tapi-adaptif' && (
          <Note tone="red">
            Mode ditandai <strong>Adaptif</strong> tetapi loop adaptif <strong>mati</strong>. Siklus ini
            akan berperilaku persis seperti baseline dan tabel banding membandingkan dua hal yang sama.
          </Note>
        )}

        <Divider label="Perkiraan sampai panen" />
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500 dark:text-slate-400">Bobot panen</span>
          <Input
            type="number" min={1} value={harvestWeightG}
            onChange={(e) => setHarvestWeightG(Math.max(0, +e.target.value || 0))}
            className="w-20 h-7 text-xs" aria-label="Target bobot panen per ekor dalam gram"
          />
          <span className="text-slate-400">g/ekor</span>
          <span className="text-slate-500 dark:text-slate-400">SR</span>
          <Input
            type="number" min={0} max={100} value={survivalPercent}
            onChange={(e) => setSurvivalPercent(Math.min(100, Math.max(0, +e.target.value || 0)))}
            className="w-16 h-7 text-xs" aria-label="Asumsi survival rate dalam persen"
          />
          <span className="text-slate-400">%</span>
        </div>
        <div>
          <Calc
            label="Biomassa panen"
            hint={`${num(seed)} ekor × ${num(survivalPercent)}% × ${num(harvestWeightG)} g`}
            value={gram(harvestBiomass || null)}
          />
          <Calc
            label="Kebutuhan pakan"
            hint={`FCR target ${num(targetFcr, 2)} × pertambahan biomassa`}
            value={gram(totalFeed)}
          />
        </div>
        <Note tone="slate">
          Perkiraan panen memakai asumsi yang kamu isi di kartu ini saja — tidak tersimpan dan tidak
          memengaruhi perhitungan FCR. Angka FCR sebenarnya berasal dari sampling bobot di{' '}
          <Link href="/analytics" className="text-blue-600 hover:underline">Analitik FCR</Link>.
        </Note>
      </GuideCard>
    </div>
  );
}

// ── Tab Kalibrasi Dispenser ────────────────────────────────────────────────
export function KalibrasiGuide({
  runs,
  durationS,
  settings,
}: {
  runs: number[];
  durationS: number;
  settings: FeedingSettings | null;
}) {
  const stats = calibrationStats(runs, durationS);
  const doseS = settings?.adaptiveFeeding?.doseDurationS ?? 0;
  const maxDoses = settings?.adaptiveFeeding?.maxDoses ?? 0;
  // Pakai hasil ulangan yang sedang berjalan bila ada, kalau tidak faktor tersimpan.
  const gpsForCheck = stats?.gramPerSecond ?? settings?.dispenser?.gramPerSecond ?? 0;
  const sessionG = maxDoses * doseS * gpsForCheck;

  return (
    <div className="space-y-3">
      <GuideCard title="Perincian Input">
        <Field name="Durasi test">
          Makin panjang, makin kecil pengaruh resolusi timbangan pada hasil bagi. Pada 10 detik,
          timbangan {num(SCALE_RESOLUTION_G, 1)} g menyumbang galat ±{num(SCALE_RESOLUTION_G / 10, 3)} g/detik;
          pada 2 detik galatnya {num(SCALE_RESOLUTION_G / 2, 3)} g/detik — lima kali lebih kasar. Pakai ≥10 detik.
        </Field>
        <Field name="Bobot hasil">
          Timbang seluruh pakan yang keluar dengan timbangan digital resolusi {num(SCALE_RESOLUTION_G, 1)} g.
          Kosongkan wadah tiap ulangan.
        </Field>
        <Field name="Ulangan">
          Draft Bab 6 (Tabel 6.7) menuntut <strong>minimal 10 ulangan</strong> per durasi, dilaporkan
          sebagai rata-rata ± simpangan baku. Ulangi pada hopper penuh dan hampir habis: tinggi isi
          memengaruhi laju keluar, dan selisihnya masuk ke ragam yang kamu laporkan.
        </Field>
      </GuideCard>

      <GuideCard title="Statistik Ulangan">
        {stats == null ? (
          <p className="text-xs text-slate-400">
            Belum ada ulangan tercatat. Jalankan test, timbang, lalu tekan &ldquo;Tambah Ulangan&rdquo;.
          </p>
        ) : (
          <div>
            <Calc label="Jumlah ulangan" hint="target ≥ 10" value={`${stats.n}`} />
            <Calc label="Rata-rata" value={`${num(stats.meanG, 2)} g`} />
            <Calc
              label="Simpangan baku"
              hint={stats.sdG == null ? 'butuh ≥ 2 ulangan' : 'sampel, pembagi n−1'}
              value={stats.sdG == null ? '—' : `${num(stats.sdG, 3)} g`}
            />
            <Calc label="Koefisien variasi" hint="SD ÷ rata-rata" value={stats.cvPercent == null ? '—' : `${num(stats.cvPercent, 1)} %`} />
            <Calc
              label="Galat resolusi"
              hint={`${num(SCALE_RESOLUTION_G, 1)} g ÷ ${num(durationS)} detik`}
              value={`± ${num(stats.resolutionErrorGps, 3)} g/detik`}
            />
            <Calc label="Faktor kalibrasi" hint="rata-rata ÷ durasi" value={`${num(stats.gramPerSecond, 3)} g/detik`} strong />
          </div>
        )}

        {stats != null && stats.n < 10 && (
          <Note tone="amber">
            Baru {stats.n} dari 10 ulangan. Angka boleh disimpan sekarang, tapi Tabel 6.7 skripsi belum
            bisa diisi sampai ulangannya cukup.
          </Note>
        )}
        {stats?.cvPercent != null && stats.cvPercent > 10 && (
          <Note tone="amber">
            CV {num(stats.cvPercent, 1)}% tergolong tinggi — keluaran dispenser belum konsisten. Periksa
            pakan menggumpal atau celah hopper sebelum memakai faktor ini, karena seluruh gram FCR
            mewarisi ragam tersebut.
          </Note>
        )}
        {sessionG > 0 && (
          <>
            <Divider label="Uji silang" />
            <Calc
              label="Satu sesi penuh"
              hint={`${maxDoses} dosis × ${num(doseS)} detik × ${num(gpsForCheck, 3)} g/detik`}
              value={gram(sessionG)}
            />
            <Note tone="slate">
              Bandingkan dengan &ldquo;Ransum per sesi&rdquo; di tab Profil Budidaya. Kalau jauh berbeda,
              salah satu dari feeding rate atau dosis maks perlu disetel ulang.
            </Note>
          </>
        )}
        <Note tone="red">
          Gram pakan <strong>dibekukan saat dicatat</strong>. Kalibrasi ulang di tengah siklus tidak
          memperbaiki dosis yang sudah lewat — itu disengaja agar FCR historis tidak bergeser, tapi
          artinya kalibrasi harus tuntas <em>sebelum</em> siklus dimulai.
        </Note>
      </GuideCard>
    </div>
  );
}

// ── Tab Info Node ──────────────────────────────────────────────────────────
export function NodeGuide() {
  return (
    <GuideCard title="Cara Membaca">
      <Field name="Status Online / Offline">
        Diturunkan dari telemetri MQTT terakhir, bukan ping. Node 2 mengirim heartbeat tiap 30 detik;
        selang lebih lama dari itu tanpa pesan akan tampak offline.
      </Field>
      <Field name="Terakhir">
        Waktu pesan terakhir yang diterima backend. Bila membeku sementara alat menyala, curigai WiFi
        atau broker, bukan sensornya.
      </Field>
      <Field name="Firmware">
        Belum dilaporkan node, jadi tetap &ldquo;–&rdquo;. Catat versi yang kamu tanam secara manual saat
        menulis Bab 5.
      </Field>
      <Note tone="slate">
        Tab ini hanya menampilkan. Pembaruan firmware lewat USB, dan Node 2 kembali ke posisi servo TUTUP
        setiap kali menyala ulang.
      </Note>
      <Note tone="amber">
        Node 2 mati listrik di tengah siklus tidak menghilangkan riwayat pakan — gram tersimpan di server.
        Yang ter-reset hanya penghitung <code>feedAmount</code>, dan penghitung itu memang tidak dipakai
        menghitung FCR.
      </Note>
    </GuideCard>
  );
}

// ── Tab Manajemen Pengguna ─────────────────────────────────────────────────
export function PenggunaGuide() {
  return (
    <GuideCard title="Perincian Input">
      <Field name="Email">
        Dipakai sebagai identitas masuk. Tidak ada verifikasi email, jadi salah ketik baru ketahuan saat
        gagal login.
      </Field>
      <Field name="Password">
        Minimal 8 karakter, disimpan sebagai hash bcrypt. Tidak ada alur lupa password — kehilangan
        password berarti perlu membuat akun baru.
      </Field>
      <Note tone="slate">
        Semua akun setara; belum ada peran atau tingkat akses. Siapa pun yang masuk dapat mengubah
        kalibrasi, ambang inferensi, dan menutup siklus.
      </Note>
      <Note tone="amber">
        Penghapusan akun belum tersedia di antarmuka dan harus dilakukan langsung di basis data.
      </Note>
    </GuideCard>
  );
}

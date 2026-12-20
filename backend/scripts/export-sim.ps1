#!/usr/bin/env powershell
# Ekspor data simulasi 7 hari (lokal -> satu berkas .tar.gz).
#
# Pemakaian (dijalankan DI LOKAL, dari folder mana pun):
#   powershell -File scripts/export-sim.ps1 2026-07-27 2026-08-02
#                                 ^hari ke-1   ^hari ke-7   (tanggal WIB)
#
# Sifat: HANYA MEMBACA. Tidak menulis ke database, tidak me-restart container.
# Aman dijalankan berapa kali pun, termasuk di tengah simulasi.
#
# Timestamp di DB tersimpan UTC; seluruh pengelompokan harian di sini memakai
# WIB (UTC+7) supaya sesi pakan pagi tidak jatuh ke hari sebelumnya.

param (
    [string]$D0 = "2026-07-27",
    [string]$D1 = "2026-08-02"
)

if ([string]::IsNullOrEmpty($D0) -or [string]::IsNullOrEmpty($D1)) {
    Write-Host "Pemakaian: powershell -File scripts/export-sim.ps1 <tanggal-hari-1> <tanggal-hari-7>" -ForegroundColor Red
    Write-Host "Contoh   : powershell -File scripts/export-sim.ps1 2026-07-27 2026-08-02" -ForegroundColor Red
    exit 1
}

# Navigasi ke root repo
$scriptDir = $PSScriptRoot
$repoRoot = Join-Path $scriptDir ".."
Set-Location $repoRoot

# Gunakan docker compose
$DC = "docker compose"

# Timestamp untuk output
$STAMP = Get-Date -Format "yyyyMMdd-HHmm"
$OUT = "trial-export-${D0}_${D1}-${STAMP}"
New-Item -ItemType Directory -Force -Path "$OUT/csv" | Out-Null
New-Item -ItemType Directory -Force -Path "$OUT/snapshots" | Out-Null

# Kredensial DB (sesuai docker-compose.yml)
$DB_USER = "sinila_user"
$DB_NAME = "sinila_db"
$DB_PASS = "sinila_pass"

# Fungsi untuk menjalankan query COPY -> CSV
function Invoke-PsqlCopy {
    param(
        [string]$name,
        [string]$sql
    )
    # Ganti placeholder __D0__ dan __D1__
    $sql = $sql -replace "__D0__", $D0
    $sql = $sql -replace "__D1__", $D1
    
    # Jalankan COPY TO STDOUT dan simpan ke file
    $query = "COPY ($sql) TO STDOUT WITH CSV HEADER"
    $csvPath = "$OUT/csv/$name.csv"
    
    # Gunakan docker compose exec untuk psql
    $cmd = "$DC exec -T db psql -U $DB_USER -d $DB_NAME -q -c ""$query"""
    
    try {
        # Jalankan command dan simpan output ke file
        $output = Invoke-Expression "$cmd 2>`$null"
        if ($LASTEXITCODE -ne 0) {
            throw "psql failed with exit code $LASTEXITCODE"
        }
        $output | Out-File -FilePath $csvPath -Encoding utf8
        
        # Hitung baris (kurangi 1 untuk header)
        $lineCount = (Get-Content $csvPath).Count - 1
        Write-Host ("  {0,-34} {1} baris" -f "$name.csv", $lineCount) -ForegroundColor Green
    } catch {
        Write-Error "Gagal mengekspor ${name}: $_"
        exit 1
    }
}

# ── CTE bersama ──────────────────────────────────────────────────────────────
# feeding_logs tidak punya kolom session_id, jadi dosis diikatkan ke sesinya
# lewat jendela waktu [started_at, ended_at]. Sesi tidak pernah tumpang tindih
# (feedingSessionService hanya mengizinkan satu sesi aktif), jadi ikatan ini
# tidak ambigu. Sesi yatim (ended_at NULL) dibatasi 3 jam.
$SESS = @"
WITH w AS (
  SELECT date '__D0__' AS d0, date '__D1__' AS d1
),
sess AS (
  SELECT
    s.session_id, s.mode, s.stop_reason, s.dose_count,
    s.baseline_doses, s.baseline_grams, s.total_duration_seconds,
    s.started_at, s.ended_at,
    ((s.started_at + interval '7 hours')::date) AS wib_day,
    (((s.started_at + interval '7 hours')::date) - w.d0 + 1) AS hari_ke,
    fl.grams AS feed_grams_logged,
    fl.n_dosis AS dosis_tercatat,
    fl.n_missing AS dosis_tanpa_massa
  FROM feeding_sessions s
  CROSS JOIN w
  LEFT JOIN LATERAL (
    SELECT COALESCE(SUM(f.feed_grams), 0) AS grams,
           COUNT(*) AS n_dosis,
           COUNT(*) FILTER (WHERE f.feed_grams IS NULL) AS n_missing
    FROM feeding_logs f
    WHERE f.feed_event IS NOT NULL
      AND f.recorded_at >= s.started_at
      AND f.recorded_at <= COALESCE(s.ended_at, s.started_at + interval '3 hours')
  ) fl ON TRUE
  WHERE ((s.started_at + interval '7 hours')::date) BETWEEN w.d0 AND w.d1
)
"@

Write-Host "== Pemeriksaan integritas + tabel analisis ==" -ForegroundColor Cyan

# ── 00 QA: dibaca PALING DULU. Semua yang bertanda WAJIB harus terpenuhi ─────
Invoke-PsqlCopy -name "00_pemeriksaan_integritas" -sql "$SESS
, chk AS (
  SELECT 1 AS urut, 'Dosis tercatat tanpa massa (feed_grams kosong)' AS pemeriksaan,
    (SELECT COUNT(*)::text FROM feeding_logs f, w
      WHERE f.feed_event IS NOT NULL AND f.feed_grams IS NULL
        AND ((f.recorded_at + interval '7 hours')::date) BETWEEN w.d0 AND w.d1) AS nilai,
    'WAJIB 0 - kalibrasi belum tersimpan saat dosis keluar; tidak bisa ditambal' AS arti
  UNION ALL SELECT 2, 'Kalibrasi dispenser (gram/detik)',
    (SELECT feed_gram_per_second::text FROM system_settings WHERE id = 1),
    'WAJIB lebih besar dari 0'
  UNION ALL SELECT 3, 'Waktu kalibrasi (WIB)',
    (SELECT COALESCE(to_char(feed_calibrated_at + interval '7 hours','YYYY-MM-DD HH24:MI'),'BELUM PERNAH') FROM system_settings WHERE id = 1),
    'WAJIB lebih awal daripada sesi pertama hari ke-1'
  UNION ALL SELECT 4, 'Pakan keluar di luar orkestrasi adaptif',
    (SELECT COUNT(*)::text FROM feeding_logs f, w
      WHERE f.feed_event IS NOT NULL AND f.feed_event <> 'adaptive'
        AND ((f.recorded_at + interval '7 hours')::date) BETWEEN w.d0 AND w.d1),
    'WAJIB 0 - jadwal firmware node2 atau tombol manual bocor'
  UNION ALL SELECT 5, 'Sesi berakhir dengan galat',
    (SELECT COUNT(*)::text FROM sess WHERE stop_reason = 'error'),
    'Bukan pelanggaran, tapi wajib masuk kolom anomali Tabel 6.13'
  UNION ALL SELECT 6, 'Hari yang mengandung lebih dari satu mode',
    (SELECT COUNT(*)::text FROM (SELECT wib_day FROM sess GROUP BY wib_day HAVING COUNT(DISTINCT mode) > 1) x),
    'WAJIB 0 - sakelar dipindah di tengah hari, hari itu tidak sebanding'
  UNION ALL SELECT 7, 'Sesi yang dosisnya melebihi dosis_maks beku',
    (SELECT COUNT(*)::text FROM sess WHERE dose_count > baseline_doses),
    'WAJIB 0 - Penyesuaian dosis otomatis masih hidup, pembanding membesar sendiri'
  UNION ALL SELECT 8, 'Penyesuaian dosis otomatis (saat ekspor)',
    (SELECT dose_smoothing_enabled::text FROM system_settings WHERE id = 1),
    'WAJIB false sepanjang pengujian'
  UNION ALL SELECT 9, 'Henti dini berbasis CV (saat ekspor)',
    (SELECT adaptive_stop_enabled::text FROM system_settings WHERE id = 1),
    'Harus sesuai mode hari terakhir: hari B false, hari A true'
  UNION ALL SELECT 10, 'Pemberian pakan adaptif (saat ekspor)',
    (SELECT adaptive_feeding_enabled::text FROM system_settings WHERE id = 1),
    'WAJIB true sepanjang tujuh hari, di kedua mode'
  UNION ALL SELECT 11, 'Jumlah sesi dalam jendela',
    (SELECT COUNT(*)::text FROM sess),
    'Bandingkan dengan jumlah jadwal per hari dikali 7'
  UNION ALL SELECT 12, 'Sesi tanpa satu pun data nafsu makan',
    (SELECT COUNT(*)::text FROM sess s WHERE NOT EXISTS (SELECT 1 FROM appetite_logs a WHERE a.session_id = s.session_id)),
    'Bila banyak, node3 mati - catat jam offline-nya'
  UNION ALL SELECT 13, 'Rentang tanggal sesi yang benar-benar ada',
    (SELECT COALESCE(min(wib_day)::text,'-') || ' s/d ' || COALESCE(max(wib_day)::text,'-') FROM sess),
    'Harus sama persis dengan jendela yang diminta'
)
SELECT urut, pemeriksaan, nilai, arti FROM chk ORDER BY urut"

# ── Tabel 6.13 — data harian ────────────────────────────────────────────────
Invoke-PsqlCopy -name "t613_data_harian" -sql "$SESS
, lo AS (
  SELECT ((recorded_at + interval '7 hours')::date) AS d,
         COUNT(*) FILTER (WHERE detected) AS n_terdeteksi,
         COUNT(*) AS n_pemeriksaan
  FROM leftover_logs GROUP BY 1
), wq AS (
  SELECT ((recorded_at + interval '7 hours')::date) AS d,
         round(avg(temperature_value)::numeric, 2) AS suhu_rata,
         round(min(temperature_value)::numeric, 2) AS suhu_min,
         round(max(temperature_value)::numeric, 2) AS suhu_maks
  FROM water_quality_telemetry WHERE temperature_value IS NOT NULL GROUP BY 1
)
SELECT
  s.hari_ke, s.wib_day AS tanggal,
  string_agg(DISTINCT s.mode, '/') AS mode,
  COUNT(*) AS jumlah_sesi,
  round(SUM(s.feed_grams_logged)::numeric, 2) AS pakan_dikeluarkan_g,
  round(AVG(s.feed_grams_logged)::numeric, 2) AS pakan_per_sesi_g,
  COUNT(*) FILTER (WHERE s.stop_reason = 'appetite_low') AS berhenti_appetite,
  COUNT(*) FILTER (WHERE s.stop_reason = 'leftover')     AS berhenti_sisa_pakan,
  COUNT(*) FILTER (WHERE s.stop_reason = 'max_cap')      AS berhenti_batas_atas,
  COUNT(*) FILTER (WHERE s.stop_reason IN ('manual','error')) AS berhenti_lain,
  COALESCE(lo.n_terdeteksi, 0)  AS sisa_pakan_terdeteksi,
  COALESCE(lo.n_pemeriksaan, 0) AS pemeriksaan_sisa_pakan,
  wq.suhu_rata, wq.suhu_min, wq.suhu_maks,
  '' AS mortalitas_ISI_MANUAL,
  '' AS anomali_ISI_MANUAL
FROM sess s
LEFT JOIN lo ON lo.d = s.wib_day
LEFT JOIN wq ON wq.d = s.wib_day
GROUP BY s.hari_ke, s.wib_day, lo.n_terdeteksi, lo.n_pemeriksaan, wq.suhu_rata, wq.suhu_min, wq.suhu_maks
ORDER BY s.hari_ke"

# ── Tabel 6.14 — ringkasan per mode + penghematan ───────────────────────────
Invoke-PsqlCopy -name "t614a_ringkasan_per_mode" -sql "$SESS
SELECT
  mode,
  COUNT(DISTINCT wib_day) AS jumlah_hari,
  COUNT(*) AS jumlah_sesi,
  round(SUM(feed_grams_logged)::numeric, 2) AS total_pakan_g,
  round(AVG(feed_grams_logged)::numeric, 2) AS rata_per_sesi_g,
  round(STDDEV_SAMP(feed_grams_logged)::numeric, 2) AS simpangan_baku_per_sesi_g,
  round(MIN(feed_grams_logged)::numeric, 2) AS min_per_sesi_g,
  round(MAX(feed_grams_logged)::numeric, 2) AS maks_per_sesi_g,
  round((SUM(feed_grams_logged) / NULLIF(COUNT(DISTINCT wib_day), 0))::numeric, 2) AS rata_per_hari_g,
  round(AVG(dose_count)::numeric, 2) AS rata_dosis_per_sesi
FROM sess GROUP BY mode ORDER BY mode"

Invoke-PsqlCopy -name "t614b_penghematan" -sql "$SESS
SELECT
  round(b::numeric, 2)  AS baseline_rata_per_sesi_g,
  round(ad::numeric, 2) AS adaptif_rata_per_sesi_g,
  round((b - ad)::numeric, 2) AS selisih_per_sesi_g,
  round((100 * (b - ad) / NULLIF(b, 0))::numeric, 2) AS penghematan_persen
FROM (
  SELECT (SELECT AVG(feed_grams_logged) FROM sess WHERE mode = 'baseline') AS b,
         (SELECT AVG(feed_grams_logged) FROM sess WHERE mode = 'adaptive') AS ad
) t"

# ── Tabel 6.15 — apakah pembandingnya sahih ─────────────────────────────────
Invoke-PsqlCopy -name "t615_verifikasi_pembanding" -sql "$SESS
SELECT
  round(est::numeric, 2)   AS estimasi_parameter_g_per_sesi,
  round(ukur::numeric, 2)  AS terukur_hari_baseline_g_per_sesi,
  round((ukur - est)::numeric, 2) AS selisih_g,
  round((100 * (ukur - est) / NULLIF(est, 0))::numeric, 2) AS selisih_relatif_persen
FROM (
  SELECT (SELECT AVG(baseline_grams)     FROM sess WHERE mode = 'baseline') AS est,
         (SELECT AVG(feed_grams_logged)  FROM sess WHERE mode = 'baseline') AS ukur
) t"

# ── Tabel 6.16 — distribusi alasan berhenti pada hari adaptif ───────────────
Invoke-PsqlCopy -name "t616_alasan_berhenti_adaptif" -sql "$SESS
SELECT
  COALESCE(stop_reason, '(kosong)') AS alasan_penghentian,
  COUNT(*) AS jumlah_sesi,
  round(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 2) AS persentase
FROM sess WHERE mode = 'adaptive'
GROUP BY stop_reason ORDER BY jumlah_sesi DESC"

# ── Tabel 6.17 — penimbangan & mortalitas yang tercatat di sistem ───────────
Invoke-PsqlCopy -name "t617_biomassa_mortalitas" -sql "
SELECT 'penimbangan' AS jenis,
       to_char(sampled_at + interval '7 hours', 'YYYY-MM-DD HH24:MI') AS waktu_wib,
       fish_count::text AS jumlah,
       total_weight_g::text AS total_gram,
       round((total_weight_g / NULLIF(fish_count, 0))::numeric, 2)::text AS rata_gram_per_ekor,
       COALESCE(note, '') AS catatan
FROM biomass_samples
UNION ALL
SELECT 'mortalitas',
       to_char(recorded_at + interval '7 hours', 'YYYY-MM-DD HH24:MI'),
       dead_count::text, COALESCE(avg_weight_g, 0)::text, '', COALESCE(cause, '')
FROM mortality_logs
ORDER BY 2"

# ── Data mentah tingkat sesi: unit analisis sebenarnya ──────────────────────
Invoke-PsqlCopy -name "06_sesi_rinci" -sql "$SESS
SELECT
  hari_ke, wib_day AS tanggal, mode,
  to_char(started_at + interval '7 hours', 'YYYY-MM-DD HH24:MI:SS') AS mulai_wib,
  to_char(ended_at   + interval '7 hours', 'YYYY-MM-DD HH24:MI:SS') AS selesai_wib,
  round(EXTRACT(EPOCH FROM (ended_at - started_at))::numeric / 60, 1) AS lama_menit,
  dose_count AS dosis_keluar,
  baseline_doses AS dosis_maks_beku,
  round(feed_grams_logged::numeric, 2) AS pakan_g,
  round(baseline_grams::numeric, 2) AS pakan_baseline_g,
  stop_reason AS alasan_berhenti,
  dosis_tercatat, dosis_tanpa_massa,
  total_duration_seconds, session_id
FROM sess ORDER BY started_at"

Write-Host "== Tabel mentah (cadangan bila ada kolom yang belum terpikir) ==" -ForegroundColor Cyan

# Raw tables
Invoke-PsqlCopy -name "raw_feeding_sessions" -sql "SELECT * FROM feeding_sessions WHERE ((started_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY started_at"
Invoke-PsqlCopy -name "raw_feeding_logs" -sql "SELECT * FROM feeding_logs WHERE feed_event IS NOT NULL AND ((recorded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY recorded_at"
Invoke-PsqlCopy -name "raw_appetite_logs" -sql "SELECT * FROM appetite_logs WHERE ((recorded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY recorded_at"
Invoke-PsqlCopy -name "raw_leftover_logs" -sql "SELECT * FROM leftover_logs WHERE ((recorded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY recorded_at"
Invoke-PsqlCopy -name "raw_water_quality" -sql "SELECT * FROM water_quality_telemetry WHERE ((recorded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY recorded_at"
Invoke-PsqlCopy -name "raw_node_status" -sql "SELECT * FROM node_status WHERE ((recorded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY recorded_at"
Invoke-PsqlCopy -name "raw_snapshot_records" -sql "SELECT * FROM snapshot_records WHERE ((uploaded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY uploaded_at"
Invoke-PsqlCopy -name "raw_system_settings" -sql "SELECT * FROM system_settings"
Invoke-PsqlCopy -name "raw_feeding_schedule" -sql "SELECT * FROM feeding_schedule_entries ORDER BY hour, minute"
Invoke-PsqlCopy -name "raw_node_thresholds" -sql "SELECT * FROM node_thresholds"

# ── Salinan penuh database (asuransi) ───────────────────────────────────────
Write-Host "== Salinan penuh database ==" -ForegroundColor Cyan
$dumpPath = "$OUT/db_lengkap.sql.gz"
$dumpCmd = "$DC exec -T db sh -c ""pg_dump -U $DB_USER -d $DB_NAME | gzip"" > ""$dumpPath"" 2>nul"
try {
    cmd /c $dumpCmd
    if ($LASTEXITCODE -ne 0) {
        throw "pg_dump failed with exit code $LASTEXITCODE"
    }
    $dumpSize = (Get-Item $dumpPath).Length / 1KB
    Write-Host "  db_lengkap.sql.gz                 $([math]::Round($dumpSize, 2)) KB" -ForegroundColor Green
} catch {
    Write-Error "Gagal membuat dump database: $_"
    exit 1
}

# ── Foto yang dirujuk log saja ──────────────────────────────────────────────
Write-Host "== Foto snapshot yang dirujuk log ==" -ForegroundColor Cyan

# Dapatkan daftar file snapshot
$snapshotListPath = "$OUT/snapshots/_daftar.txt"
$snapshotQuery = @"
  SELECT DISTINCT snapshot_filename FROM leftover_logs
   WHERE snapshot_filename IS NOT NULL
     AND ((recorded_at + interval '7 hours')::date) BETWEEN date '$D0' AND date '$D1'
  UNION
  SELECT DISTINCT filename FROM snapshot_records
   WHERE session_id IS NOT NULL
     AND ((uploaded_at + interval '7 hours')::date) BETWEEN date '$D0' AND date '$D1'
"@

$psqlCmd = "$DC exec -T db psql -U $DB_USER -d $DB_NAME -t -A -c ""$snapshotQuery"""
$fileList = Invoke-Expression "$psqlCmd 2>`$null" | Where-Object { $_ -ne "" }

$fileList | Out-File -FilePath $snapshotListPath -Encoding utf8

$n_ok = 0
$n_hilang = 0
$hilangPath = "$OUT/snapshots/_hilang.txt"

foreach ($f in $fileList) {
    $sourcePath = "uploads/snapshots/$f"
    $destPath = "$OUT/snapshots/$f"
    if (Test-Path $sourcePath) {
        Copy-Item $sourcePath $destPath -Force
        $n_ok++
    } else {
        Add-Content -Path $hilangPath -Value $f
        $n_hilang++
    }
}

Write-Host "  tersalin: $n_ok · hilang di disk: $n_hilang" -ForegroundColor Green

# ── Lembar manual: satu-satunya data yang tidak dipunyai sistem ─────────────
@"
hari_ke,tanggal,mode_B_atau_A,mortalitas_ekor,suhu_air_manual_c,cuaca,isi_ulang_hopper_jam,isi_ulang_hopper_gram,listrik_padam_jam,node_offline,pakan_manual_oleh_orang_lain,kesan_mata_respons_ikan,anomali_lain
1,,B,,,,,,,,TIDAK,,
2,,A,,,,,,,,TIDAK,,
3,,B,,,,,,,,TIDAK,,
4,,A,,,,,,,,TIDAK,,
5,,B,,,,,,,,TIDAK,,
6,,A,,,,,,,,TIDAK,,
7,,B,,,,,,,,TIDAK,,
"@ | Out-File -FilePath "$OUT/csv/manual_catatan_harian.csv" -Encoding utf8

@"
titik,tanggal,jam,lama_puasa_jam,jumlah_ekor_ditimbang,total_massa_g,bobot_rata_g_per_ekor,populasi_ekor,biomassa_kg,resolusi_timbangan_g,operator,catatan
awal_hari_0,,,,,,,,,,,
akhir_hari_7,,,,,,,,,,,
"@ | Out-File -FilePath "$OUT/csv/manual_penimbangan.csv" -Encoding utf8

@"
ulangan,kondisi_hopper,durasi_detik,massa_gram,gram_per_detik,catatan
1,penuh,,,,
2,penuh,,,,
3,penuh,,,,
4,penuh,,,,
5,penuh,,,,
6,hampir habis,,,,
7,hampir habis,,,,
8,hampir habis,,,,
9,hampir habis,,,,
10,hampir habis,,,,
"@ | Out-File -FilePath "$OUT/csv/manual_kalibrasi_dispenser.csv" -Encoding utf8

@"
parameter,nilai,sumber_penetapan
Komoditas,Nila (Oreochromis niloticus),-
Jumlah populasi (ekor),,Pencacahan/estimasi bersama pembudidaya
Bobot rata-rata awal (g/ekor),,Penimbangan sampel hari ke-0
Estimasi biomassa awal (kg),,Bobot rata-rata x populasi
Feeding rate rujukan (%/hari),,FAO ADCP/REP/87/26 Lamp. XIII Tabel 6
Ransum harian hasil turunan (g/hari),,Feeding rate x biomassa awal
Jumlah sesi per hari,,Jadwal pemberian pakan
Takaran maksimum per sesi / dosis_maks,,Ransum harian : jumlah sesi
Durasi satu dosis (detik),,Pengaturan feedDoseDurationS
Kalibrasi dispenser (g/detik),,Rata-rata >=10 ulangan
Ambang appetite hasil rekalibrasi,,Sweep atas burst berlabel hari ke-0
Merek & kadar protein pakan,,Kemasan pakan
"@ | Out-File -FilePath "$OUT/csv/manual_parameter_beku.csv" -Encoding utf8

@"
pertanyaan,jawaban
Ukuran wadah / kepadatan tebar / umur ikan,
Merek pakan / kadar protein / ukuran pelet / harga per kg,
Jadwal & takaran pemberian pakan biasanya,
Bagaimana takaran itu ditentukan,
FCR historis yang biasa dicapai,
Bagaimana FCR itu dihitung,
Kendala terbesar manajemen pakan,
Pernah mengalami pemborosan pakan / bagaimana mengetahuinya,
"@ | Out-File -FilePath "$OUT/csv/manual_wawancara.csv" -Encoding utf8

# ── BACA_INI.txt ────────────────────────────────────────────────────────────
$readmeContent = @"
Ekspor pengujian lapangan SiNila
Jendela WIB   : $D0 s/d $D1
Waktu ekspor  : $(Get-Date -Format "yyyy-MM-dd HH:mm:ss K")
Host          : $env:COMPUTERNAME

URUTAN MEMBACA
1. csv/00_pemeriksaan_integritas.csv  <- WAJIB dibaca pertama.
   Setiap baris bertanda WAJIB harus terpenuhi. Kalau tidak, jangan hitung
   persentase penghematan sebelum penyebabnya dipahami dan dicatat.
2. csv/06_sesi_rinci.csv              <- unit analisis sebenarnya (per sesi).
3. csv/t613..t617                     <- sudah berbentuk Tabel 6.13-6.17 laporan.
4. csv/manual_*.csv                   <- ketik dari lembar kertas lapangan.
5. db_lengkap.sql.gz                  <- salinan penuh, kalau ada kolom
   yang ternyata dibutuhkan tapi belum diekspor.

CATATAN
- Seluruh kolom tanggal/jam sudah dikonversi ke WIB.
- Gram pakan diambil dari feeding_logs.feed_grams yang DIBEKUKAN saat dosis
  keluar, bukan dihitung ulang dengan kalibrasi sekarang.
- Kolom berakhiran _ISI_MANUAL memang sengaja kosong.
"@

$readmeContent | Out-File -FilePath "$OUT/BACA_INI.txt" -Encoding utf8

# ── Arsipkan semuanya ────────────────────────────────────────────────────────
Write-Host "" -ForegroundColor Cyan
Write-Host "Membuat arsip..." -ForegroundColor Yellow

# Gunakan tar (jika tersedia via Git Bash) atau Compress-Archive
if (Get-Command tar -ErrorAction SilentlyContinue) {
    & tar -czf "$OUT.tar.gz" -C . "$OUT"
    $archiveSize = (Get-Item "$OUT.tar.gz").Length / 1KB
    Write-Host "" -ForegroundColor Cyan
    Write-Host "SELESAI -> $(Get-Location)/$OUT.tar.gz  ($([math]::Round($archiveSize, 2)) KB)" -ForegroundColor Green
    Write-Host "Berkas siap diunduh." -ForegroundColor Green
} else {
    # Fallback ke Compress-Archive (PowerShell native)
    Compress-Archive -Path "$OUT/*" -DestinationPath "$OUT.tar.gz" -Force
    $archiveSize = (Get-Item "$OUT.tar.gz").Length / 1KB
    Write-Host "" -ForegroundColor Cyan
    Write-Host "SELESAI -> $(Get-Location)/$OUT.tar.gz  ($([math]::Round($archiveSize, 2)) KB)" -ForegroundColor Green
    Write-Host "Berkas siap diunduh." -ForegroundColor Green
}

#!/usr/bin/env bash
# Ekspor data pengujian lapangan 7 hari (VPS -> satu berkas .tar.gz).
#
# Pemakaian (dijalankan DI VPS, dari folder mana pun):
#   bash scripts/export-trial.sh 2026-08-15 2026-08-21
#                                 ^hari ke-1   ^hari ke-7   (tanggal WIB)
#
# Sifat: HANYA MEMBACA. Tidak menulis ke database, tidak me-restart container.
# Aman dijalankan berapa kali pun, termasuk di tengah trial.
#
# Timestamp di DB tersimpan UTC; seluruh pengelompokan harian di sini memakai
# WIB (UTC+7) supaya sesi pakan pagi tidak jatuh ke hari sebelumnya.
set -euo pipefail

D0="${1:-}"; D1="${2:-}"
if [[ -z "$D0" || -z "$D1" ]]; then
  echo "Pemakaian: bash scripts/export-trial.sh <tanggal-hari-1> <tanggal-hari-7>" >&2
  echo "Contoh   : bash scripts/export-trial.sh 2026-08-15 2026-08-21" >&2
  exit 1
fi

cd "$(dirname "$0")/.."
DC="docker compose"; command -v docker-compose >/dev/null 2>&1 && ! docker compose version >/dev/null 2>&1 && DC="docker-compose"

STAMP="$(date +%Y%m%d-%H%M)"
OUT="trial-export-${D0}_${D1}-${STAMP}"
mkdir -p "$OUT/csv" "$OUT/snapshots"

PSQL=($DC exec -T db psql -U sinila_user -d sinila_db -q)

# COPY (query) TO STDOUT -> berkas di host. Satu query per pemanggilan.
q() {
  local name="$1" sql="$2"
  sql="${sql//__D0__/$D0}"; sql="${sql//__D1__/$D1}"
  "${PSQL[@]}" -c "COPY ($sql) TO STDOUT WITH CSV HEADER" > "$OUT/csv/$name.csv"
  printf '  %-34s %s baris\n' "$name.csv" "$(($(wc -l < "$OUT/csv/$name.csv") - 1))"
}

# ── CTE bersama ──────────────────────────────────────────────────────────────
# feeding_logs tidak punya kolom session_id, jadi dosis diikatkan ke sesinya
# lewat jendela waktu [started_at, ended_at]. Sesi tidak pernah tumpang tindih
# (feedingSessionService hanya mengizinkan satu sesi aktif), jadi ikatan ini
# tidak ambigu. Sesi yatim (ended_at NULL) dibatasi 3 jam.
read -r -d '' SESS <<'SQL' || true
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
SQL

echo "== Pemeriksaan integritas + tabel analisis =="

# ── 00 QA: dibaca PALING DULU. Semua yang bertanda WAJIB harus terpenuhi ─────
q "00_pemeriksaan_integritas" "$SESS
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
q "t613_data_harian" "$SESS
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
q "t614a_ringkasan_per_mode" "$SESS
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

q "t614b_penghematan" "$SESS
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
# baseline_grams dibekukan saat sesi mulai = dosis_maks x durasi x kalibrasi.
# Dibandingkan dengan gram yang benar-benar keluar pada hari baseline.
q "t615_verifikasi_pembanding" "$SESS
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
q "t616_alasan_berhenti_adaptif" "$SESS
SELECT
  COALESCE(stop_reason, '(kosong)') AS alasan_penghentian,
  COUNT(*) AS jumlah_sesi,
  round(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 2) AS persentase
FROM sess WHERE mode = 'adaptive'
GROUP BY stop_reason ORDER BY jumlah_sesi DESC"

# ── Tabel 6.17 — penimbangan & mortalitas yang tercatat di sistem ───────────
# Hanya terisi bila dimasukkan lewat menu siklus budidaya. Kalau kosong,
# pakai lembar manual - itu normal, penimbangan memang dicatat di kertas.
q "t617_biomassa_mortalitas" "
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
q "06_sesi_rinci" "$SESS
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

echo "== Tabel mentah (cadangan bila ada kolom yang belum terpikir) =="
q "raw_feeding_sessions" "SELECT * FROM feeding_sessions WHERE ((started_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY started_at"
q "raw_feeding_logs"     "SELECT * FROM feeding_logs     WHERE feed_event IS NOT NULL AND ((recorded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY recorded_at"
q "raw_appetite_logs"    "SELECT * FROM appetite_logs    WHERE ((recorded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY recorded_at"
q "raw_leftover_logs"    "SELECT * FROM leftover_logs    WHERE ((recorded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY recorded_at"
q "raw_water_quality"    "SELECT * FROM water_quality_telemetry WHERE ((recorded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY recorded_at"
q "raw_node_status"      "SELECT * FROM node_status      WHERE ((recorded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY recorded_at"
q "raw_snapshot_records" "SELECT * FROM snapshot_records WHERE ((uploaded_at + interval '7 hours')::date) BETWEEN date '__D0__' AND date '__D1__' ORDER BY uploaded_at"
q "raw_system_settings"  "SELECT * FROM system_settings"
q "raw_feeding_schedule" "SELECT * FROM feeding_schedule_entries ORDER BY hour, minute"
q "raw_node_thresholds"  "SELECT * FROM node_thresholds"

# ── Salinan penuh database (asuransi) ───────────────────────────────────────
echo "== Salinan penuh database =="
$DC exec -T db pg_dump -U sinila_user -d sinila_db | gzip > "$OUT/db_lengkap.sql.gz"
echo "  db_lengkap.sql.gz                 $(du -h "$OUT/db_lengkap.sql.gz" | cut -f1)"

# ── Foto yang dirujuk log saja ──────────────────────────────────────────────
echo "== Foto snapshot yang dirujuk log =="
"${PSQL[@]}" -t -A -c "
  SELECT DISTINCT snapshot_filename FROM leftover_logs
   WHERE snapshot_filename IS NOT NULL
     AND ((recorded_at + interval '7 hours')::date) BETWEEN date '$D0' AND date '$D1'
  UNION
  SELECT DISTINCT filename FROM snapshot_records
   WHERE session_id IS NOT NULL
     AND ((uploaded_at + interval '7 hours')::date) BETWEEN date '$D0' AND date '$D1'
" | tr -d '\r' | sed '/^$/d' > "$OUT/snapshots/_daftar.txt"

n_ok=0; n_hilang=0
while IFS= read -r f; do
  if [[ -f "uploads/snapshots/$f" ]]; then cp "uploads/snapshots/$f" "$OUT/snapshots/"; n_ok=$((n_ok+1))
  else echo "$f" >> "$OUT/snapshots/_hilang.txt"; n_hilang=$((n_hilang+1)); fi
done < "$OUT/snapshots/_daftar.txt"
echo "  tersalin: $n_ok · hilang di disk: $n_hilang"

# ── Lembar manual: satu-satunya data yang tidak dipunyai sistem ─────────────
cat > "$OUT/csv/manual_catatan_harian.csv" <<'CSV'
hari_ke,tanggal,mode_B_atau_A,mortalitas_ekor,suhu_air_manual_c,cuaca,isi_ulang_hopper_jam,isi_ulang_hopper_gram,listrik_padam_jam,node_offline,pakan_manual_oleh_orang_lain,kesan_mata_respons_ikan,anomali_lain
1,,B,,,,,,,,TIDAK,,
2,,A,,,,,,,,TIDAK,,
3,,B,,,,,,,,TIDAK,,
4,,A,,,,,,,,TIDAK,,
5,,B,,,,,,,,TIDAK,,
6,,A,,,,,,,,TIDAK,,
7,,B,,,,,,,,TIDAK,,
CSV

cat > "$OUT/csv/manual_penimbangan.csv" <<'CSV'
titik,tanggal,jam,lama_puasa_jam,jumlah_ekor_ditimbang,total_massa_g,bobot_rata_g_per_ekor,populasi_ekor,biomassa_kg,resolusi_timbangan_g,operator,catatan
awal_hari_0,,,,,,,,,,,
akhir_hari_7,,,,,,,,,,,
CSV

cat > "$OUT/csv/manual_kalibrasi_dispenser.csv" <<'CSV'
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
CSV

cat > "$OUT/csv/manual_parameter_beku.csv" <<'CSV'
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
CSV

cat > "$OUT/csv/manual_wawancara.csv" <<'CSV'
pertanyaan,jawaban
Ukuran wadah / kepadatan tebar / umur ikan,
Merek pakan / kadar protein / ukuran pelet / harga per kg,
Jadwal & takaran pemberian pakan biasanya,
Bagaimana takaran itu ditentukan,
FCR historis yang biasa dicapai,
Bagaimana FCR itu dihitung,
Kendala terbesar manajemen pakan,
Pernah mengalami pemborosan pakan / bagaimana mengetahuinya,
CSV

cat > "$OUT/BACA_INI.txt" <<TXT
Ekspor pengujian lapangan SiNila
Jendela WIB   : $D0 s/d $D1
Waktu ekspor  : $(date '+%Y-%m-%d %H:%M:%S %Z')
Host          : $(hostname)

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
TXT

tar -czf "$OUT.tar.gz" "$OUT"
echo
echo "SELESAI -> $(pwd)/$OUT.tar.gz  ($(du -h "$OUT.tar.gz" | cut -f1))"
echo "Unduh berkas itu lewat panel SFTP MobaXterm, lalu ekstrak di laptop."

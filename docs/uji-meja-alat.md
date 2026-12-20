# Uji Meja Alat — RM2 Smart Water + Latensi Smart Feeder

> Jalur berkas pada dokumen ini relatif terhadap `firmware/pengujian/`. Panduan ditulis untuk repositori kerja: `sinila-be/` di sana sama dengan `backend/` di sini, sedangkan `docker-compose.uji-alat.yml`, `docker-compose.smart-water.yml`, dan `demo/run-smart-water-sim.sh` tidak disertakan dalam arsip publik ini.

Panduan ini untuk **alat asli di atas meja**. Bedanya dengan `demo/run-smart-water-sim.sh`:

| | `run-smart-water-sim.sh` | Uji meja (folder ini) |
|---|---|---|
| Sumber data | Seeder + simulator | Node 1/2/3 fisik |
| Jam | Lompat waktu (FAKETIME / jam OS 1 Agu) | Jam asli |
| Database | **Dihapus** lalu di-seed | Tidak disentuh (data uji ikut tersimpan) |
| Gunanya | Video alur & tampilan dashboard | **Angka** Tabel 1 & Tabel 2 RM2 |
| Latensi valve | Ditulis tetap 312 ms di simulator (bukan bukti) | Diukur `millis()` di node |

Isi folder:

| Berkas | Isi |
|---|---|
| `uji-alat.ts` | Kirim perintah ber-`uji_id`, tangkap balasan node, tulis CSV |
| `uji-inferensi.ts` | Waktu inferensi ONNX backend (clarity & sisa pakan) |
| `uji-f1-04-f2-04-busa.ts` | F1-04 + F2-04: busa tanpa ikan/pelet (snapshot leftover lalu burst appetite) |
| `hasil/` | CSV keluaran semua skrip (dibuat otomatis) |

Uji meja memakai firmware yang sama dengan pengujian lapangan (`firmware/node1-water/`,
`node2-dispenser/`, `node3-camera/`). Pada konfigurasi repositori saat ini, `MODE_UJI`
sudah aktif di `config.h` tiap *node*; jika definisinya dikomentari, aktifkan dan *flash* ulang.
Saklar ini menambahkan pewaktu tanpa mengubah logika kontrol:

| *Node* | Yang ditambahkan `MODE_UJI` |
|---|---|
| Node 1 | Pewaktu perintah→relay, sensor→cut-off, dan level saat cut-off; ADS1115 tidak dibaca (pH/MQ135 tidak diuji) |
| Node 2 | Pewaktu perintah pakan→servo |
| Node 3 | Pewaktu capture, upload, dan burst appetite TFLite; memori bebas terendah (NF3-01); perintah putus WiFi paksa (NF1-01) |

Pada ketiganya ada baris serial `[UJI] ...` dan publish ke `sinila/test/<node>/uji`, di luar
kontrak MQTT produksi. Bila *backend* dijalankan dengan `MODE_UJI=true` di `.env`, event dan salinan
Serial itu juga tercetak di `docker compose logs backend` dengan awalan `[UJI nodeN]`
(lihat [presentasi.md](presentasi.md)). Setelah uji, matikan lagi `MODE_UJI` lalu flash ulang (Segmen 6).

---

## Cara ukur (berlaku untuk semua segmen)

- Semua `t_*` di event adalah `millis()` **node**. Waktu kirim/terima diambil dari jam
  **laptop**. Keduanya tidak pernah dikurangkan satu sama lain, jadi jam tidak perlu disinkronkan.
- **Waktu proses node** = selisih `millis()` di node yang sama (tepat sampai 1 ms).
- **Latensi MQTT satu arah** ≈ `(RTT − waktu di node) / 2`, dengan asumsi waktu pergi
  sama dengan waktu pulang. Sebutkan asumsi ini di laporan.
- Setiap segmen menghasilkan CSV dengan ringkasan n, rata-rata, sd, min, dan maks.
  Angka di laporan diambil dari CSV ini, bukan dari contoh di panduan partner.

---

## Segmen 0 — Persiapan (±30 menit)

1. **Stack di laptop dengan budget VM cloud** (2 vCPU, 2 GB RAM). Sekali saja, pakai root:
   ```bash
   cd sinila-be && sudo firmware/pengujian/slice-cloud.sh
   docker compose -f docker-compose.yml -f docker-compose.uji-alat.yml up -d
   systemd-cgtop sinila-cloud.slice     # cek: semua container sinila-be ada di slice ini
   ```
   Kelima container berbagi **satu** slice, jadi limitnya bersama seperti satu VM, bukan per
   container. Simulator **mati**; jangan pakai `docker-compose.smart-water.yml`.
   Egress 30 Mbps dan disk 50 GB tidak ditiru: upload foto dari node adalah *ingress* ke server,
   dan tidak ada ukuran di uji ini yang dekat ke batas disk.
2. **Flash** `node1-water/node1-water/`, `node2-dispenser/node2-dispenser/`, dan
   `node3-camera/node3-camera/` dengan `#define MODE_UJI` aktif di tiap `config.h` (sudah aktif
   pada konfigurasi repositori ini). Board: Node 1/2 `esp32:esp32:esp32`, Node 3 `esp32:esp32:esp32cam`.
   Isi `MQTT_BROKER` pada `config.h` ketiga node dengan IP laptop (cek dengan `ip -4 addr`
   pada hari uji). Isi `BACKEND_HOST` hanya pada `config.h` Node 3 dengan IP yang sama.
   Laptop dan ketiga node harus di WiFi yang sama (`WIFI_*`). ACL broker lokal sudah mengizinkan
   node menulis `sinila/test/#`; tanpa itu event pewaktu dibuang diam-diam oleh broker.
3. **Serial Monitor** Node 1 dan Node 3 (115200), dengan *Show timestamp* aktif. Saat boot harus
   muncul baris `[UJI] Firmware PENGUJIAN ...`; bila tidak muncul, periksa `MODE_UJI` dan *flash* ulang.
   Kalau board sudah di PCB tanpa USB, Node 1 dan Node 3 menyalin semua output Serial ke MQTT
   (`sinila/test/node1/log`, `sinila/test/node3/log`; lihat `serial_mqtt.h`):
   `docker compose exec mosquitto mosquitto_sub -t 'sinila/test/+/log' -v`.
   Log sebelum WiFi tersambung hanya terkirim kalau board tidak restart dulu (buffer 4 KB).
   Library Node 3: `tflm_esp32` 2.0.0, sama dengan firmware produksi.
   Pada `MODE_UJI`, Node 1 tidak membaca ADS1115 (`ads_manager.cpp`): pH/MQ135 tidak dibaca, yang
   diuji hanya ultrasonik dan relay valve.
4. **Node 2 butuh internet (NTP)**: feed manual diabaikan sebelum jam tersinkron.
5. **Geometri sensor ultrasonik untuk meja.** Level dihitung `tinggi_sensor − jarak`, dan jarak
   sah 25–90 cm (gerbang `ULTRASONIC_MIN_CM`–`ULTRASONIC_MAX_CM`). Dengan `tinggi_sensor` 120 bawaan, level 10 cm berarti jarak 110 cm
   dan terbaca INVALID. Karena itu:
   - Dashboard → Kalibrasi: **`tinggi_sensor = 95`**.
   - Dashboard → Threshold: **batas atas 40, batas bawah 10**.

   Keduanya tersimpan di DB dan otomatis dikirim ulang backend setiap Node 1 online.

   | Level | Jarak penghalang dari probe |
   |---|---|
   | 40 cm (penuh) | **55 cm** |
   | 10 cm (kosong) | **85 cm** |

6. **Penghalang**: papan datar tegak lurus probe di atas penggaris/rel, mulai di 55 cm.
   Ukur dulu zona buta probe kalian; kalau di atas 25 cm, naikkan `tinggi_sensor` sesuai hasil ukur.
7. Valve boleh tanpa air. Yang dinilai adalah relay/koil (bunyi KLIK + LED).

---

## Segmen 1 — Rantai citra: capture → upload → inferensi (±20 menit)

**1a. Capture + upload Node 3 (10 kali)**
```bash
npx tsx firmware/pengujian/uji-alat.ts snapshot 10
```
Serial Node 3: `[UJI] Jepret foto selesai dalam: … ms` dan `[UJI] Upload foto ke backend selesai dalam: … ms`.
Screenshot untuk Gambar Bukti 1.
`capture_ms` tidak termasuk jeda stabilisasi IR LED 200 ms. Kolom `ir` di CSV menunjukkan
IR menyala atau tidak, jadi catat kondisinya.

**1b. Inferensi clarity backend (fixture demonstrasi)**
```bash
docker compose exec backend npx tsx firmware/pengujian/uji-inferensi.ts clarity
```
Laporkan `session.run` (ONNX murni) dan `analyzeBuffer` (decode + preprocess + ONNX) secara
terpisah, plus cold start. Dijalankan di dalam container backend supaya kena limit 2 vCPU/2 GB
yang sama. Baris `CPU: ... x4` tetap menyebut CPU host; limit slice tidak mengubah angka itu.
Uji coba di container tanpa limit (i5-5300U): ONNX ±3 ms, total ±30 ms, cold start ±350 ms.
Angka ini **bukan** hasil uji, hanya gambaran besarnya.

**1c. Bukti dashboard (sekali, untuk screenshot)**: klik *Inferensi Sekarang* di
`/water-quality`. Node 3 menjalankan burst 5 foto, dan serial menampilkan waktu per foto.
Hasil kelas bergantung pada apa yang dilihat kamera di meja. Alur KERUH → pop-up rekomendasi
sudah direkam lewat simulasi (Segmen A `run-smart-water-sim.sh`), jadi tidak perlu dipaksakan di sini.

---

## Segmen 2 — Perintah → relay valve (±15 menit)

Penghalang di **antara** batas (mis. 70 cm = level 25). Kalau level sudah di batas bawah,
interlock langsung menutup kuras lagi.
```bash
npx tsx firmware/pengujian/uji-alat.ts valve 10
```
Satu percobaan = buka kuras lalu tutup kuras. CSV memuat `mqtt_satu_arah_ms`,
`proses_node_ms`, dan `total_perintah_ke_relay_ms`.
- **Buka** valve memuat jeda `delay(500)` mutual-exclusion di `valve_*_set()`. Itu disengaja
  (relay stabil sebelum katup lain dibuka), jadi `proses_node_ms` buka ≈ 500 ms. Laporkan apa adanya.
- **Tutup** tidak punya jeda, jadi hampir seluruhnya waktu MQTT.

Bukti dashboard: jalankan `uji-alat.ts listen` di terminal lain, klik tombol valve di dashboard
beberapa kali, lalu screenshot serial `[UJI] RELAY ...` untuk Gambar Bukti 4.
Klik dari dashboard melewati HTTP → backend → MQTT, jadi lebih lambat dari `uji-alat.ts valve`
yang langsung ke broker.

---

## Segmen 3 — Siklus otomatis: presisi batas & cut-off (3 kali, ±15 menit/percobaan)

Ini isi **Tabel 2** dan baris T_cutoff di Tabel 1.

```bash
npx tsx firmware/pengujian/uji-alat.ts autodrain
```
Skrip men-set mode AUTO lalu mengirim `auto_drain:true` (payload sama dengan tombol
*Mulai Pengurasan Otomatis*). Lalu:

1. Penghalang di **55 cm** (level 40). Tunggu `[UJI] RELAY KURAS_BUKA`.
2. **Kuras = penghalang DIJAUHKAN** 55 → 85 cm. Air surut berarti jarak ke probe membesar.
   Panduan partner menulis "didekatkan", dan itu terbalik.
3. Laju tetap **±1 cm per 5 detik**. Sensor dibaca tiap 5 dtk (`SENSOR_INTERVAL`) dan ada
   filter median + EMA, jadi gerakan cepat menambah galat. Catat laju yang dipakai.
4. Saat level ≤ 10: serial `[UJI] CUTOFF KURAS_TUTUP level=… target=10.0 galat=… T_cutoff=… ms`.
   **Berhenti menggeser** dan catat posisi penggaris (jarak sebenarnya).
5. Satu tick berikutnya (≈5 dtk, inilah "interlock") muncul `ISI_BUKA`.
6. **Isi = penghalang DIDEKATKAN** 85 → 55 cm dengan laju sama, sampai `CUTOFF ISI_TUTUP`
   (target 40). Skrip selesai dan CSV tertulis.

Kolom Tabel 2 per percobaan:

| Kolom | Sumber |
|---|---|
| H aktual (sistem) | `level_cm` baris CUTOFF (level terfilter yang dipakai firmware memutuskan) |
| H aktual (penggaris) | `tinggi_sensor − jarak penggaris` saat CUTOFF (catat manual) |
| Galat | `galat_cm` = \|H − target\| |
| T_cutoff | `t_proses_node_ms`: bacaan sensor selesai → relay ditulis |

Yang perlu ditulis di laporan:
- **T_cutoff** yang diukur adalah waktu keputusan + antrean + tulis relay setelah level
  diketahui, biasanya beberapa ms. Waktu deteksi bisa tertunda sampai 1 interval sensor (5 dtk).
  Itu batas atas yang jujur, bukan "40 ms".
- **Level di tabel Log Aktuator dashboard** berasal dari telemetri tiap 28,8 dtk, bukan dari saat
  relay berubah. Gambar Bukti 5 hanya menunjukkan fase dan transisi BUKA→TUTUP. Angka presisi
  diambil dari serial/CSV ini.

---

## Segmen 4 — Transport MQTT murni (±10 menit, pelengkap)
```bash
npx tsx scripts/uji-mqtt.ts latency 50   # RTT laptop<->broker, PDR
npx tsx scripts/uji-mqtt.ts lwt node1    # lalu cabut daya Node 1
```
Pembanding untuk `mqtt_satu_arah_ms` di Segmen 2. Ini juga bukti LWT di node fisik
(di simulator `lwt` tidak pernah selesai).

---

## Segmen 5 — Smart feeder: latensi & inferensi (±25 menit)

Dispenser tidak perlu pakan. Servo cukup terpasang di Node 2 dan bergerak di udara.
Yang **tidak** diuji di sini: gram per dosis dan keputusan henti dini (butuh pakan dan ikan,
datanya dari uji lapangan 7 hari).

**5a. Perintah pakan → servo (10 kali)**
```bash
npx tsx firmware/pengujian/uji-alat.ts feed 10
```
- `antre_tick_ms`: TaskFeeder mengecek flag tiap 1 dtk, jadi nilainya 0–1000 ms. Ini sifat desain.
- `node_ke_servo_ms`: pesan tiba → servo diperintah buka.
- `tahan_ms`: lama sudut buka. Nilainya mengikuti durasi dosis terakhir yang dikirim backend;
  kalau belum pernah dikirim, 1000 ms.

**5b. Burst appetite TFLite Micro di Node 3 (3 kali × 20 frame)**
```bash
npx tsx firmware/pengujian/uji-alat.ts appetite 3 20
```
Serial: `[CV] P(ikan)=… preprocess=… invoke=…` per frame dan `[UJI] APPETITE …` per burst.
CSV memuat `reinit_kamera_ms` (JPEG→GRAYSCALE), rata-rata capture/preprocess/invoke per frame,
`perintah_ke_frame1_ms`, dan `total_burst_ms`. Sesi produksi memakai 180 frame, jadi total
sesi ≈ 180 × (capture + preprocess + invoke). Hitung dari rata-rata per frame, tidak perlu
menunggu 3 menit × 3. Skor appetite di meja tidak bermakna karena tidak ada ikan.

**5c. Inferensi sisa pakan backend**
```bash
docker compose exec backend npx tsx firmware/pengujian/uji-inferensi.ts leftover
```
Skrip memakai fixture demonstrasi bawaan. Grid 48 sel @128 px per foto XGA. Uji coba di laptop dev: ONNX ±64 ms, total ±185 ms.

---

## Segmen 6 — Pemulihan
1. Kembalikan `// #define MODE_UJI` di ketiga `config.h`, lalu flash ulang ketiga *node*.
2. Dashboard: kembalikan `tinggi_sensor = 120` dan threshold sesuai kolam.
3. `docker compose up -d` (tanpa override) untuk kembali ke mode biasa.
4. Data uji (snapshot `uji-*`, log aktuator) ikut tersimpan di DB. Biarkan, atau jalankan
   `run-seed.sh` bila ingin bersih kembali.

---

## Pemetaan ke laporan (koreksi atas panduan partner)

**Tabel 1** dipecah menjadi rantai yang benar-benar berurutan. Tahap-tahap ini dipisahkan
jeda operator atau berjam-jam pengurasan, jadi tidak dijumlah menjadi satu total:

| Rantai | Tahap | Kolom CSV |
|---|---|---|
| R1 citra | capture → upload → inferensi | `seg1-snapshot`: `capture_ms`, `upload_ms`; `inferensi-clarity`: `onnx_run_ms` / `total_ms` |
| R2 perintah | perintah → relay buka/tutup | `seg2-valve`: `mqtt_satu_arah_ms`, `proses_node_ms`, `total_perintah_ke_relay_ms` |
| R3 cut-off | level diketahui → relay tutup | `seg3-autodrain`: `t_proses_node_ms` baris CUTOFF (+ catatan ≤5 dtk deteksi) |
| Feeder | perintah → servo; burst CV; leftover | `seg5-feed`, `seg5-appetite`, `inferensi-leftover` |

**Ketidaksesuaian panduan partner dengan alat:**

| Panduan partner | Kenyataan firmware |
|---|---|
| HC-SR04, penghalang didekatkan saat kuras | Sensor HC-SR04 benar; level = tinggi_sensor − jarak, jadi kuras = **dijauhkan** |
| Topik `sinila/node1/actuator/drain`, `{"action":"OPEN"}` | `sinila/node1/valve/command`, `{open_isi, open_kuras, auto_drain}` |
| Log `Relay Drain ON`, `AUTO CUT-OFF` | `[VALVE-KURAS] OPEN`, `[DRAIN] DRAINING -> FILLING`, plus `[UJI] CUTOFF ...` dari firmware ini |
| T_cutoff 40 ms | Deteksi ≤ 1 interval sensor (5 dtk) + keputusan→relay beberapa ms |
| Total 1,44 dtk | Tiga rantai terpisah (lihat tabel di atas) |
| Level 9,9/40,1 dari tabel Log Aktuator | Log aktuator mengikuti telemetri 28,8 dtk; presisi diambil dari serial/CSV |
| `[AI INFERENCE]` di `waterClarityService` | Diukur `uji-inferensi.ts` tanpa mengubah kode backend produksi |

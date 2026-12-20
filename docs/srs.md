# Spesifikasi Sistem SiNila (As-built)

> Dokumen ini merangkum perilaku yang benar-benar terdapat pada kode workspace saat ini. Ini bukan daftar fitur yang dijanjikan atau rancangan masa depan. Jika sebuah fitur belum aktif, statusnya dinyatakan secara eksplisit. Rujukan detail pin dan prosedur unggah firmware ada di [firmware.md](firmware.md), rute HTTP ada di [api.md](api.md), dan halaman web ada di [frontend.md](frontend.md).

## 1. Tujuan dan ruang lingkup

SiNila terdiri atas firmware tiga node ESP32, backend Node.js/Express, basis data PostgreSQL melalui Prisma, broker MQTT, dan dashboard Next.js. Firmware mengirim telemetri serta menerima perintah; backend menangani API, penyimpanan, sebagian inferensi visi, dan orkestrasi; dashboard berkomunikasi melalui API dan MQTT-over-WebSocket.

Pembagian fungsi aktual:

| Bagian | Tanggung jawab yang aktif di kode |
|---|---|
| Node 1 — kualitas air | Pembacaan sensor, telemetri, pengendalian level air/valve, sequence kuras→isi, dan sampling pH sidestream melalui pompa. |
| Node 2 — feeder | Jadwal berbasis waktu/NTP, dispense terjadwal atau manual, override skip, pembacaan level silo, dan kendali servo pan/tilt. |
| Node 3 — kamera | Inferensi klasifikasi ikan pada firmware, pengambilan/upload snapshot, dan kontrol LED IR. |
| Backend | REST API, autentikasi JWT per rute, penyimpanan log dan snapshot, pengelolaan siklus/FCR, inferensi ONNX setelah snapshot bila fitur terkait diaktifkan, serta publikasi MQTT. |
| Dashboard | Halaman ringkasan, feeder, vision, kualitas air, analitik, pengaturan, kesehatan sistem, dan login. |

## 2. Arsitektur komunikasi

- Node dan backend menggunakan MQTT dengan prefix produksi `sinila/`. Daftar topic serta arah komunikasi yang benar-benar dipakai ada di §6.
- Node 3 mengunggah JPEG ke `POST /api/snapshot/upload` melalui HTTP.
- Backend menyediakan REST API di prefix `/api`; endpoint health juga tersedia di `/health`.
- Browser dapat terhubung langsung ke listener MQTT WebSocket untuk data/event langsung. Endpoint API historis tetap tersedia untuk membaca data tersimpan.
- Backend memiliki endpoint untuk mengunduh berkas firmware, tetapi firmware node saat ini tidak melakukan pembaruan OTA; pengunggahan firmware dilakukan manual.

## 3. Perilaku firmware

### 3.1 Node 1 — kualitas air

Firmware membaca input pH, turbidity, dan MQ135 melalui ADS1115; suhu air dan suhu box memakai DS18B20; level air dibaca dengan HC-SR04. Output mencakup dua valve kolam serta dua pompa sampling sidestream pH. Detail kanal dan pin terdapat di [firmware.md](firmware.md).

Yang aktif:

- Sensor diperbarui oleh task sensor, telemetri MQTT diterbitkan setiap 28.800 ms, dan status koneksi dikirim memakai LWT.
- Mode `AUTO` memakai ambang level air untuk interlock valve. Sequence kuras lalu isi dapat dimulai atau dibatalkan melalui perintah MQTT; sequence hanya dimulai ketika mode `AUTO` aktif.
- Pembacaan ultrasonik disertai flag validitas. Firmware menerapkan filter/penolakan nilai yang tidak sah, pengaman valve, dan timeout fase sequence.
- Task sampling mengelola state pompa dan pengukuran pH. Siklus sampling otomatis dinonaktifkan pada konfigurasi bawaan (`SAMPLING_AUTO_ENABLED=0`); kendali pompa manual tetap tersedia.
- Status kolam pada payload saat ini diinisialisasi sebagai `NORMAL`; firmware tidak menjalankan klasifikasi Random Forest untuk status kolam.
- Firmware tidak menginisialisasi atau menampilkan data pada OLED.

### 3.2 Node 2 — feeder

Node 2 menjalankan state machine feeder, memakai NTP (`pool.ntp.org` dan `time.nist.gov`) untuk mencocokkan jadwal, membaca jarak silo, dan menggerakkan servo dispenser. Firmware menerima perintah manual, override jadwal, pengaturan jadwal, durasi, sudut dispenser, serta sudut pan/tilt kamera.

Batas implementasi yang perlu diperhatikan:

- Node 2 **tidak berlangganan** telemetri Node 1. Gating pakan berbasis pH/suhu/DO tidak dijalankan.
- Field telemetri `do_estimated`, `do_status`, dan `gating_passed` saat ini dikirim sebagai nilai tetap (`0.0`, `DO_AMAN`, `true`); nilai-nilai tersebut bukan hasil estimator/gating aktif.
- Penyesuaian durasi berbasis biomassa/FCR atau loop self-tuning persentase bukan perilaku yang dijalankan firmware Node 2.

### 3.3 Node 3 — klasifikasi ikan dan kamera

Node 3 menggunakan model TFLite Micro yang disertakan pada firmware untuk mengklasifikasikan keberadaan ikan pada burst frame dan mengirim probabilitas serta ringkasan appetite melalui MQTT. Backend dapat menghitung kembali skor agregat dari probabilitas yang diterima.

Node 3 juga mengambil snapshot JPEG dan mengunggahnya ke backend. Node 3 **tidak** menjalankan model leftover. Inferensi sisa pakan dengan model ONNX berlangsung di backend setelah upload snapshot, hanya bila flag konfigurasi backend dan pengaturan sistem terkait aktif. Inferensi kejernihan air juga merupakan layanan backend, bukan inferensi yang dikerjakan Node 1.

Burst appetite dan snapshot merupakan alur terpisah. Snapshot dapat menghasilkan record inference clarity/leftover setelah diproses backend; hasil tidak tersedia jika fitur dimatikan atau proses melewati night guard.

## 4. Backend, API, dan data

- Backend menyediakan route autentikasi, telemetry, kontrol node, snapshot, siklus budidaya, kalibrasi, jadwal, dan pengaturan. Autentikasi diberlakukan per route: terdapat rute publik dan rute yang membutuhkan JWT. Tidak semua route/API/WebSocket diproteksi secara global.
- `POST /api/auth/login` mengembalikan satu JWT sesuai masa berlaku konfigurasi (`JWT_EXPIRES_IN`, bawaan `24h`). Tidak ada endpoint refresh-token pada route backend saat ini. Pendaftaran tersedia melalui `POST /api/auth/register`; kode tidak menyediakan kumpulan route admin untuk membuat/menonaktifkan/menghapus pengguna.
- Kata sandi di-hash dengan bcrypt. Middleware menerima JWT dari header `Authorization: Bearer ...` atau query `token`.
- Log telemetry, appetite, leftover, snapshot, sesi pakan, status node, siklus, sampel, mortalitas, dan pengaturan disimpan sesuai model Prisma.
- `GET /api/cycles/:id/fcr` dan `/api/cycles/comparison` menghitung metrik berdasarkan data siklus, sampel biomassa, mortalitas, log pakan, serta kalibrasi. Status hasil dapat berupa `ok`, `no_calibration`, `insufficient_samples`, atau `no_growth`; data yang kurang tidak dipaksa menjadi FCR numerik.
- Orkestrasi sesi pakan dan respons atas hasil CV tersedia di backend. Namun, rancangan self-tuning yang menyetel durasi berdasarkan tiga sesi berturut-turut dan membatasi drift ±25% tidak ditemukan sebagai loop implementasi aktif.
- Endpoint OTA hanya menyajikan unduhan file. Firmware tidak memeriksa versi, mengunduh, atau memasang firmware baru secara mandiri.

## 5. Dashboard

Rute halaman aktual di `frontend/app/`:

| Rute | Kegunaan yang tersedia |
|---|---|
| `/login` | Form login. |
| `/` | Ringkasan sistem, status node, kualitas air/pakan, dan ringkasan FCR. |
| `/feeder` | Informasi dan kontrol feeder, jadwal, sesi pakan, dan pan/tilt. |
| `/vision` | Hasil inferensi, snapshot/galeri, pengumpulan snapshot, dan kontrol kamera yang tersedia. |
| `/water-quality` | Riwayat dan informasi kualitas air, kontrol yang didukung backend, serta burst kejernihan. |
| `/analytics` | Analitik siklus, FCR dan data terkait. |
| `/settings` | Pengaturan sistem, siklus/profil, kalibrasi dan konfigurasi inferensi yang tersedia. |
| `/system` | Informasi kesehatan sistem dan konektivitas layanan. |

Data langsung memakai koneksi MQTT WebSocket dengan mekanisme fallback yang ada pada frontend; riwayat tetap dibaca dari API/backend. Implementasi aktual tidak memiliki wizard setup multi-langkah, halaman manajemen pengguna admin, autentikasi refresh-token, maupun push notification mobile seperti yang pernah diusulkan pada rancangan terdahulu.

## 6. Kontrak MQTT produksi

Topic berikut berasal dari `backend/src/services/mqttService.ts` dan konfigurasi firmware. Prefix `sinila/` adalah bagian dari nama topic.

| Topic | Publisher | Subscriber | Payload/kegunaan |
|---|---|---|---|
| `sinila/node1/telemetry` | Node 1 | Backend | JSON pembacaan sensor, status valve, status kolam, validitas level air, dan status sampling. Dipublikasikan setiap 28.800 ms. |
| `sinila/node1/status` | Node 1 (LWT/status) | Backend; wildcard status dashboard | Teks `online` / `offline`. |
| `sinila/node1/valve/command` | Backend | Node 1 | Kendali valve; dapat memuat `auto_drain` untuk memulai/membatalkan sequence. |
| `sinila/node1/mode/command` | Backend | Node 1 | Mode `AUTO` / `MANUAL`. |
| `sinila/node1/threshold/command` | Backend | Node 1 | Ambang air, NH3, turbidity, dan timeout sequence. |
| `sinila/node1/calibration/command` | Backend | Node 1 | Nilai kalibrasi pH/MQ135/tinggi sensor. |
| `sinila/node1/sampling/command` | Backend | Node 1 | Parameter siklus sampling pH. |
| `sinila/node1/pump/command` | Backend | Node 1 | Kendali pompa manual atau perintah `resume`. |
| `sinila/node2/telemetry` | Node 2 | Backend | JSON level/dispense pakan, override, durasi, jadwal, NTP, serta field DO/gating tetap. |
| `sinila/node2/status` | Node 2 (LWT/status) | Backend; wildcard status dashboard | Teks `online` / `offline`. |
| `sinila/node2/feed/command` | Backend | Node 2 | Manual feed atau override jadwal. |
| `sinila/node2/schedule/command` | Backend | Node 2 | Aktif/nonaktif jadwal. |
| `sinila/node2/schedule/times` | Backend | Node 2 | Array jam dan menit jadwal, hingga 8 entri. |
| `sinila/node2/pantilt/command` | Backend | Node 2 | Sudut pan dan tilt. |
| `sinila/node2/duration/command` | Backend | Node 2 | Durasi dispense dan ID sesi opsional. |
| `sinila/node2/angle/command` | Backend | Node 2 | Sudut servo dispenser. |
| `sinila/node3/cv/command` | Backend | Node 3 | Pemicu burst appetite. |
| `sinila/node3/cv/appetite` | Node 3 | Backend | Hasil appetite serta probabilitas frame; backend menyimpan hasil agregat. |
| `sinila/node3/cv/control` | Backend | Node 3 | Kendali LED IR. |
| `sinila/node3/cv/leftover` | Backend | Klien MQTT/dashboard | Hasil inferensi leftover backend, bukan hasil publish firmware. |
| `sinila/node3/snapshot/command` | Backend | Node 3 | Perintah snapshot. |
| `sinila/node3/snapshot/done` | Node 3 | Backend | Konfirmasi upload snapshot. |
| `sinila/node3/snapshot/ready` | Backend | Klien MQTT/dashboard | Metadata snapshot yang selesai disimpan. |
| `sinila/node3/dataset/command` | Klien yang mengirim MQTT | Node 3 | Perintah batch collection langsung ke firmware. Endpoint REST `POST /api/control/vision/dataset` saat ini mengorkestrasi beberapa snapshot command dari backend. |
| `sinila/node3/dataset/done` | Node 3 | Klien MQTT | Notifikasi selesai batch firmware. |
| `sinila/node3/status` | Node 3 (LWT/status) | Backend; wildcard status dashboard | Teks `online` / `offline`. |
| `sinila/backend/status` | Backend (LWT/status) | Klien MQTT | Teks `online` / `offline`. |

Dalam mode uji, firmware menerbitkan event pengukuran tambahan pada `sinila/test/<node>/uji` dan log serial pada `sinila/test/<node>/log`; topic ini bukan bagian dari kontrak produksi.

## 7. Fungsi yang belum aktif atau bukan implementasi saat ini

| Fitur | Status di kode saat ini |
|---|---|
| Random Forest untuk status kualitas air Node 1 | Tidak dijalankan; `status_kolam` diinisialisasi `NORMAL`. |
| OLED Node 1 | Tidak diinisialisasi oleh firmware saat ini. |
| Estimasi DO dan gating pakan Node 2 | Tidak aktif; Node 2 tidak subscribe telemetri Node 1 dan field terkait bernilai tetap. |
| OTA otomatis di node | Tidak ada; yang tersedia hanya endpoint unduh file firmware. |
| Refresh JWT, pengelolaan pengguna admin, setup wizard | Tidak ada route/alur tersebut pada implementasi saat ini. |
| Push notification mobile dan self-tuning durasi berbasis tren beberapa sesi | Tidak ditemukan sebagai fitur aktif. |

## 8. Parameter konfigurasi pengujian

Nilai yang ditanam pada firmware, nilai backend, dan nilai override seeder dapat berbeda. Default firmware Node 1 mencakup ambang level `59/50 cm` dan timeout isi/kuras `1 jam/30 menit`; seeder presentasi mengirim atau menyimpan override `40/10 cm` dan `3/4 jam`. Nilai tersebut adalah konfigurasi mode uji/demo, bukan perubahan pada source firmware. Rincian override dan mode seeder ada di [presentasi.md](presentasi.md) dan [firmware.md](firmware.md).

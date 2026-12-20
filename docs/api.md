# SiNila IoT API Reference

REST API untuk sistem pemantauan & otomatisasi kolam bioflok SiNila.  
Interactive docs: `http://localhost/docs/` (Swagger UI, via Docker).

---

## Base URL

| Environment | Base URL |
|---|---|
| Docker (via Nginx) | `http://localhost/api` |
| Local dev (direct Express) | `http://localhost:3000/api` |

---

## Authentication

Autentikasi diterapkan per route, bukan secara global. Semua route `/api/telemetry/*`, `/api/control/*`, `/api/feeding-session/*`, dan `/api/calibration/*` memerlukan JWT. Endpoint baca `GET /api/water-clarity/*`, `GET /api/settings/inference`, `GET /api/clarity-schedule/`, `GET /api/feeding-settings/`, `GET /api/appetite/bursts`, seluruh route `GET /api/cycles/*`, serta `GET /api/snapshot/:filename/inference` bersifat publik. Endpoint health, auth, OTA, dan upload snapshot juga tidak memerlukan JWT; operasi tulis pada pengaturan, jadwal, siklus, label appetite, dan acknowledgment rekomendasi memerlukan JWT.

```http
Authorization: Bearer <token>
```

**Mendapatkan token:**
1. `POST /api/auth/login` → ambil field `data.token`.
2. Sertakan token di header `Authorization` untuk rute yang diproteksi. Middleware juga dapat membaca query `?token=...`, tetapi header lebih disarankan.

> `/api/snapshot/upload` tidak memerlukan JWT. Konfigurasi Nginx di repo meneruskan `/api/*` tanpa pembatasan IP; batasi akses melalui firewall atau reverse proxy sebelum mengekspos layanan ke jaringan publik.

---

## Response Format

**Success:**
```json
{
  "success": true,
  "data": { ... }
}
```

**Paginated:**
```json
{
  "success": true,
  "data": [ ... ],
  "meta": { "page": 1, "limit": 20, "total": 150 }
}
```

**Error:**
```json
{
  "success": false,
  "error": {
    "message": "Deskripsi error",
    "context": "ControllerName.methodName"
  }
}
```

---

## Endpoints

### Inventaris seluruh route

Daftar berikut diambil dari route yang dipasang oleh `backend/src/app.ts` dan modul route terkait. Rute yang dijelaskan rinci pada bagian berikut tetap menjadi rujukan untuk format payload.

| Method | Path | Auth | Fungsi |
|---|---|---|---|
| GET | `/health`, `/api/health` | No | Health check |
| POST | `/api/auth/register`, `/api/auth/login` | No | Daftar akun dan login |
| GET | `/api/telemetry/water-quality` | JWT | Riwayat kualitas air |
| GET | `/api/telemetry/water-quality/:nodeId` | JWT | Data kualitas air terbaru per node |
| GET | `/api/telemetry/water-quality/export` | JWT | Ekspor CSV; `startDate` dan `endDate` wajib |
| GET | `/api/telemetry/feeding` | JWT | Log dispense pakan (bukan heartbeat) |
| GET | `/api/telemetry/feeding/:nodeId` | JWT | Telemetri pakan terbaru per node |
| GET | `/api/telemetry/appetite`, `/api/telemetry/appetite/:nodeId` | JWT | Riwayat/hasil appetite terbaru |
| GET | `/api/telemetry/leftover`, `/api/telemetry/leftover/:nodeId` | JWT | Riwayat/hasil leftover terbaru |
| GET | `/api/telemetry/inference` | JWT | Riwayat gabungan appetite, clarity, dan leftover |
| GET | `/api/telemetry/actuator-log` | JWT | Riwayat transisi aktuator dari perubahan telemetri |
| GET | `/api/telemetry/node-status` | JWT | Riwayat status node |
| GET | `/api/snapshot/` | JWT | Daftar snapshot dengan filter/paginasi |
| GET | `/api/snapshot/download-zip` | JWT | Unduh ZIP snapshot |
| GET | `/api/snapshot/:filename/inference` | No | Hasil clarity/leftover untuk snapshot |
| POST | `/api/snapshot/upload` | No | Unggah JPEG dari Node 3 |
| POST | `/api/control/valve`, `/api/control/mode`, `/api/control/threshold` | JWT | Kontrol valve/mode dan simpan-kirim threshold Node 1 |
| GET | `/api/control/threshold/:nodeId` | JWT | Baca threshold node |
| POST | `/api/control/node1/auto-drain`, `/api/control/node1/sampling`, `/api/control/node1/pump` | JWT | Sequence kuras–isi dan konfigurasi sampling/pompa Node 1 |
| POST | `/api/control/feeding/override`, `/api/control/feeding/manual`, `/api/control/feeding/duration`, `/api/control/feeding/angle`, `/api/control/feeding/schedule` | JWT | Kontrol feeder Node 2 |
| GET, PUT | `/api/control/schedule` | JWT | Baca/ganti jadwal pakan |
| GET, PUT | `/api/control/settings` | JWT | Baca/perbarui pengaturan umum |
| POST | `/api/control/feeding-session/start`, `/api/control/feeding-session/stop` | JWT | Mulai/hentikan sesi pakan |
| GET | `/api/feeding-session/` | JWT | Riwayat sesi pakan |
| POST | `/api/control/camera/pantilt` | JWT | Atur pan/tilt |
| POST | `/api/control/vision/snapshot`, `/api/control/vision/ir-led`, `/api/control/vision/dataset` | JWT | Kendali snapshot/LED dan mulai pengumpulan snapshot bertahap |
| POST | `/api/control/cv/test-burst`, `/api/control/appetite/burst-now` | JWT | Minta burst appetite uji/manual |
| POST | `/api/control/clarity/inference-now` | JWT | Minta burst kejernihan manual |
| GET, POST | `/api/calibration/:nodeId` | JWT | Baca/perbarui kalibrasi node |
| GET | `/api/water-clarity/latest`, `/api/water-clarity/history`, `/api/water-clarity/drain-recommendation` | No | Baca hasil kejernihan/rekomendasi |
| POST | `/api/water-clarity/drain-recommendation/ack` | JWT | Konfirmasi rekomendasi pengurasan |
| GET, PUT | `/api/settings/inference` | GET: No; PUT: JWT | Baca/perbarui pengaturan inferensi |
| GET, PUT | `/api/clarity-schedule/` | GET: No; PUT: JWT | Baca/perbarui jadwal burst kejernihan |
| GET, PUT | `/api/feeding-settings/` | GET: No; PUT: JWT | Baca/perbarui parameter appetite, leftover, adaptive feeding, dan kalibrasi dispenser |
| GET | `/api/appetite/bursts` | No | Daftar burst appetite untuk kalibrasi |
| PUT | `/api/appetite/bursts/:id/label` | JWT | Simpan label burst |
| POST | `/api/appetite/sweep` | JWT | Jalankan sweep parameter appetite |
| GET, POST | `/api/cycles/` | GET: No; POST: JWT | Daftar/buat siklus |
| GET | `/api/cycles/active`, `/api/cycles/comparison` | No | Siklus aktif/perbandingan siklus |
| PATCH | `/api/cycles/:id/close` | JWT | Tutup siklus |
| GET, POST | `/api/cycles/:id/samples` | GET: No; POST: JWT | Baca/tambah sampel biomassa |
| DELETE | `/api/cycles/:id/samples/:sampleId` | JWT | Hapus sampel biomassa |
| GET, POST | `/api/cycles/:id/mortality` | GET: No; POST: JWT | Baca/tambah catatan mortalitas |
| GET | `/api/cycles/:id/fcr` | No | Baca hasil hitung FCR siklus |
| GET | `/api/ota/firmware/:filename` | No | Unduh file firmware; endpoint ini tidak membuat node menjalankan OTA |

### Health

#### `GET /health` · `GET /api/health`

Cek status server. Tidak perlu autentikasi.

**Response 200:**
```json
{ "status": "OK", "message": "SiNila API is running" }
```

---

### Auth

#### `POST /api/auth/register`

Daftarkan user baru.

**Request Body:**
```json
{
  "email": "operator@sinila.io",
  "password": "secret123"
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `email` | string (email) | Ya | Email unik |
| `password` | string | Ya | Min 8 karakter |

**Response 201:**
```json
{
  "success": true,
  "data": {
    "id": "uuid",
    "email": "operator@sinila.io",
    "role": "operator"
  }
}
```

**Response 409:** Email sudah terdaftar.

---

#### `POST /api/auth/login`

Login dan dapatkan JWT token.

**Request Body:**
```json
{
  "email": "operator@sinila.io",
  "password": "secret123"
}
```

**Response 200:**
```json
{
  "success": true,
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "user": {
      "id": "uuid",
      "email": "operator@sinila.io",
      "role": "operator"
    }
  }
}
```

**Response 401:** Kredensial tidak valid.

---

### Telemetry

> Semua endpoint telemetry membutuhkan `Authorization: Bearer <token>`.

#### Query Parameters (berlaku untuk semua endpoint list)

| Parameter | Type | Default | Keterangan |
|---|---|---|---|
| `nodeId` | string | — | Filter per node, contoh: `node1` |
| `page` | integer | 1 | Halaman |
| `limit` | integer | 20 | Max 100 per halaman |
| `startDate` | ISO 8601 | — | Contoh: `2026-05-01T00:00:00Z` |
| `endDate` | ISO 8601 | — | Contoh: `2026-05-19T23:59:59Z` |

> `startDate`/`endDate` hanya didukung pada endpoint yang secara eksplisit mencantumkannya.

---

#### `GET /api/telemetry/water-quality`

Riwayat kualitas air Node 1, paginated. Mendukung query: `nodeId`, `page`, `limit`, `startDate`, `endDate`.

**Response 200:**
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "nodeId": "node1",
      "mq135Adc": 2048,
      "mq135Voltage": 0.256,
      "mq135Rs": 10.2,
      "mq135Ratio": 0.12,
      "ammoniaPpm": 0.45,
      "ammoniaStatus": "BERSIH",
      "phVoltage": 3.1,
      "phValue": 7.2,
      "temperatureValue": 28.4,
      "boxTemperature": 33.2,
      "turbidityAdc": 2500,
      "turbidityVoltage": 0.31,
      "turbidityStatus": "BERSIH",
      "waterLevel": 42.0,
      "valveIsiStatus": false,
      "valveKurasStatus": false,
      "waterMode": "AUTO",
      "statusKolam": "NORMAL",
      "phAgeSec": 4.2,
      "phSettled": true,
      "samplingState": "IDLE",
      "samplingMode": "AUTO",
      "pumpFillStatus": false,
      "pumpDrainStatus": false,
      "drainSeq": "IDLE",
      "waterLevelValid": true,
      "recordedAt": "2026-05-19T08:00:00Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 480 }
}
```

| Field | Keterangan |
|---|---|
| `mq135Adc` | Nilai konversi ADC ADS1115 dari sensor MQ135 |
| `mq135Voltage`, `mq135Rs`, `mq135Ratio` | Tegangan, resistansi sensor, dan rasio Rs/R0 yang dihitung firmware |
| `ammoniaPpm` | Konsentrasi NH3 (ppm) hasil kalibrasi |
| `ammoniaStatus` | `"BERSIH"` atau `"TINGGI"` (di atas threshold) |
| `turbidityAdc` | Nilai ADC raw sensor turbiditas |
| `turbidityStatus` | `"BERSIH"` atau `"KOTOR"` |
| `waterLevel` | Jarak ultrasonik HC-SR04 (cm) |
| `valveIsiStatus` | Status valve pengisian: `true` = terbuka |
| `valveKurasStatus` | Status valve pengurasan: `true` = terbuka |
| `waterMode` | Mode operasi: `"AUTO"` atau `"MANUAL"` |
| `boxTemperature` | Suhu dalam box panel (°C). `null` jika sensor terputus. |
| `phAgeSec`, `phSettled`, `samplingState`, `samplingMode` | Umur pembacaan pH dan status proses sampling. |
| `pumpFillStatus`, `pumpDrainStatus` | Status dua pompa sampling. |
| `drainSeq`, `waterLevelValid` | State sequence kuras→isi dan validitas pembacaan ultrasonik. |
| `statusKolam` | Saat ini firmware mengirim nilai awal `"NORMAL"`; Random Forest belum dijalankan. |

---

#### `GET /api/telemetry/water-quality/:nodeId`

Data kualitas air terbaru dari satu node.

**Response 200:** Objek tunggal dengan field yang sama.  
**Response 404:** Tidak ada data untuk node tersebut.

---

#### `GET /api/telemetry/feeding`

Riwayat log pemberian pakan Node 2, paginated. Mendukung query: `nodeId`, `page`, `limit`, `startDate`, `endDate`.

**Response 200:**
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "nodeId": "node2",
      "feedAmount": 3,
      "feedLevel": 72.5,
      "overrideStatus": false,
      "durationSeconds": 1,
      "doEstimated": 0.0,
      "doStatus": "DO_AMAN",
      "gatingPassed": true,
      "scheduleEnabled": true,
      "feedEvent": "schedule",
      "feedGrams": 3.0,
      "recordedAt": "2026-05-19T07:00:00Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 45 }
}
```

| Field | Keterangan |
|---|---|
| `feedLevel` | Persentase level pakan di silo (0–100%). Dikonversi backend dari jarak ultrasonik (cm). |
| `durationSeconds` | Durasi aktual buka servo dispenser (detik). |
| `doEstimated`, `doStatus`, `gatingPassed` | Field firmware saat ini dikirim tetap (`0.0`, `DO_AMAN`, `true`); bukan hasil regresi DO atau gating aktif. |
| `scheduleEnabled` | Status jadwal otomatis saat telemetri dibuat. |
| `feedEvent` | Jenis event dispense (`schedule`, `manual`, `adaptive`, `unconfirmed`); `null` pada heartbeat. Riwayat `GET /feeding` hanya berisi event dispense. |
| `feedGrams` | Massa estimasi yang dibekukan saat pencatatan berdasarkan durasi dan kalibrasi gram/detik; `null` bila belum dikalibrasi atau bukan event dispense. |

---

#### `GET /api/telemetry/feeding/:nodeId`

Log pemberian pakan terbaru dari satu node.

**Response 200:** Objek tunggal. **Response 404:** Tidak ada data.

---

#### `GET /api/telemetry/appetite`

Riwayat skor appetite dari burst inferensi ikan. Model TFLite di Node 3 menghasilkan probabilitas tiap frame; backend menghitung ulang skor dan confidence dari `probs` menggunakan ambang appetite di pengaturan sistem, lalu menyimpan hasil. Mendukung query: `nodeId`, `page`, `limit`, `startDate`, `endDate`.

**Response 200:**
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "nodeId": "node3",
      "score": "SEDANG",
      "confidence": 0.75,
      "recordedAt": "2026-05-19T07:55:00Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 18 }
}
```

| Field | Keterangan |
|---|---|
| `score` | `"TINGGI"` / `"SEDANG"` / `"RENDAH"`; hasil agregasi probabilitas ikan per frame. Backend menghitung ulang bila payload menyertakan `probs`. |
| `confidence` | Skor kepercayaan model (0.0–1.0). |

---

#### `GET /api/telemetry/appetite/:nodeId`

Hasil klasifikasi appetite terbaru dari satu node.

**Response 200:** Objek AppetiteLog tunggal (termasuk field tambahan yang tersedia seperti `sessionId`, `probs`, `frames`, `edgeTau`, `label`, dan `labeledAt`). **Response 404:** Tidak ada data.

---

#### `GET /api/telemetry/leftover`

Riwayat hasil deteksi sisa pakan oleh model ONNX di backend atas snapshot Node 3, paginated. Inferensi hanya berjalan jika fitur diaktifkan pada konfigurasi backend dan pengaturan sistem. Mendukung query: `nodeId`, `page`, `limit`, `startDate`, `endDate`.

**Response 200:**
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "nodeId": "node3",
      "detected": false,
      "coveragePercent": 0.0,
      "recordedAt": "2026-05-19T07:25:00Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 14 }
}
```

| Field | Keterangan |
|---|---|
| `detected` | Hasil inferensi backend: `true` jika persentase cakupan minimal memenuhi pengaturan sistem. Pada frame yang tertahan night-guard, hasil tersimpan `false` dan `coveragePercent` bernilai `null`. |
| `coveragePercent` | Persentase sel grid 8×6 yang terdeteksi berisi sisa pakan (0–100); `null` bila night-guard melewati inferensi. |
| `source`, `snapshotFilename`, `metrics` | Sumber hasil, nama snapshot, dan rincian inferensi. `metrics` berisi probabilitas sel (`cells`) atau alasan skip (`skipReason`, misalnya `night`). |

---

#### `GET /api/telemetry/leftover/:nodeId`

Hasil deteksi sisa pakan terbaru dari satu node.

**Response 200:** Objek tunggal. **Response 404:** Tidak ada data.

---

#### `GET /api/telemetry/node-status`

Riwayat status koneksi semua node (LWT online/offline), paginated. Mendukung query: `nodeId`, `page`, `limit`.

**Response 200:**
```json
{
  "success": true,
  "data": [
    {
      "id": "uuid",
      "nodeId": "node1",
      "status": "online",
      "recordedAt": "2026-05-19T08:01:00Z"
    },
    {
      "id": "uuid",
      "nodeId": "node3",
      "status": "offline",
      "recordedAt": "2026-05-19T08:00:45Z"
    }
  ],
  "meta": { "page": 1, "limit": 20, "total": 120 }
}
```

> Untuk status live, subscribe ke MQTT `sinila/+/status` via WebSocket — lebih efisien daripada polling endpoint ini.

---

### Snapshot

#### `GET /api/snapshot/`

List semua snapshot yang tersimpan di backend, paginated. **Memerlukan auth.**

**Query Parameters:**

| Parameter | Type | Keterangan |
|---|---|---|
| `nodeId` | string | Filter per node |
| `startDate` | ISO 8601 | Filter mulai tanggal |
| `endDate` | ISO 8601 | Filter sampai tanggal |
| `sessionId` | string | Filter per sesi batch |
| `page` | integer | Default 1 |
| `limit` | integer | Default 50, max 500 |

**Response 200:**
```json
{
  "success": true,
  "data": [
    {
      "snapshotId": "uuid",
      "nodeId": "node3",
      "filename": "20260519T080000_node3.jpg",
      "url": "http://localhost/uploads/snapshots/20260519T080000_node3.jpg",
      "mode": "DAY",
      "triggerReason": "manual",
      "sessionId": "20260519T075500",
      "phValue": null,
      "temperatureValue": null,
      "uploadedAt": "2026-05-19T08:00:00.000Z"
    }
  ],
  "meta": { "page": 1, "limit": 50, "total": 210 }
}
```

| Field | Keterangan |
|---|---|
| `url` | URL lengkap file JPEG di server (via env `BACKEND_PUBLIC_URL`). |
| `mode` | Nilai mode yang dikirim saat upload (`"DAY"` atau `"NIGHT"`). Firmware Node 3 saat ini selalu mengirim `"DAY"`, terlepas dari status LED IR. |
| `triggerReason` | `"manual"`, `"pre_feeding"`, `"post_feeding"`, atau `"clarity_burst"` (ditetapkan backend untuk frame representatif burst kejernihan). `null` jika tidak dispesifikasikan. |
| `sessionId` | ID sesi batch snapshot atau burst kejernihan. `null` untuk snapshot tunggal. |
| `phValue` | Nilai opsional dari field `ph_value` pada upload; firmware Node 3 saat ini tidak mengirim field tersebut, sehingga record dari firmware bernilai `null`. |
| `temperatureValue` | Nilai opsional dari field `temperature_value` pada upload; firmware Node 3 saat ini tidak mengirim field tersebut, sehingga record dari firmware bernilai `null`. |

---

#### `GET /api/snapshot/download-zip`

Download arsip ZIP dari snapshot yang difilter. **Memerlukan auth.**

Mendukung query: `nodeId`, `startDate`, `endDate`.

**Response 200:** File ZIP (`application/zip`) dengan semua JPEG yang cocok.

---

#### `POST /api/snapshot/upload`

Upload file JPEG dari Node 3 ke backend. **Tidak memerlukan autentikasi.**

**Request:** `multipart/form-data`

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `file` | file (JPEG) | Ya | Max 2 MB, `Content-Type: image/jpeg` |
| `node_id` | string | Ya | Contoh: `"node3"` |
| `mode` | string | Ya | `"DAY"` atau `"NIGHT"` |
| `trigger` | string | — | `"manual"`, `"pre_feeding"`, atau `"post_feeding"` |
| `session_id` | string | — | ID sesi dari perintah snapshot/dataset |
| `ph_value` | number | — | Nilai pH opsional yang disediakan pengirim. Firmware Node 3 saat ini tidak mengirim field ini. |
| `temperature_value` | number | — | Nilai suhu opsional yang disediakan pengirim. Firmware Node 3 saat ini tidak mengirim field ini. |
| `uploaded_at` | string | — | Timestamp ISO 8601 opsional; jika tidak dikirim, backend memakai waktu penerimaan upload. |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "snapshot_id": "uuid",
    "filename": "20260519T080000_node3.jpg",
    "uploadedAt": "2026-05-19T08:00:00.000Z"
  }
}
```

**Response 200 untuk frame dalam burst kejernihan:**
```json
{
  "success": true,
  "data": { "clarity_burst": true }
}
```

**Response 400:** File bukan JPEG, ukuran > 2 MB, atau field wajib tidak ada.

> Backend merotasi gambar 180° sebelum diproses. Upload biasa disimpan sebagai berkas dan record snapshot. Jika `session_id` tersedia dan dapat dicocokkan dengan konfirmasi Node 3, backend memublikasikan metadata record ke `sinila/node3/snapshot/ready`. `session_id` berprefiks `clarity-` memilih jalur burst, bukan jalur upload biasa: hanya ID yang cocok dengan burst yang masih aktif yang frame-nya dianalisis di memori; ID tidak aktif atau tidak dikenal diabaikan dan tidak membuat record snapshot. Respons tetap `clarity_burst: true` untuk upload ber-prefix tersebut. Pada burst aktif, frame terakhir yang menghasilkan status klasifikasi disimpan sebagai snapshot representatif saat burst difinalisasi; jika tidak ada frame dengan status, tidak ada record snapshot.

> File JPEG dapat diakses langsung via URL: `http://<host>/uploads/snapshots/<filename>` (static file serving aktif di `/uploads`).

---

### Control

> Semua endpoint control membutuhkan `Authorization: Bearer <token>`.  
> Command dikirim ke node melalui MQTT broker.

---

#### `POST /api/control/valve`

Buka atau tutup solenoid valve pengisian dan pengurasan Node 1.

MQTT topic: `sinila/node1/valve/command`

**Request Body:**
```json
{
  "nodeId": "node1",
  "open_isi": true,
  "open_kuras": false
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `nodeId` | string | Ya | Harus `"node1"` |
| `open_isi` | boolean | Ya | `true` = buka valve pengisian |
| `open_kuras` | boolean | Ya | `true` = buka valve pengurasan |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "message": "Valve command sent: ISI=OPEN, KURAS=CLOSE",
    "nodeId": "node1"
  }
}
```

> **Catatan keamanan:** Kedua valve bertipe NC (Normally Closed) — failsafe jika daya mati. Perintah yang membuka satu valve menutup valve lainnya; bila `open_isi` dan `open_kuras` sama-sama `true`, firmware menjalankan mode sifon yang memang membuka keduanya.

---

#### `POST /api/control/mode`

Atur mode operasional otomatisasi level air Node 1.

MQTT topic: `sinila/node1/mode/command`

**Request Body:**
```json
{
  "nodeId": "node1",
  "mode": "AUTO"
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `nodeId` | string | Ya | Harus `"node1"` |
| `mode` | string | Ya | `"AUTO"` atau `"MANUAL"` |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "message": "Mode command sent: AUTO",
    "nodeId": "node1"
  }
}
```

---

#### `POST /api/control/threshold`

Atur threshold operasional Node 1 secara runtime via MQTT.

MQTT topic: `sinila/node1/threshold/command`

Contoh berikut menggunakan default firmware dan skema basis data. Seeder demo dapat menimpa sebagian nilai tersebut.

**Request Body:**
```json
{
  "nodeId": "node1",
  "batas_atas": 59.0,
  "batas_bawah": 50.0,
  "batas_nh3": 1.5,
  "batas_kotor": 18500,
  "batas_bersih": 20000,
  "timeout_isi_ms": 3600000,
  "timeout_kuras_ms": 1800000
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `nodeId` | string | Ya | Harus `"node1"` |
| `batas_atas` | number | Ya | Batas atas level air (cm), 0–110 |
| `batas_bawah` | number | Ya | Batas bawah level air (cm), 0–110 |
| `batas_nh3` | number | Ya | Threshold amonia (ppm), 0–10 |
| `batas_kotor` | integer | Ya | Threshold turbiditas "kotor" (ADC ADS1115 16-bit), 0–32767 |
| `batas_bersih` | integer | Ya | Threshold turbiditas "bersih" (ADC ADS1115 16-bit), 0–32767 |
| `timeout_isi_ms` | integer | Ya | Timeout fase pengisian (ms), 60.000–21.600.000 |
| `timeout_kuras_ms` | integer | Ya | Timeout fase pengurasan (ms), 60.000–21.600.000 |

**Response 200:**
```json
{
  "success": true,
  "message": "Threshold command sent"
}
```

Endpoint menyimpan threshold ke basis data terlebih dahulu, lalu mengirim command MQTT. Response sukses memakai field `message` di level teratas (bukan di dalam `data`).

---

#### `POST /api/control/feeding/override`

Skip jadwal pemberian pakan Node 2 untuk satu sesi berikutnya.

MQTT topic: `sinila/node2/feed/command`

**Request Body:**
```json
{
  "nodeId": "node2",
  "override": true,
  "reason": "feed remaining detected by Node 3"
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `nodeId` | string | Ya | Harus `"node2"` |
| `override` | boolean | Ya | `true` = skip jadwal berikutnya, `false` = batalkan skip |
| `reason` | string | — | Alasan skip, untuk logging |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "message": "Feeding override ENABLED",
    "nodeId": "node2",
    "reason": "feed remaining detected by Node 3"
  }
}
```

---

#### `POST /api/control/feeding/manual`

Trigger pemberian pakan manual pada Node 2 (di luar jadwal).

MQTT topic: `sinila/node2/feed/command`

**Request Body:**
```json
{
  "nodeId": "node2"
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `nodeId` | string | Ya | Harus `"node2"` |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "message": "Manual feed command sent",
    "nodeId": "node2"
  }
}
```

**Response 409:** Ditolak jika sesi pakan sedang aktif.

---

#### `POST /api/control/feeding/duration`

Kirim durasi buka servo adaptif ke Node 2.

MQTT topic: `sinila/node2/duration/command`

**Request Body:**
```json
{
  "duration_seconds": 3,
  "session_id": "20260519T070000"
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `duration_seconds` | integer | Ya | 1–60 detik |
| `session_id` | string | — | ID sesi pakan, untuk korelasi log |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "message": "Feeding duration command sent: 3s",
    "duration_seconds": 3,
    "session_id": "20260519T070000"
  }
}
```

---

#### `POST /api/control/feeding/schedule`

Aktifkan atau nonaktifkan jadwal pemberian pakan otomatis Node 2.

MQTT topic: `sinila/node2/schedule/command`

**Request Body:**
```json
{
  "enabled": true
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `enabled` | boolean | Ya | `true` = aktifkan jadwal, `false` = nonaktifkan |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "message": "Feeding schedule ENABLED",
    "enabled": true
  }
}
```

---

#### `GET /api/control/schedule`

Ambil daftar waktu jadwal pakan yang tersimpan di database.

**Response 200:**
```json
{
  "success": true,
  "data": [
    { "id": 1, "hour": 7, "minute": 0 },
    { "id": 2, "hour": 12, "minute": 30 },
    { "id": 3, "hour": 18, "minute": 0 }
  ]
}
```

---

#### `PUT /api/control/schedule`

Ganti seluruh daftar waktu jadwal pakan (atomic replace). Mengirim jadwal baru ke Node 2 via MQTT.

MQTT topic: `sinila/node2/schedule/times`

**Request Body:**
```json
{
  "schedules": [
    { "hour": 7, "minute": 0 },
    { "hour": 12, "minute": 30 },
    { "hour": 18, "minute": 0 }
  ]
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `schedules` | array | Ya | Maks 8 entri |
| `schedules[].hour` | integer | Ya | 0–23 (jam WIB) |
| `schedules[].minute` | integer | Ya | 0–59 |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "message": "Schedules updated and published to node2",
    "count": 3
  }
}
```

---

#### `GET /api/control/settings`

Ambil pengaturan sistem global.

**Response 200:**
```json
{
  "success": true,
  "data": {
    "feedMaxDistanceCm": 9.0
  }
}
```

| Field | Keterangan |
|---|---|
| `feedMaxDistanceCm` | Jarak ultrasonik (cm) saat silo pakan penuh — digunakan untuk konversi persentase. Default: `9.0`. |

---

#### `PUT /api/control/settings`

Perbarui pengaturan sistem global.

**Request Body:**
```json
{
  "feedMaxDistanceCm": 9.0
}
```

**Response 200:**
```json
{
  "success": true,
  "data": {
    "feedMaxDistanceCm": 9.0
  }
}
```

---

#### `POST /api/control/camera/pantilt`

Arahkan kamera Node 3 melalui servo Pan/Tilt yang dikendalikan Node 2.

MQTT topic: `sinila/node2/pantilt/command`

**Request Body:**
```json
{
  "pan_angle": 90,
  "tilt_angle": 90
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `pan_angle` | integer | Ya | 0–180 derajat (horizontal). 90 = tengah. |
| `tilt_angle` | integer | Ya | 0–180 derajat (vertikal). 90 = tengah. |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "message": "Pan/Tilt command sent: pan=90° tilt=90°",
    "pan_angle": 90,
    "tilt_angle": 90
  }
}
```

---

#### `POST /api/control/vision/snapshot`

Minta snapshot JPEG tunggal dari kamera Node 3.

MQTT topic: `sinila/node3/snapshot/command`

**Request Body:**
```json
{
  "nodeId": "node3",
  "session_id": "20260519T080000"
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `nodeId` | string | Ya | Identitas node kamera, umumnya `"node3"` |
| `session_id` | string | — | ID sesi untuk korelasi snapshot |
| `inference_type` | string | — | `clarity`, `leftover`, atau `appetite`; menentukan jenis snapshot/inferensi bila diisi |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "message": "Snapshot request sent",
    "nodeId": "node3"
  }
}
```

> **Alur snapshot:**
> 1. Backend kirim command ke `sinila/node3/snapshot/command`
> 2. Node 3: bila `ir_led_enabled`, LED IR ON → stabilisasi 200 ms → capture JPEG → LED IR OFF sebelum upload. Firmware saat ini tetap mengirim field snapshot `mode=DAY`.
> 3. Node 3 HTTP POST JPEG ke `POST /api/snapshot/upload`
> 4. Backend simpan ke disk + DB, lalu publish metadata ke `sinila/node3/snapshot/ready`
> 5. Node 3 publish konfirmasi ke `sinila/node3/snapshot/done`
>
> Frontend: dengarkan `sinila/node3/snapshot/ready` via WebSocket untuk trigger refresh galeri.

---

#### `POST /api/control/vision/ir-led`

Atur flag enable IR LED kamera Node 3 untuk proses capture.

MQTT topic: `sinila/node3/cv/control`

**Request Body:**
```json
{
  "enabled": true
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `enabled` | boolean | Ya | `true` = LED diaktifkan saat capture berikutnya; `false` = capture berikutnya tanpa LED |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "message": "IR LED ENABLED",
    "enabled": true
  }
}
```

> Endpoint ini mengatur flag `ir_led_enabled`; LED fisik hanya dinyalakan selama capture yang diaktifkan, lalu firmware memaksanya LOW sebelum upload.

---

#### `POST /api/control/vision/dataset`

Mulai sesi pengumpulan dataset batch dari Node 3.

Endpoint REST ini diorkestrasi backend dengan menerbitkan beberapa perintah single-shot ke `sinila/node3/snapshot/command`; endpoint ini tidak mengirim perintah `sinila/node3/dataset/command`.

**Request Body:**
```json
{
  "count": 10,
  "intervalMs": 5000,
  "sessionId": "dataset_20260519"
}
```

| Field | Type | Required | Keterangan |
|---|---|---|---|
| `count` | integer | Ya | Jumlah frame yang diambil (1–100) |
| `intervalMs` | integer | Tidak | Interval antar-perintah (ms), default 5000; rentang 2000–30000 |
| `sessionId` | string | Ya | ID sesi untuk mengelompokkan semua snapshot |

**Response 200:**
```json
{
  "success": true,
  "data": {
    "message": "Dataset collection started: 10 frames",
    "count": 10,
    "intervalMs": 5000,
    "sessionId": "dataset_20260519"
  }
}
```

> **Alur dataset collection (backend-driven):**
> 1. Backend merespons 200 segera — loop berjalan di background.
> 2. Backend menerbitkan `sinila/node3/snapshot/command` sebanyak `count` kali dengan jeda `intervalMs` ms antar tiap perintah.
> 3. Node 3 menangani setiap single-shot command secara independen: capture → HTTP POST ke `/api/snapshot/upload`.
> 4. Backend merotasi gambar 180°, simpan ke disk, broadcast `sinila/node3/snapshot/ready` per frame.
> 5. Frontend memantau progress via `sinila/node3/snapshot/ready` (satu event per frame sukses).
>
> Catatan: Jika backend restart di tengah sesi, loop berhenti. Cancel session belum didukung (planned).

---

### OTA

#### `GET /api/ota/firmware/:filename`

Unduh firmware binary ESP32 (endpoint ini tidak memasang firmware melalui OTA). Tidak perlu autentikasi.

**Path Parameter:** `filename` — contoh: `node1-water.bin`

**Response 200:** Binary file (`application/octet-stream`)

**Response 404:** File tidak ditemukan.

> File `.bin` harus ditempatkan di direktori firmware yang dikonfigurasi backend. Endpoint ini hanya mengunduh file; firmware node saat ini tidak melakukan pembaruan OTA secara otomatis.

---

## MQTT Contract

Daftar topic produksi, arah komunikasi, dan catatan topic mode uji dipusatkan pada [SRS §6 — Kontrak MQTT produksi](srs.md#6-kontrak-mqtt-produksi). Endpoint REST yang memicu snapshot batch menggunakan beberapa perintah single-shot `sinila/node3/snapshot/command`; alur itu berbeda dari topic batch langsung `sinila/node3/dataset/command` yang juga ditangani firmware.

## Error Codes

| HTTP Status | Keterangan |
|---|---|
| 200 | Success |
| 201 | Created |
| 400 | Bad request / validation error |
| 401 | Missing or invalid JWT token |
| 404 | Resource not found |
| 409 | Conflict (email duplikat atau pakan manual ditolak saat sesi aktif) |
| 500 | Unexpected server error |

---

## Frontend Integration Notes

1. **Auth flow:** `POST /api/auth/login` → simpan token → sertakan sebagai `Authorization: Bearer <token>` pada route yang memerlukan JWT.

2. **Real-time live data:** Subscribe ke MQTT broker via WebSocket `ws://localhost:9001`. Tidak perlu polling REST untuk data real-time.

3. **Snapshot gallery:** Dengarkan `sinila/node3/snapshot/ready` via WebSocket untuk refresh instan setelah upload. Gunakan `GET /api/snapshot/` untuk daftar historis dengan filter.

4. **Node status live:** Subscribe `sinila/+/status` via WebSocket untuk badge online/offline. `GET /api/telemetry/node-status` hanya untuk riwayat historis.

5. **Pan/Tilt joystick:** Kirim `POST /api/control/camera/pantilt` dari joystick pad. Gunakan debounce minimal 200ms. Pan=90, Tilt=90 adalah posisi center. Rentang: 0–180° untuk keduanya.

6. **Jadwal pakan:** `GET /api/control/schedule` → tampilkan di UI → user edit → `PUT /api/control/schedule`. Backend otomatis mengirim jadwal baru ke Node 2 via MQTT.

7. **Dataset collection:** Gunakan `POST /api/control/vision/dataset` untuk mulai sesi pengumpulan data. Backend mengelola loop pengambilan (bukan firmware). Monitor progress via `sinila/node3/snapshot/ready` (satu event per frame sukses). Ambil hasilnya via `GET /api/snapshot/?sessionId=xxx`.

8. **Pagination:** Gunakan `meta.total` dan `meta.limit` untuk komponen pagination. Endpoint telemetri memakai default `limit=20`, maksimum `100`; snapshot memakai default `limit=50`, maksimum `500`.

9. **Date format:** Semua timestamp ISO 8601 UTC (`"2026-05-19T08:00:00.000Z"`). Konversi ke timezone lokal di frontend.

10. **Status hasil:** `statusKolam`, `doStatus`, dan `gatingPassed` masih berupa nilai tetap pada implementasi firmware. Appetite bukan hardcoded: Node 3 menjalankan inferensi TFLite dan backend mengagregasi ulang probabilitas per frame. Leftover bukan hardcoded: backend menjalankan model ONNX jika inferensi diaktifkan; hasil dapat tidak tersedia ketika fitur dimatikan atau foto dilewati night-guard.

11. **CORS:** API menerima request dari semua origin (`*`) secara default. Atur env var `CORS_ORIGIN` (comma-separated) di production untuk membatasi origin.

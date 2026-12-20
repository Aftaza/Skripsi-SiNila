# SiNila IoT Backend

> Jalur berkas pada dokumen ini relatif terhadap `backend/`. Cara menjalankan seluruh *stack* ada di [menjalankan.md](menjalankan.md).

Sistem *Backend* untuk IoT Pemantauan & Otomatisasi Kolam Bioflok Cerdas.
Sistem ini menggunakan Node.js (ExpressJS dengan TypeScript), MQTT (Eclipse Mosquitto), dan PostgreSQL.

## Fitur Utama

- Menerima telemetri dari tiga node ESP32 via MQTT dan menyimpan ke PostgreSQL.
- Menyediakan REST API untuk *frontend* Web Dashboard.
- Mendukung koneksi WebSocket langsung ke *broker* MQTT (port 9001) untuk pembaruan *real-time* di *frontend*.
- Endpoint unduh berkas *firmware* untuk distribusi manual; pembaruan OTA otomatis di node belum diimplementasikan.
- Inferensi nafsu makan dari probabilitas frame TFLite Node 3 dan inferensi sisa pakan ONNX atas snapshot Node 3.
- Kontrol aktuator (katup solenoid, *auto-feeder*, kamera) via MQTT.
- Manajemen jadwal pakan (maks 8 jadwal/hari) dengan sinkronisasi ke firmware Node 2.
- Galeri snapshot dengan filter dan download ZIP.
- Pengumpulan dataset batch dari kamera Node 3.

## Struktur Direktori

```
src/
├── config/          # Prisma client
├── controllers/     # BaseController + domain controllers
├── services/        # Business logic (auth, telemetri, MQTT, snapshot, settings)
├── repositories/    # Prisma database access
├── routes/          # Express routes
├── middleware/      # Auth (JWT), error handler
├── validators/      # Zod schemas
├── types/           # Shared TypeScript types
├── utils/           # Helpers (asyncErrorWrapper)
├── app.ts           # Express app + dependency injection
└── server.ts        # HTTP server + MQTT connect
docker/
├── nginx/           # Reverse proxy config
├── mosquitto/       # MQTT broker config
└── postgres/init/   # Database init schema
firmware/            # ESP32 firmware workspace (C/C++)
docs/                # SRS, API docs, Swagger
prisma/              # Prisma schema
uploads/snapshots/   # Snapshot JPEG storage
```

## API Endpoints

Tabel berikut merangkum endpoint utama; inventaris lengkap route beserta status autentikasinya tercantum di [referensi API](api.md#inventaris-seluruh-route).

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/health` · `/api/health` | No | Health check |
| POST | `/api/auth/register` | No | Register user |
| POST | `/api/auth/login` | No | Login, returns JWT |
| GET | `/api/telemetry/water-quality` | JWT | Water quality history |
| GET | `/api/telemetry/water-quality/:nodeId` | JWT | Latest water quality by node |
| GET | `/api/telemetry/feeding` | JWT | Feeding log history |
| GET | `/api/telemetry/feeding/:nodeId` | JWT | Latest feeding by node |
| GET | `/api/telemetry/appetite` | JWT | Appetite classification history |
| GET | `/api/telemetry/appetite/:nodeId` | JWT | Latest appetite by node |
| GET | `/api/telemetry/leftover` | JWT | Leftover detection history |
| GET | `/api/telemetry/leftover/:nodeId` | JWT | Latest leftover by node |
| GET | `/api/telemetry/node-status` | JWT | Node connectivity history |
| GET | `/api/snapshot/` | JWT | List snapshots (paginated) |
| GET | `/api/snapshot/download-zip` | JWT | Download snapshots as ZIP |
| POST | `/api/snapshot/upload` | No | Upload JPEG from Node 3 |
| POST | `/api/control/valve` | JWT | Open/close solenoid valves (Node 1) |
| POST | `/api/control/mode` | JWT | Set water mode AUTO/MANUAL (Node 1) |
| POST | `/api/control/threshold` | JWT | Set operational thresholds (Node 1) |
| POST | `/api/control/feeding/override` | JWT | Skip next feeding (Node 2) |
| POST | `/api/control/feeding/manual` | JWT | Trigger manual feed (Node 2) |
| POST | `/api/control/feeding/duration` | JWT | Set dispense duration (Node 2) |
| POST | `/api/control/feeding/schedule` | JWT | Enable/disable auto schedule (Node 2) |
| GET | `/api/control/schedule` | JWT | Get feeding schedule entries |
| PUT | `/api/control/schedule` | JWT | Replace all schedule entries |
| GET | `/api/control/settings` | JWT | Get system settings |
| PUT | `/api/control/settings` | JWT | Update system settings |
| POST | `/api/control/camera/pantilt` | JWT | Pan/Tilt camera servo (Node 2) |
| POST | `/api/control/vision/snapshot` | JWT | Request single snapshot (Node 3) |
| POST | `/api/control/vision/ir-led` | JWT | Atur enable IR LED saat capture (Node 3) |
| POST | `/api/control/vision/dataset` | JWT | Start batch dataset collection (Node 3) |
| GET | `/api/ota/firmware/:filename` | No | Download firmware (.bin); node OTA is not automatic |
| GET | `/docs/` | No | Swagger UI API Documentation |

## Menjalankan Proyek (Docker)

`docker-compose.yml` berada di akar repositori; langkahnya ada di [menjalankan.md](menjalankan.md).

- **Nginx** (reverse proxy) → port `80`
- **Backend** → internal port `3000` (tidak di-expose ke host)
- **PostgreSQL** → internal port `5432` (tidak di-expose ke host)
- **Mosquitto MQTT** → port `1883` (TCP), `9001` (WebSockets)
- **Swagger UI** → `http://localhost/docs/`

## Pengembangan Lokal

1. Instalasi modul: `npm install`
2. Set env: copy `.env.example` ke `.env` dan sesuaikan
3. Jalankan mode pengembangan: `npm run dev`
4. Kompilasi ke JavaScript: `npm run build`

## Environment Variables

| Variable | Default | Keterangan |
|---|---|---|
| `PORT` | `3000` | Port Express server |
| `DATABASE_URL` | — | PostgreSQL connection string |
| `MQTT_BROKER_URL` | — | MQTT broker URL, misal `mqtt://localhost:1883` |
| `JWT_SECRET` | `sinila_dev_secret_...` | Secret untuk signing JWT |
| `JWT_EXPIRES_IN` | `24h` | Masa berlaku JWT token |
| `CORS_ORIGIN` | `*` | Allowed origins (comma-separated) untuk produksi |
| `BACKEND_PUBLIC_URL` | `http://localhost` | Base URL publik untuk URL snapshot |
| `WATER_CLARITY_ENABLED` | `false` | Aktifkan inferensi kejernihan ONNX setelah upload snapshot |
| `LEFTOVER_DETECTION_ENABLED` | `false` | Aktifkan inferensi sisa pakan ONNX setelah upload snapshot |
| `LEFTOVER_CELL_THRESHOLD` | `0.8` | Ambang probabilitas per sel; pengaturan sistem dapat menggantinya |
| `LEFTOVER_COVERAGE_MIN` | `1` | Cakupan minimum (%); pengaturan sistem dapat menggantinya |
| `LEFTOVER_EXCLUDED_CELLS` | kosong | Indeks sel grid 0–47 yang dikecualikan, dipisahkan koma |
| `MODE_UJI` | `false` | `true`: log mencetak durasi inferensi clarity/sisa pakan dan event pewaktu *firmware* ber-`MODE_UJI` (`sinila/test/<node>/uji` dan `/log`); lihat [presentasi.md](presentasi.md) |

## Database Schema

| Model | Keterangan |
|---|---|
| `User` | Autentikasi user dashboard |
| `WaterQualityTelemetry` | Telemetri Node 1 (sensor air) |
| `FeedingLog` | Log pemberian pakan Node 2 |
| `AppetiteLog` | Hasil inferensi ikan dari Node 3; backend menghitung ulang agregat dari probabilitas frame |
| `LeftoverLog` | Hasil inferensi model sisa pakan ONNX di backend atas snapshot Node 3 |
| `SnapshotRecord` | Metadata snapshot JPEG |
| `NodeStatus` | Riwayat konektivitas node (LWT) |
| `SystemSettings` | Pengaturan sistem global (single row) |
| `FeedingScheduleEntry` | Waktu jadwal pakan (maks 8 entri) |

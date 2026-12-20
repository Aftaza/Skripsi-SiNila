# *Dashboard* (frontend)

Aplikasi Next.js di `frontend/`. Pada pemakaian biasa ia dibangun dan dijalankan oleh `docker compose` ([menjalankan.md](menjalankan.md)).

## Halaman

| Rute | Berkas (di `frontend/app/`) | Halaman |
|---|---|---|
| `/login` | `(auth)/login/page.tsx` | Masuk |
| `/` | `(dashboard)/page.tsx` | Ringkasan status *node*, air, pakan, dan peringatan |
| `/feeder` | `(dashboard)/feeder/page.tsx` | Auto Feeder |
| `/vision` | `(dashboard)/vision/page.tsx` | Vision & CCTV |
| `/water-quality` | `(dashboard)/water-quality/page.tsx` | Kualitas Air |
| `/analytics` | `(dashboard)/analytics/page.tsx` | Analitik FCR |
| `/settings` | `(dashboard)/settings/page.tsx` | Pengaturan |
| `/system` | `(dashboard)/system/page.tsx` | Kesehatan Sistem |

## Variabel lingkungan

Ketiganya dibekukan saat `next build`; mengubahnya berarti membangun ulang.

| Variabel | Bawaan | Fungsi |
|---|---|---|
| `NEXT_PUBLIC_API_URL` | `/api` | Awalan pemanggilan API dari peramban |
| `NEXT_PUBLIC_BACKEND_URL` | `http://localhost` (di Docker: `http://nginx`) | Tujuan penerusan `/api/*` dan `/uploads/*` oleh server Next.js (`next.config.ts`) |
| `NEXT_PUBLIC_MQTT_WS_URL` | `ws://localhost:9001` | Alamat WebSocket *broker* MQTT untuk data langsung |

## Pengembangan lokal

Dengan *stack* sudah berjalan lewat Docker, hentikan *dashboard* versi Docker supaya port 3000 bebas:

```bash
docker compose stop frontend
cd frontend
npm install
npm run dev        # http://localhost:3000
```

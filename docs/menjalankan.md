# Menjalankan *stack*

Seluruh layanan (basis data, *broker* MQTT, *backend*, *dashboard*, dokumentasi API) berjalan di satu mesin lewat `docker-compose.yml` di akar repositori.

Kebutuhan: Docker dengan Compose v2. *Build* pertama memerlukan internet.

```bash
cp .env.example .env        # ganti MQTT_PASSWORD dan JWT_SECRET
docker compose up -d --build
```

| Alamat | Layanan |
|---|---|
| http://localhost:3000 | *Dashboard* |
| http://localhost/api | API ([api.md](api.md)) |
| http://localhost/docs/ | Dokumentasi API interaktif (Swagger, dari `docs/swagger.yaml`) |
| `localhost:1883` | *Broker* MQTT untuk *firmware* |
| `localhost:9001` | *Broker* MQTT lewat WebSocket untuk *dashboard* |

Akun pertama dibuat lewat `POST /api/auth/register` ([api.md](api.md)). Untuk presentasi, akun dan data disiapkan skrip pada [presentasi.md](presentasi.md).

## Tanpa perangkat keras

```bash
docker compose --profile sim up -d      # menyalakan Node 1-3 tiruan
```

*Node* tiruan mati secara bawaan agar datanya tidak bercampur dengan data perangkat asli. Jika simulator diaktifkan, kamera tiruan mengunggah citra demonstrasi; data tersebut bukan unggahan langsung dari perangkat keras.

## Dengan perangkat keras

Sebelum *flash*, sesuaikan nilai `WIFI_SSID` dan `WIFI_PASSWORD` serta `MQTT_BROKER` pada `config.h` setiap *node* dengan jaringan yang dipakai. Sesuaikan juga `BACKEND_HOST` pada Node 3 ke alamat mesin yang menjalankan *stack* (port HTTP `80`). Berkas konfigurasi di repo sudah berisi nilai jaringan demo/proyek, bukan placeholder; jangan mengandalkan nilai tersebut di jaringan lain. Rincian pin, pustaka Arduino, dan cara unggah ada di [firmware.md](firmware.md).

## Membuka *dashboard* dari perangkat lain

Isi `NEXT_PUBLIC_MQTT_WS_URL` (`ws://<IP>:9001`) dan `BACKEND_PUBLIC_URL` (`http://<IP>`) di `.env` dengan IP mesin ini, lalu *build* ulang: `docker compose up -d --build`. Nilai `NEXT_PUBLIC_*` dibekukan saat *build* *dashboard*.

## Menghentikan dan mengosongkan

```bash
docker compose down         # berhenti; data tetap tersimpan
docker compose down -v      # berhenti dan MENGHAPUS basis data
```

Foto unggahan tersimpan di `backend/uploads/snapshots/` dan tidak ikut terhapus oleh perintah di atas.

## Keamanan

`docker-compose.yml` ditujukan untuk pemakaian lokal: kata sandi basis data ditulis langsung dan *broker* menerima klien anonim (dibatasi ACL). Untuk pemasangan yang terbuka ke internet, ikuti [deploy-hardening.md](deploy-hardening.md).

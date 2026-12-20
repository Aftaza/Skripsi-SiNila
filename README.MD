# SiNila — Smart Feeder Automation dengan Computer Vision

Kode sumber, model, dan dataset skripsi **"Smart Feeder Automation dengan Computer Vision untuk Penghematan Pakan pada Budidaya Ikan Nila"** (Teknik Komputer, Fakultas Ilmu Komputer, Universitas Brawijaya, 2026), beserta bagian kualitas dan kejernihan air dari skripsi partner, Rafi Alutfi Zulfikar, **"Rancang Bangun Smart Water Exchange System Berbasis Computer Vision dan Sensor Ultrasonik HC-SR04 untuk Budidaya Ikan Nila"**, pada sistem yang sama.

Sistem terdiri atas tiga *node* ESP32 (kualitas air, *dispenser* pakan, kamera), *backend* yang mengatur sesi pakan dan menjalankan inferensi, serta *dashboard* web.

## Isi repositori

| Folder | Isi |
|---|---|
| `backend/` | API Express + Prisma (PostgreSQL), layanan MQTT, inferensi ONNX, simulator *node* |
| `frontend/` | *Dashboard* Next.js |
| `firmware/` | *Sketch* Arduino ketiga *node* (`node1-water`, `node2-dispenser`, `node3-camera`) dengan saklar uji meja `MODE_UJI` di `config.h`, serta skrip dan hasil uji meja (`pengujian/`) |
| `models/` | Model akhir beserta metriknya |
| `datasets/` | Dataset pelatihan (arsip `.zip`, disimpan lewat Git LFS) |
| `notebooks/` | *Notebook* Colab pelatihan dan kuantisasi model |
| `scripts/` | *Pipeline* data dan generator *notebook* (Tabel 5.11 laporan) |

| `laporan/` | Skrip penghitung statistik dan grafik Bab 6, serta label manual foto lapangan beserta penghitungnya |
| `demo/` | Skrip penyiap presentasi (mode `pengujian` dan `demo`) beserta datanya |
| `docs/` | Seluruh dokumentasi |
| `docker-compose.yml` | Menjalankan seluruh *stack* di satu mesin |

Pustaka pihak ketiga tidak disertakan; semuanya dipasang saat *build* dari `package.json`.

## Mulai cepat

Kebutuhan: Docker dengan Compose v2, dan Git LFS bila dataset ingin ikut diunduh.

```bash
cp .env.example .env        # ganti MQTT_PASSWORD dan JWT_SECRET
docker compose up -d --build
```

*Dashboard* terbuka di http://localhost:3000. Rincian layanan, *node* tiruan, dan pemakaian dengan perangkat keras: [docs/menjalankan.md](docs/menjalankan.md).

Untuk presentasi tersedia dua mode; **keduanya menghapus isi basis data lokal**:

```bash
./demo/run-seed.sh pengujian   # tanpa alat: seluruh data pengujian dimuat
./demo/run-seed.sh demo        # alat terpasang: hanya konfigurasi dan akun
```

Rincian tiap mode, versi Windows, akun masuk, dan cara menampilkan waktu komputasi: [docs/presentasi.md](docs/presentasi.md).

## Dokumentasi

| Ingin | Baca |
|---|---|
| Menjalankan sistem | [docs/menjalankan.md](docs/menjalankan.md) |
| Menyiapkan presentasi atau demo alat | [docs/presentasi.md](docs/presentasi.md) |
| Memakai ulang kode, model, atau data | [docs/penggunaan-publik.md](docs/penggunaan-publik.md) |
| Memahami model, dataset, dan data pengujian | [docs/model-dan-data.md](docs/model-dan-data.md) |
| Mengembangkan *backend*, API, atau *dashboard* | [docs/backend.md](docs/backend.md), [docs/api.md](docs/api.md), [docs/frontend.md](docs/frontend.md) |
| Merakit dan mengunggah *firmware* | [docs/firmware.md](docs/firmware.md) |

Daftar lengkap ada di [docs/README.md](docs/README.md).

## Lisensi dan sitasi

Kode, konfigurasi, firmware, dan dokumentasi berlisensi Apache 2.0 (`LICENSE`). Dataset di `datasets/` serta model dan aset data yang tercantum di [ketentuan penggunaan](docs/penggunaan-publik.md) berlisensi CC BY 4.0; salinan lisensinya tersedia di direktori masing-masing dan teks kanonis ada di `LICENSE-CC-BY-4.0`. `CITATION.cff` mencatat lisensi perangkat lunak Apache 2.0; lisensi dataset berlaku terpisah. Ketentuan lengkap: [docs/penggunaan-publik.md](docs/penggunaan-publik.md).

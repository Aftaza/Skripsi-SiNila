#!/bin/bash
# SiNila - menyiapkan stack lokal untuk presentasi.
# PERINGATAN: kedua mode MENGHAPUS seluruh data database lokal dan foto backend/uploads/snapshots.
#
# Pemakaian: ./demo/run-seed.sh <pengujian|demo>     (perlu Docker Compose v2)
#   pengujian  tanpa alat: seluruh data pengujian 27 Jul - 2 Agu 2026 dimuat untuk ditinjau di dashboard
#   demo       alat terpasang: hanya konfigurasi, jadwal, dan akun; data masuk langsung dari node
set -e
cd "$(dirname "$0")/.."
MODE="$1"
case "$MODE" in
    pengujian|demo) ;;
    *) sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 1 ;;
esac
[ -f .env ] || cp .env.example .env

wait_backend() {
    echo "      Menunggu backend siap..."
    for _ in $(seq 1 100); do
        if docker compose logs backend 2>/dev/null | grep -q "SiNila API running"; then return 0; fi
        sleep 3
    done
    echo "[Error] Backend tidak siap dalam 5 menit. Cek: docker compose logs backend" >&2
    exit 1
}

echo "[1/3] Menyalakan stack (build pertama perlu internet dan beberapa menit)..."
docker compose up -d --build
wait_backend

echo "[2/3] Menghapus foto lama..."
docker compose exec -T backend sh -c \
    'mkdir -p uploads/snapshots && find uploads/snapshots -maxdepth 1 -type f -delete'

echo "[3/3] Menjalankan seeder mode $MODE (data lama DIHAPUS)..."
# demo/ di-mount ke /app/demo (docker-compose.yml); seeder mengambil foto dari demo/images.
if [ "$MODE" = pengujian ]; then
    docker compose exec -T -e SEED_CUTOFF=2026-08-02T23:59:59+07:00 -e TEMP_SOURCE_DIR=/app/demo \
        backend npx tsx demo/seed-smart-water.ts
    echo
    echo "Data pengujian siap. Atur filter tanggal dashboard ke 27 Jul - 2 Agu 2026."
else
    docker compose exec -T -e SEED_KONFIGURASI_SAJA=1 backend npx tsx demo/seed-smart-water.ts
    echo
    echo "Stack siap menerima data dari node (broker MQTT port 1883, unggah foto port 80)."
    echo "Arahkan MQTT_BROKER tiap node dan BACKEND_HOST Node 3 ke IP laptop ini (docs/presentasi.md)."
fi
echo "Dashboard: http://localhost:3000  (akun: lihat docs/presentasi.md)"

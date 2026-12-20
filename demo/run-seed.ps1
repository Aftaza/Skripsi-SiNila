# SiNila - menyiapkan stack lokal untuk presentasi.
# PERINGATAN: kedua mode MENGHAPUS seluruh data database lokal dan foto backend/uploads/snapshots.
#
# Pemakaian: powershell -ExecutionPolicy Bypass -File demo\run-seed.ps1 <pengujian|demo>
#   pengujian  tanpa alat: seluruh data pengujian 27 Jul - 2 Agu 2026 dimuat untuk ditinjau di dashboard
#   demo       alat terpasang: hanya konfigurasi, jadwal, dan akun; data masuk langsung dari node
param([string]$Mode)
$ErrorActionPreference = "Stop"
if ($Mode -ne "pengujian" -and $Mode -ne "demo") {
    Get-Content $PSCommandPath | Select-Object -Skip 1 -First 6 | ForEach-Object { $_ -replace '^# ?', '' }
    exit 1
}
Set-Location (Join-Path $PSScriptRoot "..")
if (-not (Test-Path .env)) { Copy-Item .env.example .env }

function Assert-Ok { if ($LASTEXITCODE -ne 0) { throw "Perintah docker gagal (kode $LASTEXITCODE)." } }

Write-Host "[1/3] Menyalakan stack (build pertama perlu internet dan beberapa menit)..."
docker compose up -d --build; Assert-Ok
Write-Host "      Menunggu backend siap..."
$siap = $false
foreach ($i in 1..100) {
    if ((docker compose logs backend 2>$null | Out-String) -match "SiNila API running") { $siap = $true; break }
    Start-Sleep -Seconds 3
}
if (-not $siap) { throw "Backend tidak siap dalam 5 menit. Cek: docker compose logs backend" }

Write-Host "[2/3] Menghapus foto lama..."
docker compose exec -T backend sh -c 'mkdir -p uploads/snapshots && find uploads/snapshots -maxdepth 1 -type f -delete'; Assert-Ok

Write-Host "[3/3] Menjalankan seeder mode $Mode (data lama DIHAPUS)..."
# demo/ di-mount ke /app/demo (docker-compose.yml); seeder mengambil foto dari demo/images.
if ($Mode -eq "pengujian") {
    docker compose exec -T -e SEED_CUTOFF=2026-08-02T23:59:59+07:00 -e TEMP_SOURCE_DIR=/app/demo backend npx tsx demo/seed-smart-water.ts; Assert-Ok
    Write-Host ""
    Write-Host "Data pengujian siap. Atur filter tanggal dashboard ke 27 Jul - 2 Agu 2026."
} else {
    docker compose exec -T -e SEED_KONFIGURASI_SAJA=1 backend npx tsx demo/seed-smart-water.ts; Assert-Ok
    Write-Host ""
    Write-Host "Stack siap menerima data dari node (broker MQTT port 1883, unggah foto port 80)."
    Write-Host "Arahkan MQTT_BROKER tiap node dan BACKEND_HOST Node 3 ke IP laptop ini (docs/presentasi.md)."
}
Write-Host "Dashboard: http://localhost:3000  (akun: lihat docs/presentasi.md)"

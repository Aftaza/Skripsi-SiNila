# Runbook Hardening SiNila BE (untuk fase data collection)

> Catatan pemasangan di VPS selama pengumpulan data. Jalur berkas relatif terhadap `backend/`; `sinila/` yang disebut di sini adalah `frontend/`.

> Tujuan: lebih aman tanpa mengubah firmware (node pakai IP `<IP_SERVER>`,
> MQTT `:1883`, upload snapshot HTTP `:80`). **IP & port itu tak boleh ditutup
> dari node.** Semua langkah di bawah menjaga jalur firmware tetap hidup.

Jalankan di VPS dari folder `~/SiNila-BE`. Lakukan **berurutan** dan verifikasi tiap fase.

---

## Fase 1 — docker-compose + secrets (zero-risk)

1. Buat `.env` (sudah dibuat di repo; pastikan tersalin ke VPS). Isi minimal:
   `MQTT_USERNAME`, `MQTT_PASSWORD`, `JWT_SECRET`, `BACKEND_PUBLIC_URL`, `CORS_ORIGIN`.
2. Perubahan compose: port `3000` & `5432` tidak lagi publik, semua service
   `restart: unless-stopped`, log dirotasi. (Sudah ada di `docker-compose.yml`.)

> **PENTING — jangan unpublish 9001 dulu.** Frontend (`sinila/lib/ws.ts`) default
> konek `ws://<IP>:9001` LANGSUNG. Jadi `9001` tetap publik (diproteksi firewall geo
> + ACL read-only). Boleh di-unpublish HANYA setelah frontend dipindah ke
> `NEXT_PUBLIC_MQTT_WS_URL=wss://<domain>/mqtt` (jalur nginx) dan terverifikasi.
> Cek dulu nilai `NEXT_PUBLIC_MQTT_WS_URL` di deployment frontend saat ini.

> Jangan `up` dulu sampai Fase 2 selesai, karena `mosquitto.conf` baru butuh file
> `passwd`. Kerjakan Fase 2 lalu `up` sekali.

---

## Fase 2 — Broker: ACL + kredensial backend

**Urutan penting** (hindari mosquitto gagal start karena `passwd` belum ada):

1. Buat file `passwd` SEBELUM menerapkan config baru, pakai container sekali-pakai:
   ```bash
   docker run --rm -v "$PWD/docker/mosquitto/config:/cfg" eclipse-mosquitto:2.0 \
     mosquitto_passwd -c -b /cfg/passwd sinila_backend 'ISI_DENGAN_MQTT_PASSWORD_DARI_.env'
   ```
   (Password HARUS sama dengan `MQTT_PASSWORD` di `.env`.)
2. Pastikan `docker/mosquitto/config/mosquitto.conf` & `aclfile` sudah versi baru (ada di repo).
3. Naikkan ulang seluruh stack:
   ```bash
   docker compose down
   docker compose up -d --build
   docker compose logs -f backend mosquitto
   ```

**Verifikasi Fase 2:**
- Log backend: `[MQTT] Connected to broker` + `Subscribed to telemetry topics` (auth backend OK).
- Telemetri node1/2/3 tetap masuk (node anonim masih boleh publish telemetry).
- Uji negatif (dari mqtt-explorer): publish ke `sinila/node1/valve/command` → ditolak
  (log mosquitto: `ACL denied ...`).
- Uji positif: kirim command via dashboard/REST `/api/control` → valve/feed tetap jalan.

**Rollback Fase 2:** kembalikan `mosquitto.conf` lama (`listener 1883` + `allow_anonymous true`
tanpa `password_file`/`acl_file`) lalu `docker compose restart mosquitto`. Broker kembali
terbuka, node langsung normal.

---

## Fase 3 — Firewall geo (ufw + ipset)

```bash
sudo bash docker/firewall/setup-firewall.sh
```
Membatasi `:1883` ke Indonesia, `:80` ke Cloudflare+Indonesia, lewat chain `DOCKER-USER`
(karena Docker bypass UFW). SSH (22) tetap dibuka. Lihat catatan verifikasi/refresh/rollback
di akhir skrip.

> Telkomsel & Cloudflare bisa ganti prefix → jadwalkan refresh bulanan (cron di skrip).

---

## Fase 4 — Ganti domain (saat siap)

1. DNS domain baru → A record `<IP_SERVER>`, mode Cloudflare proxied (orange cloud),
   SSL CF tetap (origin HTTP). **Jangan ganti VPS/IP.**
2. Di `.env`: set `BACKEND_PUBLIC_URL=https://<api-baru>` dan `CORS_ORIGIN=https://<dashboard-baru>`.
   Lalu `docker compose up -d` (recreate backend).
3. Update config frontend: base URL API + `wss://<domain-baru>/mqtt`.
4. Domain lama boleh dipensiunkan (firmware pakai IP, tak terpengaruh).

**Verifikasi:** dashboard load data + gambar snapshot tampil (URL pakai domain baru).

---

## Fase 5 — Opsional (stabilitas jangka panjang)
- Mode produksi: build image, `node dist/server.js`, lepas mount `./src`, `NODE_ENV=production`.
- Backup harian `pg_dump` + arsip `uploads/`.
- Debounce penulisan `NodeStatus` (redam flapping node3).

---

## Ringkasan port setelah hardening
| Port | Status | Untuk |
|---|---|---|
| 80  | publik (CF + ID) | dashboard via Cloudflare, upload snapshot node |
| 1883 | publik (ID) | MQTT firmware (TCP) |
| 9001 | publik (ID) | MQTT WebSocket frontend (sampai pindah ke wss://domain/mqtt) |
| 22  | publik (SSH) | admin |
| 3000 / 5432 | **internal saja** | backend / postgres (via nginx/network) |

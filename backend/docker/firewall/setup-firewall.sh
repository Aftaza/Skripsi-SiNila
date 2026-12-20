#!/usr/bin/env bash
# =====================================================================
# SiNila VPS firewall — geo-restrict port Docker yang publik (1883 & 80)
# ke Indonesia (+ Cloudflare untuk :80). Jalankan sebagai root di VPS.
#
#   sudo bash docker/firewall/setup-firewall.sh
#
# CATATAN PENTING (gotcha Docker):
#   Docker mem-bypass UFW untuk port yang di-publish. Karena itu aturan
#   filter port kontainer HARUS di chain DOCKER-USER (bukan UFW INPUT).
#   UFW tetap dipakai untuk hardening host (mis. SSH).
#
# IP node = MiFi Telkomsel (CGNAT, IPv4, geo Indonesia) -> kita allow geo ID,
#   bukan IP tunggal, supaya tahan rotasi IP.
# =====================================================================
set -euo pipefail

ID_URL="https://www.ipdeny.com/ipblocks/data/aggregated/id-aggregated.zone"
CF_URL="https://www.cloudflare.com/ips-v4"

echo "[1/6] Install dependensi (ipset, iptables-persistent, netfilter-persistent, curl)..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y ipset iptables-persistent netfilter-persistent curl

echo "[2/6] Pastikan SSH (22) tetap diizinkan via UFW (jangan terkunci!)..."
if command -v ufw >/dev/null 2>&1; then
  ufw allow 22/tcp || true
  ufw --force enable || true
fi

echo "[3/6] Bangun ipset Indonesia (id_zone)..."
ipset create id_zone hash:net -exist
ipset flush id_zone
curl -fsSL "$ID_URL" | grep -E '^[0-9]' | while read -r net; do
  ipset add id_zone "$net" -exist
done
echo "    -> $(ipset list id_zone | grep -c '/') prefix ID dimuat."

echo "[4/6] Bangun ipset Cloudflare (cf_ips)..."
ipset create cf_ips hash:net -exist
ipset flush cf_ips
curl -fsSL "$CF_URL" | grep -E '^[0-9]' | while read -r net; do
  ipset add cf_ips "$net" -exist
done
echo "    -> $(ipset list cf_ips | grep -c '/') prefix Cloudflare dimuat."

echo "[5/6] Pasang aturan di chain DOCKER-USER (IPv4)..."
# Bersihkan aturan lama kita lalu susun ulang (idempoten).
iptables -F DOCKER-USER 2>/dev/null || true
# Izinkan koneksi yang sudah terjalin & traffic antar-kontainer.
iptables -A DOCKER-USER -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
iptables -A DOCKER-USER -s 172.16.0.0/12 -j RETURN
# Port 1883 (MQTT TCP, firmware) — hanya Indonesia.
iptables -A DOCKER-USER -p tcp --dport 1883 -m set --match-set id_zone src -j RETURN
iptables -A DOCKER-USER -p tcp --dport 1883 -j DROP
# Port 9001 (MQTT WebSocket, frontend konek langsung ke IP) — hanya Indonesia.
# (Bisa dihapus jika frontend sudah pindah ke wss://<domain>/mqtt via nginx.)
iptables -A DOCKER-USER -p tcp --dport 9001 -m set --match-set id_zone src -j RETURN
iptables -A DOCKER-USER -p tcp --dport 9001 -j DROP
# Port 80 (HTTP) — Cloudflare (dashboard) + Indonesia (upload snapshot node).
iptables -A DOCKER-USER -p tcp --dport 80 -m set --match-set cf_ips src -j RETURN
iptables -A DOCKER-USER -p tcp --dport 80 -m set --match-set id_zone src -j RETURN
iptables -A DOCKER-USER -p tcp --dport 80 -j DROP
# Sisanya kembali ke pemrosesan Docker normal.
iptables -A DOCKER-USER -j RETURN

# IPv6: node Telkomsel pakai IPv4 (CGNAT). Tutup 1883 di IPv6 agar tak jadi bypass.
# (Jika frontend pernah konek 1883 via IPv6, pastikan sudah pindah ke wss://domain/mqtt dulu.)
if command -v ip6tables >/dev/null 2>&1; then
  ip6tables -F DOCKER-USER 2>/dev/null || true
  ip6tables -A DOCKER-USER -m conntrack --ctstate ESTABLISHED,RELATED -j RETURN
  ip6tables -A DOCKER-USER -p tcp --dport 1883 -j DROP
  ip6tables -A DOCKER-USER -j RETURN
fi

echo "[6/6] Simpan agar bertahan setelah reboot..."
mkdir -p /etc/iptables
ipset save > /etc/ipset.conf
netfilter-persistent save || { iptables-save > /etc/iptables/rules.v4; ip6tables-save > /etc/iptables/rules.v6 2>/dev/null || true; }

cat <<'NOTE'

SELESAI.
Verifikasi:
  - Dari luar ID (mis. VPS lain): `nc -vz <IP_SERVER> 1883`  -> harus GAGAL/timeout.
  - Dari Telkomsel/ID: node tetap konek (cek log backend telemetri masuk).
  - `sudo iptables -L DOCKER-USER -n -v` untuk lihat hit counter DROP.

REFRESH daftar ID/CF (Telkomsel & Cloudflare bisa berubah) — jadwalkan bulanan:
  cron: 0 4 1 * *  root  bash /path/SiNila-BE/docker/firewall/setup-firewall.sh >> /var/log/sinila-fw.log 2>&1

ROLLBACK (buka lagi semua):
  sudo iptables -F DOCKER-USER && sudo ip6tables -F DOCKER-USER 2>/dev/null
  sudo iptables -A DOCKER-USER -j RETURN && sudo ip6tables -A DOCKER-USER -j RETURN 2>/dev/null
  sudo netfilter-persistent save
NOTE

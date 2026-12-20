#!/usr/bin/env bash
# F5-05: backend mati di tengah sesi pakan lalu hidup -> data riwayat tidak hilang.
# Jalankan dari sinila-be/: bash firmware/pengujian/uji-f5-05.sh [detik_mati=30]
# Mencatat jumlah baris sebelum/sesudah + nasib sesi yang terputus ke hasil/f5-05-*.csv.
set -euo pipefail
cd "$(dirname "$0")/../.."
DOWN_S=${1:-30}
OUT="firmware/pengujian/hasil/f5-05-backend-restart-$(date -u +%Y-%m-%dT%H-%M-%SZ).csv"
q() { docker compose exec -T db sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -Atc \"$1\""; }
counts() { q "select (select count(*) from feeding_sessions)||','||(select count(*) from feeding_logs)||','||(select count(*) from appetite_logs)||','||(select count(*) from snapshot_records)"; }
ts() { date -u +%Y-%m-%dT%H:%M:%S.%3NZ; }

UID_=$(q "select id from users order by created_at limit 1")
TOKEN=$(UID_="$UID_" node -e "require('dotenv').config();console.log(require('jsonwebtoken').sign({userId:process.env.UID_,email:'uji@meja',role:'operator'},process.env.JWT_SECRET,{expiresIn:'1h'}))")
api() { curl -s -X POST -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' "http://localhost/api$1" -d "${2:-{\}}"; }

echo "langkah,jam_utc,sesi,feeding_logs,appetite_logs,snapshot_records,catatan" > "$OUT"
echo "sebelum,$(ts),$(counts)," >> "$OUT"

SID=$(api /control/feeding-session/start '{"nodeId":"node2"}' | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.parse(s).data?.sessionId??''))")
[ -n "$SID" ] || { echo "Gagal memulai sesi"; exit 1; }
echo "sesi_mulai,$(ts),$(counts),session=$SID" >> "$OUT"
sleep 8   # dosis 1 terbit + telemetri node2 sempat masuk

echo "backend_stop,$(ts),$(counts)," >> "$OUT"
docker compose stop backend >/dev/null
sleep "$DOWN_S"
T_UP=$(date -u +%Y-%m-%dT%H:%M:%SZ)
docker compose start backend >/dev/null
for _ in $(seq 1 90); do
  docker compose logs backend --since "$T_UP" 2>&1 | grep -q 'API running' && break; sleep 2
done
sleep 5
echo "backend_hidup,$(ts),$(counts)," >> "$OUT"

ROW=$(q "select coalesce(stop_reason,'NULL')||' dose='||dose_count||' ended='||coalesce(ended_at::text,'NULL') from feeding_sessions where session_id='$SID'")
echo "sesi_terputus,$(ts),$(counts),$ROW" >> "$OUT"
docker compose logs backend --since "$T_UP" 2>&1 | grep -E 'Swept|orphan' | tail -1 | sed 's/^/log: /'
column -s, -t "$OUT"; echo "-> $OUT"

#!/bin/sh
# Slice systemd = budget VM cloud: 2 vCPU (CPUQuota 200%), 2 GB RAM, tanpa swap tambahan.
# Jalankan sekali (perlu root): sudo firmware/pengujian/slice-cloud.sh
set -e
cat > /etc/systemd/system/sinila-cloud.slice <<'UNIT'
[Slice]
CPUQuota=200%
MemoryMax=2G
MemorySwapMax=0
UNIT
systemctl daemon-reload
systemctl start sinila-cloud.slice
systemctl show sinila-cloud.slice -p CPUQuotaPerSecUSec -p MemoryMax

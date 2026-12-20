"use client";

import { useState, useEffect } from "react";
import { formatTime } from "@/lib/format";
import { api } from "@/lib/api";

// ─── CALIBRATION CONTROL ─────────────────────────────────────────────────────

export function CalibrationControl({ nodeId }: { nodeId: string }) {
  const [phV4,         setPhV4]         = useState(3.200);
  const [phV7,         setPhV7]         = useState(2.832);
  const [phV10,        setPhV10]        = useState(2.474);
  const [mq135R0,      setMq135R0]      = useState(85.0);
  const [mq135Rl,      setMq135Rl]      = useState(10.0);
  const [tinggiSensor, setTinggiSensor] = useState(120.0);
  const [mq135RegA,    setMq135RegA]    = useState(116.6020682);
  const [mq135RegB,    setMq135RegB]    = useState(-2.769034857);
  const [warmupMinutes, setWarmupMinutes] = useState(30);
  const [loading,   setLoading]   = useState(true);
  const [sending,   setSending]   = useState(false);
  const [lastSaved, setLastSaved] = useState<string | null>(null);

  useEffect(() => {
    api.calibration.get(nodeId)
      .then((res) => {
        const d = res.data;
        if (d) {
          setPhV4(d.ph_v4);
          setPhV7(d.ph_v7);
          setPhV10(d.ph_v10);
          setMq135R0(d.mq135_r0);
          setMq135Rl(d.mq135_rl);
          setTinggiSensor(d.tinggi_sensor);
          setMq135RegA(d.mq135_reg_a);
          setMq135RegB(d.mq135_reg_b);
          setWarmupMinutes(Math.round(d.mq135_warmup_ms / 60000));
          if (d.updated_at) setLastSaved(d.updated_at);
        }
      })
      .catch(() => {/* biarkan defaults jika backend tidak tersedia */})
      .finally(() => setLoading(false));
  }, [nodeId]);

  const handleApply = async () => {
    setSending(true);
    try {
      const res = await api.calibration.update(nodeId, {
        ph_v4:         phV4,
        ph_v7:         phV7,
        ph_v10:        phV10,
        mq135_r0:      mq135R0,
        mq135_rl:      mq135Rl,
        tinggi_sensor: tinggiSensor,
        mq135_reg_a:     mq135RegA,
        mq135_reg_b:     mq135RegB,
        mq135_warmup_ms: Math.round(warmupMinutes * 60_000),
      });
      if (res.data?.updated_at) setLastSaved(res.data.updated_at);
    } finally {
      setSending(false);
    }
  };

  if (loading) {
    return <p className="text-sm text-muted-foreground">Memuat kalibrasi...</p>;
  }

  return (
    <div className="space-y-3">
      {lastSaved && (
        <p className="text-xs text-muted-foreground">
          Terakhir diperbarui: {formatTime(lastSaved)}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 items-center">
        <label className="text-sm text-muted-foreground">
          Buffer pH 4 <span className="text-xs">(V)</span>
        </label>
        <input type="number" value={phV4} onChange={e => setPhV4(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={0} max={5} step={0.001} />

        <label className="text-sm text-muted-foreground">
          Buffer pH 7 <span className="text-xs">(V)</span>
        </label>
        <input type="number" value={phV7} onChange={e => setPhV7(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={0} max={5} step={0.001} />

        <label className="text-sm text-muted-foreground">
          Buffer pH 10 <span className="text-xs">(V)</span>
        </label>
        <input type="number" value={phV10} onChange={e => setPhV10(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={0} max={5} step={0.001} />

        <label className="text-sm text-muted-foreground">
          MQ135 R0 <span className="text-xs">(udara bersih)</span>
        </label>
        <input type="number" value={mq135R0} onChange={e => setMq135R0(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={1} max={500} step={0.1} />

        <label className="text-sm text-muted-foreground">
          MQ135 RL <span className="text-xs">(kΩ)</span>
        </label>
        <input type="number" value={mq135Rl} onChange={e => setMq135Rl(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={0.1} max={100} step={0.1} />

        <label className="text-sm text-muted-foreground">
          Tinggi Sensor <span className="text-xs">(cm)</span>
        </label>
        <input type="number" value={tinggiSensor} onChange={e => setTinggiSensor(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={10} max={300} step={1} />

        <label className="text-sm text-muted-foreground">
          MQ135 Regresi A <span className="text-xs">(NH3)</span>
        </label>
        <input type="number" value={mq135RegA} onChange={e => setMq135RegA(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={0.0001} max={10000} step={0.0001} />

        <label className="text-sm text-muted-foreground">
          MQ135 Regresi B <span className="text-xs">(NH3, negatif)</span>
        </label>
        <input type="number" value={mq135RegB} onChange={e => setMq135RegB(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={-100} max={-0.0001} step={0.0001} />

        <label className="text-sm text-muted-foreground">
          Warmup MQ135 <span className="text-xs">(menit)</span>
        </label>
        <input type="number" value={warmupMinutes} onChange={e => setWarmupMinutes(Number(e.target.value))}
          className="w-28 rounded border px-2 py-1 text-sm" min={0} max={120} step={1} />
      </div>

      <p className="text-xs text-amber-600 dark:text-amber-400">
        Kalibrasi ulang dengan larutan buffer sebelum mengubah nilai ini. Variabel regresi A/B memengaruhi konversi rasio Rs/R0 menjadi NH3 (ppm); B harus bernilai negatif.
      </p>

      <button
        onClick={handleApply}
        disabled={sending}
        className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 cursor-pointer py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
      >
        {sending ? 'Mengirim...' : 'Terapkan Kalibrasi ke Firmware'}
      </button>
    </div>
  );
}

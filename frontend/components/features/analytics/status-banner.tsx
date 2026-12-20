// Banner status FCR — backend mengembalikan fcr:null + status non-'ok' saat perhitungan
// tidak bisa dipercaya. Selalu jelaskan alasannya + beri jalan keluar, jangan cuma spinner.

import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import type { FcrStatus } from "@/types/fcr";

const STATUS_COPY: Record<Exclude<FcrStatus, "ok">, { tone: "red" | "amber"; title: string; body: string; linkHref?: string; linkLabel?: string }> = {
  no_calibration: {
    tone: "red",
    title: "Dispenser belum dikalibrasi",
    body: "Semua perhitungan gram nonaktif sampai kalibrasi tersimpan.",
    linkHref: "/settings",
    linkLabel: "Buka Pengaturan > Kalibrasi",
  },
  insufficient_samples: {
    tone: "amber",
    title: "Sampling bobot belum cukup",
    body: "Butuh minimal 2 sampling bobot untuk menghitung FCR. Tambahkan lewat form sampling di bawah.",
  },
  no_growth: {
    tone: "amber",
    title: "Belum ada pertambahan biomassa",
    body: "FCR tampil \"—\" sampai tercatat pertambahan bobot antar sampling.",
  },
};

export function StatusBanner({ status }: { status: FcrStatus }) {
  if (status === "ok") return null;
  const copy = STATUS_COPY[status];
  const isRed = copy.tone === "red";
  return (
    <div className={`flex items-start gap-3 rounded-lg p-3 border ${
      isRed
        ? "bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800"
        : "bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800"
    }`}>
      <AlertTriangle className={`h-4 w-4 mt-0.5 shrink-0 ${isRed ? "text-red-500" : "text-amber-500 dark:text-amber-400"}`} />
      <div>
        <p className={`text-sm font-medium ${isRed ? "text-red-800 dark:text-red-300" : "text-amber-800 dark:text-amber-300"}`}>
          {copy.title}
        </p>
        <p className={`text-xs mt-0.5 ${isRed ? "text-red-700 dark:text-red-400" : "text-amber-700 dark:text-amber-400"}`}>
          {copy.body}
        </p>
        {copy.linkHref && (
          <Link href={copy.linkHref} className="text-xs font-medium underline mt-1 inline-block text-current">
            {copy.linkLabel}
          </Link>
        )}
      </div>
    </div>
  );
}

"use client";

import {
  Droplets,
  UtensilsCrossed,
  Camera,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui";
import { Badge } from "@/components/ui/badge";
import { formatRelativeTime } from "@/lib/format";
import type { NodeInfo } from "@/types/node";
import type { WaterQualityReading, FeedingLog, AppetiteLog } from "@/types/sensor";
import { cn } from "@/lib/utils";

const ICONS: Record<number, React.ElementType> = {
  1: Droplets,
  2: UtensilsCrossed,
  3: Camera,
};

const APPETITE_LABEL: Record<string, string> = {
  TINGGI: "Tinggi",
  SEDANG: "Sedang",
  RENDAH: "Rendah",
};

interface NodeStatusCardProps {
  node: NodeInfo;
  waterQuality: WaterQualityReading | null;
  feeding: FeedingLog | null;
  appetite: AppetiteLog | null;
}

export function NodeStatusCard({ node, waterQuality, feeding, appetite }: NodeStatusCardProps) {
  const Icon = ICONS[node.id];

  const getKeyMetric = () => {
    switch (node.id) {
      case 1:
        if (!waterQuality) return { label: "pH", value: "--" };
        return { label: "pH", value: waterQuality?.phValue != null ? waterQuality.phValue.toFixed(1) : "--" };
      case 2:
        if (!feeding) return { label: "Pakan", value: "--" };
        return { label: "Pakan", value: feeding.feedLevel != null ? `${feeding.feedLevel.toFixed(0)}%` : "--" };
      case 3:
        if (!appetite) return { label: "Nafsu Makan", value: "--" };
        return { label: "Nafsu Makan", value: APPETITE_LABEL[appetite.score] ?? appetite.score };
      default:
        return { label: "", value: "--" };
    }
  };

  const metric = getKeyMetric();

  return (
    <Card className="group relative overflow-hidden">
      <div
        className={cn(
          "absolute top-0 left-0 right-0 h-1 transition-all",
          node.status === "online"
            ? "bg-gradient-to-r from-primary-500 to-accent-500"
            : "bg-slate-300 dark:bg-slate-600"
        )}
      />

      <CardContent className="pt-6">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                "flex h-11 w-11 items-center justify-center rounded-xl transition-colors",
                node.status === "online"
                  ? "bg-primary-100 text-primary-600 dark:bg-primary-900/40 dark:text-primary-400"
                  : "bg-slate-100 text-slate-400 dark:bg-slate-700 dark:text-slate-500"
              )}
            >
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-text-primary dark:text-slate-100">
                {node.name}
              </h3>
              <p className="text-xs text-text-muted dark:text-slate-400">
                Node {node.id}
              </p>
            </div>
          </div>

          <Badge
            variant={node.status === "online" ? "online" : "offline"}
            dot
          >
            {node.status === "online" ? "Online" : "Offline"}
          </Badge>
        </div>

        <div className="mt-4 flex items-end justify-between">
          <div>
            <p className="text-xs text-text-muted dark:text-slate-400 uppercase tracking-wide">
              {metric.label}
            </p>
            <p className="text-2xl font-bold text-text-primary dark:text-white font-mono tracking-tight">
              {metric.value}
            </p>
          </div>

          {node.lastSeen && (
            <p className="text-[11px] text-text-muted dark:text-slate-500">
              {formatRelativeTime(node.lastSeen)}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

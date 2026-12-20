"use client";

import { useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Card, CardContent, CardHeader, CardTitle, Badge } from "@/components/ui";
import { useNodeStatus } from "@/hooks/use-node-status";
import { useNodeStore } from "@/stores/node-store";
import { useNotificationStore } from "@/stores/notification-store";
import { formatRelativeTime, formatTime } from "@/lib/format";
import {
  Droplets, UtensilsCrossed, Camera, Cpu, Wifi, WifiOff,
  Server, Activity, AlertTriangle, AlertCircle, Info,
} from "lucide-react";
import { cn } from "@/lib/utils";

/* ─── Types ─────────────────────────────────────────── */
type TabId = "health" | "node";

const NODE_ICONS: Record<number, React.ElementType> = {
  1: Droplets, 2: UtensilsCrossed, 3: Camera,
};
const SEVERITY_ICONS = {
  info: Info, warning: AlertTriangle, critical: AlertCircle,
};

/* ─── Sub-components ─────────────────────────────────── */
function TabButton({
  active, onClick, children,
}: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "relative px-5 py-2.5 text-sm font-medium transition-all rounded-lg",
        active
          ? "bg-primary-600 text-white shadow-sm"
          : "text-text-muted dark:text-slate-400 hover:text-text-primary dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
      )}
    >
      {children}
    </button>
  );
}

/* ─── Tab: Kesehatan Sistem ──────────────────────────── */
function SystemHealthTab() {
  const nodes = useNodeStatus();
  const alerts = useNotificationStore((s) => s.alerts);

  return (
    <div className="space-y-6">
      {/* Node Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {nodes.map((node) => {
          const Icon = NODE_ICONS[node.id];
          const isOnline = node.status === "online";
          return (
            <Card key={node.id}>
              <CardContent className="pt-6">
                <div className="flex items-start justify-between mb-4">
                  <div className="flex items-center gap-3">
                    <div className={cn(
                      "flex h-11 w-11 items-center justify-center rounded-xl",
                      isOnline
                        ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400"
                        : "bg-slate-100 text-slate-400 dark:bg-slate-700"
                    )}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-text-primary dark:text-slate-100">Node {node.id}</h3>
                      <p className="text-xs text-text-muted">{node.name}</p>
                    </div>
                  </div>
                  <Badge variant={isOnline ? "online" : "offline"} dot>
                    {isOnline ? "Online" : "Offline"}
                  </Badge>
                </div>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-text-muted dark:text-slate-400 flex items-center gap-1.5">
                      {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
                      Konektivitas
                    </span>
                    <span className={cn("font-medium", isOnline ? "text-emerald-600 dark:text-emerald-400" : "text-red-500")}>
                      {isOnline ? "Stabil" : "Terputus"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-muted dark:text-slate-400 flex items-center gap-1.5">
                      <Cpu className="h-3.5 w-3.5" /> MCU
                    </span>
                    <span className="text-text-secondary dark:text-slate-300 font-mono text-xs">
                      ESP32{node.id === 3 ? "-CAM" : "-devkit-v1"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-text-muted dark:text-slate-400 flex items-center gap-1.5">
                      <Activity className="h-3.5 w-3.5" /> Terakhir Dilihat
                    </span>
                    <span className="text-text-secondary dark:text-slate-300 text-xs">
                      {node.lastSeen ? formatRelativeTime(node.lastSeen) : "Belum pernah"}
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* MQTT Broker */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Server className="h-4 w-4 text-text-muted" /> MQTT Broker
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { val: "3/3", label: "Node Terhubung", cls: "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400" },
              { val: "~3s", label: "Interval Publish", cls: "bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400" },
              { val: "Mosquitto", label: "Tipe Broker", cls: "bg-slate-50 dark:bg-slate-800 text-text-primary dark:text-slate-200" },
              { val: "QoS 1", label: "Kualitas Layanan", cls: "bg-slate-50 dark:bg-slate-800 text-text-primary dark:text-slate-200" },
            ].map(({ val, label, cls }) => (
              <div key={label} className={cn("rounded-lg p-4 text-center", cls.split(" ")[0], cls.split(" ")[1])}>
                <p className={cn("text-2xl font-bold font-mono", cls.split(" ").slice(2).join(" "))}>{val}</p>
                <p className="text-xs text-text-muted mt-1">{label}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Log Kejadian */}
      <Card>
        <CardHeader><CardTitle>Log Kejadian</CardTitle></CardHeader>
        <CardContent>
          {alerts.length === 0 ? (
            <p className="text-sm text-text-muted text-center py-8">Belum ada kejadian yang dicatat</p>
          ) : (
            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface dark:bg-slate-800">
                  <tr className="border-b border-border dark:border-slate-700">
                    {["Waktu", "Tingkat", "Pesan"].map((h) => (
                      <th key={h} className="text-left py-2 px-3 text-xs font-medium text-text-muted uppercase">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {alerts.map((event) => {
                    const Icon = SEVERITY_ICONS[event.severity as keyof typeof SEVERITY_ICONS];
                    return (
                      <tr key={event.id} className="border-b border-border/50 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                        <td className="py-2.5 px-3 font-mono text-xs text-text-secondary dark:text-slate-300 whitespace-nowrap">
                          {formatTime(event.timestamp)}
                        </td>
                        <td className="py-2.5 px-3">
                          <Badge
                            variant={event.severity === "critical" ? "critical" : event.severity === "warning" ? "warning" : "primary"}
                            dot
                          >
                            <Icon className="h-3 w-3" />{event.severity}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-3 text-text-primary dark:text-slate-200">{event.message}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/* ─── Tab: Info Node ─────────────────────────────────── */
function InfoNodeTab() {
  const nodes = useNodeStore((s) => s.nodes);
  const labels: Record<1 | 2 | 3, string> = {
    1: 'Node 1 — Kualitas Air',
    2: 'Node 2 — Auto Feeder',
    3: 'Node 3 — Vision',
  };
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {([1, 2, 3] as (1 | 2 | 3)[]).map((id) => (
        <Card key={id} className="p-4">
          <h3 className="font-semibold mb-2">{labels[id]}</h3>
          <div className="space-y-1 text-sm">
            <p>MCU: <span className="font-mono">ESP32</span></p>
            <p>Firmware: <span className="text-slate-400">–</span></p>
            <p className="text-xs text-slate-500">
              Terakhir: {nodes[id].lastSeen ? new Date(nodes[id].lastSeen).toLocaleString('id-ID') : '–'}
            </p>
            <Badge className={nodes[id].status === 'online' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}>
              {nodes[id].status === 'online' ? 'Online' : 'Offline'}
            </Badge>
          </div>
          <p className="text-xs text-slate-400 mt-3 border-t pt-2">Pembaruan firmware dilakukan manual via USB.</p>
        </Card>
      ))}
    </div>
  );
}

/* ─── Page ───────────────────────────────────────────── */
export default function SystemPage() {
  const [activeTab, setActiveTab] = useState<TabId>("health");

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Kesehatan Sistem"
        description="Pantau kesehatan node, diagnostik, dan status koneksi"
      />

      {/* Tab Bar */}
      <div className="flex items-center gap-1 mb-6 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/60 w-fit">
        <TabButton active={activeTab === "health"} onClick={() => setActiveTab("health")}>
          <span className="flex items-center gap-2">
            <Server className="h-4 w-4" />
            Kesehatan Sistem
          </span>
        </TabButton>
        <TabButton active={activeTab === "node"} onClick={() => setActiveTab("node")}>
          <span className="flex items-center gap-2">
            <Cpu className="h-4 w-4" />
            Info Node
          </span>
        </TabButton>
      </div>

      {/* Tab Content */}
      {activeTab === "health" ? <SystemHealthTab /> : <InfoNodeTab />}
    </div>
  );
}

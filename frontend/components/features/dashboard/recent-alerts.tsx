"use client";

import { AlertTriangle, AlertCircle, Info, Bell } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import { useNotificationStore } from "@/stores/notification-store";
import { formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const SEVERITY_CONFIG = {
  info: {
    icon: Info,
    bg: "bg-blue-50 dark:bg-blue-900/20",
    text: "text-blue-600 dark:text-blue-400",
    border: "border-l-blue-500",
  },
  warning: {
    icon: AlertTriangle,
    bg: "bg-amber-50 dark:bg-amber-900/20",
    text: "text-amber-600 dark:text-amber-400",
    border: "border-l-amber-500",
  },
  critical: {
    icon: AlertCircle,
    bg: "bg-red-50 dark:bg-red-900/20",
    text: "text-red-600 dark:text-red-400",
    border: "border-l-red-500",
  },
};

export function RecentAlerts() {
  const alerts = useNotificationStore((s) => s.alerts);
  const displayAlerts = alerts.slice(0, 8);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-text-muted" />
            Recent Alerts
          </CardTitle>
          {alerts.length > 0 && (
            <span className="text-xs text-text-muted dark:text-slate-400">
              {alerts.length} total
            </span>
          )}
        </div>
      </CardHeader>
      <CardContent>
        {displayAlerts.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-text-muted">
            <Bell className="h-8 w-8 mb-2 opacity-40" />
            <p className="text-sm">No recent alerts</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {displayAlerts.map((alert) => {
              const config = SEVERITY_CONFIG[alert.severity as keyof typeof SEVERITY_CONFIG];
              const Icon = config.icon;

              return (
                <div
                  key={alert.id}
                  className={cn(
                    "flex items-start gap-3 rounded-lg border-l-4 p-3 transition-colors",
                    config.bg,
                    config.border
                  )}
                >
                  <Icon className={cn("h-4 w-4 mt-0.5 shrink-0", config.text)} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-text-primary dark:text-slate-200 leading-snug">
                      {alert.message}
                    </p>
                    <p className="text-[11px] text-text-muted dark:text-slate-500 mt-0.5">
                      {formatRelativeTime(alert.timestamp)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

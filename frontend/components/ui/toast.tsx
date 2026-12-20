"use client";

import * as React from "react";
import { X, CheckCircle, AlertTriangle, AlertCircle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

/* ─── Toast Types ───────────────────────────────────────────────────── */
export type ToastVariant = "success" | "warning" | "error" | "info";

export interface Toast {
  id: string;
  title: string;
  description?: string;
  variant: ToastVariant;
  duration?: number;
}

const TOAST_ICONS: Record<ToastVariant, React.ReactNode> = {
  success: <CheckCircle className="h-5 w-5 text-success" />,
  warning: <AlertTriangle className="h-5 w-5 text-warning" />,
  error: <AlertCircle className="h-5 w-5 text-danger" />,
  info: <Info className="h-5 w-5 text-info" />,
};

const TOAST_STYLES: Record<ToastVariant, string> = {
  success: "border-l-success",
  warning: "border-l-warning",
  error: "border-l-danger",
  info: "border-l-info",
};

/* ─── Toast Item ────────────────────────────────────────────────────── */
function ToastItem({
  toast,
  onDismiss,
}: {
  toast: Toast;
  onDismiss: (id: string) => void;
}) {
  React.useEffect(() => {
    const timer = setTimeout(() => {
      onDismiss(toast.id);
    }, toast.duration || 5000);

    return () => clearTimeout(timer);
  }, [toast.id, toast.duration, onDismiss]);

  return (
    <div
      role="alert"
      className={cn(
        "flex items-start gap-3 rounded-lg border border-border border-l-4 bg-surface p-4 shadow-lg animate-slide-in-right",
        "dark:bg-slate-800 dark:border-slate-700",
        TOAST_STYLES[toast.variant]
      )}
    >
      <div className="shrink-0 mt-0.5">{TOAST_ICONS[toast.variant]}</div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-text-primary dark:text-slate-100">
          {toast.title}
        </p>
        {toast.description && (
          <p className="mt-1 text-xs text-text-muted dark:text-slate-400">
            {toast.description}
          </p>
        )}
      </div>
      <button
        onClick={() => onDismiss(toast.id)}
        className="shrink-0 text-text-muted hover:text-text-primary transition-colors"
        aria-label="Dismiss notification"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

/* ─── Toast Container ───────────────────────────────────────────────── */
function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 w-full max-w-sm"
      aria-live="polite"
      aria-label="Notifications"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

export { ToastItem, ToastContainer };

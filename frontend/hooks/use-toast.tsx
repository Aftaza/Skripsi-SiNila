"use client";

import * as React from "react";
import type { Toast, ToastVariant } from "@/components/ui/toast";

let toastCount = 0;

interface ToastStore {
  toasts: Toast[];
  addToast: (toast: Omit<Toast, "id">) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = React.createContext<ToastStore | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<Toast[]>([]);

  const addToast = React.useCallback((toast: Omit<Toast, "id">) => {
    const id = `toast-${++toastCount}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
  }, []);

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, addToast, dismissToast }}>
      {children}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = React.useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within ToastProvider");

  const toast = React.useCallback(
    (variant: ToastVariant, title: string, description?: string) => {
      context.addToast({ variant, title, description });
    },
    [context]
  );

  return {
    toasts: context.toasts,
    dismissToast: context.dismissToast,
    toast,
    success: (title: string, desc?: string) => toast("success", title, desc),
    warning: (title: string, desc?: string) => toast("warning", title, desc),
    error: (title: string, desc?: string) => toast("error", title, desc),
    info: (title: string, desc?: string) => toast("info", title, desc),
  };
}

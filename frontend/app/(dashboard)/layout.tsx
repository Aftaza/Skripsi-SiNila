"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Sidebar } from "@/components/layout/sidebar";
import { TopBar } from "@/components/layout/top-bar";
import { MobileNav } from "@/components/layout/mobile-nav";
import { ToastContainer } from "@/components/ui/toast";
import { ToastProvider, useToast } from "@/hooks/use-toast";
import { useAuthStore } from "@/stores/auth-store";
import { connect, disconnect, onConnectionModeChange, type ConnectionMode } from "@/lib/ws";
import { cn } from "@/lib/utils";

function getAuthToken(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)sinila_auth_token=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : null;
}

function DashboardLayoutInner({ children }: { children: React.ReactNode }) {
  const { user, token, initializeAuth } = useAuthStore();
  const { toasts, dismissToast } = useToast();
  const router = useRouter();

  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);
  const [isDark, setIsDark] = React.useState(false);
  const [connMode, setConnMode] = React.useState<ConnectionMode>('connecting');
  const [isRedirecting, setIsRedirecting] = React.useState(false);
  const [isInitialized, setIsInitialized] = React.useState(false);

  // Read token from cookie
  const cookieToken = React.useMemo(() => getAuthToken(), []);

  // Initialize Zustand store from cookie
  React.useEffect(() => {
    initializeAuth();
    setIsInitialized(true);
  }, [initializeAuth]);

  // Redirect if no token after initialization
  React.useEffect(() => {
    if (isInitialized && !token && !isRedirecting) {
      setIsRedirecting(true);
      window.location.replace('/login');
    }
  }, [isInitialized, token, isRedirecting]);

  React.useEffect(() => {
    const stored = localStorage.getItem("sinila_theme");
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const shouldBeDark = stored === "dark" || (!stored && prefersDark);
    setIsDark(shouldBeDark);
    document.documentElement.classList.toggle("dark", shouldBeDark);
  }, []);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    localStorage.setItem("sinila_theme", next ? "dark" : "light");
    document.documentElement.classList.toggle("dark", next);
  };

  React.useEffect(() => {
    if (!cookieToken) return;
    connect();
    const unsub = onConnectionModeChange(setConnMode);
    return () => {
      unsub();
      disconnect();
    };
  }, [cookieToken]);

  // Show loading while initializing or if we have no token and are redirecting
  if (!isInitialized || !token) {
    return (
      <div className="flex h-screen items-center justify-center bg-page dark:bg-slate-900">
        <div className="flex flex-col items-center gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary-200 border-t-primary-600" />
          <p className="text-sm text-text-muted">Memuat...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-page dark:bg-slate-900">
      {/* Desktop Sidebar */}
      <div className="hidden lg:block">
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggle={() => setSidebarCollapsed(!sidebarCollapsed)}
        />
      </div>

      {/* Mobile Nav */}
      <div className="lg:hidden">
        <MobileNav />
      </div>

      {/* Top Bar */}
      <TopBar
        sidebarCollapsed={sidebarCollapsed}
        wsConnected={connMode === 'ws' || connMode === 'polling'}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        onLogout={() => useAuthStore.getState().clearAuth()}
        userName={user?.email}
      />

      {/* Main Content */}
      <main
        className={cn(
          "pt-16 min-h-screen transition-all duration-300",
          sidebarCollapsed ? "lg:ml-16" : "lg:ml-64"
        )}
      >
        <div className="p-6">{children}</div>
      </main>

      {/* Toast Notifications */}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ToastProvider>
      <DashboardLayoutInner>{children}</DashboardLayoutInner>
    </ToastProvider>
  );
}

"use client";

import { Moon, Sun, Wifi, WifiOff, LogOut, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface TopBarProps {
  sidebarCollapsed: boolean;
  wsConnected: boolean;
  isDark: boolean;
  onToggleTheme: () => void;
  onLogout: () => void;
  userName?: string;
}

export function TopBar({
  sidebarCollapsed,
  wsConnected,
  isDark,
  onToggleTheme,
  onLogout,
  userName = "Operator",
}: TopBarProps) {
  return (
    <header
      className={cn(
        "fixed top-0 right-0 z-30 flex h-16 items-center justify-between border-b border-border bg-surface/80 backdrop-blur-xl px-6 transition-all duration-300",
        "dark:bg-slate-900/80 dark:border-slate-800",
        sidebarCollapsed ? "left-16" : "left-64"
      )}
    >
      {/* Left: Title area (can be dynamic) */}
      <div className="flex items-center gap-3">
        {/* Placeholder for page-specific breadcrumb / title */}
      </div>

      {/* Right: Actions */}
      <div className="flex items-center gap-2">
        {/* WebSocket Connection Status */}
        <div
          className={cn(
            "flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-medium",
            wsConnected
              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"
              : "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
          )}
          role="status"
          aria-label={wsConnected ? "Connected to server" : "Disconnected from server"}
        >
          {wsConnected ? (
            <>
              <Wifi className="h-3.5 w-3.5" />
              <span>Connected</span>
            </>
          ) : (
            <>
              <WifiOff className="h-3.5 w-3.5" />
              <span>Disconnected</span>
            </>
          )}
        </div>

        {/* Theme Toggle */}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onToggleTheme}
          aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
        >
          {isDark ? (
            <Sun className="h-4 w-4 text-amber-400" />
          ) : (
            <Moon className="h-4 w-4" />
          )}
        </Button>

        {/* User Info & Logout */}
        <div className="flex items-center gap-2 ml-2 pl-2 border-l border-border dark:border-slate-700">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-100 dark:bg-primary-900/40">
              <User className="h-4 w-4 text-primary-600 dark:text-primary-400" />
            </div>
            <span className="text-sm font-medium text-text-primary dark:text-slate-200 hidden sm:block">
              {userName}
            </span>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onLogout}
            aria-label="Logout"
          >
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </header>
  );
}

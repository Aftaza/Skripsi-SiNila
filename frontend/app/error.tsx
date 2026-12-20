"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw, Home } from "lucide-react";

interface ErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function GlobalError({ error, reset }: ErrorProps) {
  useEffect(() => {
    // Log to error reporting service in production
    console.error("[SiNila Error Boundary]", error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-page dark:bg-slate-900 px-4">
      {/* Background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 -right-40 h-80 w-80 rounded-full bg-red-200/20 dark:bg-red-900/10 blur-3xl" />
        <div className="absolute -bottom-40 -left-40 h-80 w-80 rounded-full bg-orange-200/20 dark:bg-orange-900/10 blur-3xl" />
      </div>

      <div className="relative z-10 flex flex-col items-center text-center max-w-lg">
        {/* Icon */}
        <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-3xl bg-linear-to-br from-red-500 to-orange-500 shadow-2xl shadow-red-500/30">
          <AlertTriangle className="h-12 w-12 text-white" />
        </div>

        {/* Error Code */}
        <p className="text-8xl font-black tracking-tighter text-red-500 dark:text-red-400 leading-none">
          500
        </p>

        {/* Title */}
        <h1 className="mt-4 text-2xl font-bold text-text-primary dark:text-slate-100">
          Something Went Wrong
        </h1>

        {/* Description */}
        <p className="mt-3 text-sm text-text-muted dark:text-slate-400 leading-relaxed">
          An unexpected error occurred in the dashboard. The monitoring data
          may be unaffected — please try refreshing the page.
        </p>

        {/* Error Detail (dev only) */}
        {process.env.NODE_ENV === "development" && error.message && (
          <div className="mt-4 w-full rounded-xl border border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-900/20 p-4 text-left">
            <p className="text-xs font-mono text-red-700 dark:text-red-400 break-all">
              {error.message}
            </p>
            {error.digest && (
              <p className="mt-1 text-[10px] text-red-500 dark:text-red-500">
                Digest: {error.digest}
              </p>
            )}
          </div>
        )}

        {/* Actions */}
        <div className="mt-8 flex flex-col sm:flex-row items-center gap-3">
          <button
            onClick={reset}
            className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-red-700 transition-colors shadow-sm"
          >
            <RefreshCw className="h-4 w-4" />
            Try Again
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-5 py-2.5 text-sm font-medium text-text-secondary hover:bg-slate-50 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors"
          >
            <Home className="h-4 w-4" />
            Back to Dashboard
          </Link>
        </div>

        {/* Footer note */}
        <p className="mt-10 text-xs text-text-muted dark:text-slate-500">
          SiNila IoT Dashboard &bull; Node-based Biofloc Monitoring
        </p>
      </div>
    </div>
  );
}

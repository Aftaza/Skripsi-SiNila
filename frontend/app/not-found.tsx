"use client"

import Link from "next/link";
import { Fish, Home, ArrowLeft } from "lucide-react";
import { useRouter } from "next/navigation";

export default function NotFound() {
  const router = useRouter();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-page dark:bg-slate-900 px-4">
      {/* Animated background blobs */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 -left-40 h-80 w-80 rounded-full bg-primary-200/30 dark:bg-primary-900/20 blur-3xl" />
        <div className="absolute -bottom-40 -right-40 h-80 w-80 rounded-full bg-accent-200/30 dark:bg-accent-900/20 blur-3xl" />
      </div>

      <div className="relative z-10 flex flex-col items-center text-center max-w-md">
        {/* Icon */}
        <div className="mb-6 flex h-24 w-24 items-center justify-center rounded-3xl bg-linear-to-br from-primary-500 to-accent-500 shadow-2xl shadow-primary-500/30">
          <Fish className="h-12 w-12 text-white" />
        </div>

        {/* Error Code */}
        <p className="text-8xl font-black tracking-tighter text-primary-600 dark:text-primary-400 leading-none">
          404
        </p>

        {/* Title */}
        <h1 className="mt-4 text-2xl font-bold text-text-primary dark:text-slate-100">
          Page Not Found
        </h1>

        {/* Description */}
        <p className="mt-3 text-sm text-text-muted dark:text-slate-400 leading-relaxed">
          Looks like this page swam away. The route you&apos;re looking for
          doesn&apos;t exist or has been moved.
        </p>

        {/* Actions */}
        <div className="mt-8 flex flex-col sm:flex-row items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-xl bg-primary-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-primary-700 transition-colors shadow-sm"
          >
            <Home className="h-4 w-4" />
            Back to Dashboard
          </Link>
          <Link
            href=""
            onClick={() => router.back()}
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-5 py-2.5 text-sm font-medium text-text-secondary hover:bg-slate-50 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Go Back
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

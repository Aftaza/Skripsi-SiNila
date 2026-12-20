import { Fish, Waves } from "lucide-react";
import { LoginForm } from "@/components/features/auth/login-form";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Login — SiNila Dashboard",
  description: "Sign in to access the SiNila IoT monitoring dashboard for your biofloc fish pond.",
};

export default function LoginPage() {
  return (
    <div className="w-full max-w-md animate-fade-in-up">
      {/* Branding */}
      <div className="mb-8 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-500 to-accent-600 shadow-lg shadow-primary-500/25">
          <Fish className="h-8 w-8 text-white" />
        </div>
        <h1 className="text-3xl font-bold tracking-tight text-text-primary dark:text-white">
          SiNila
        </h1>
        <p className="mt-1 text-sm text-text-muted dark:text-slate-400">
          Smart Biofloc Pond Monitoring & Automation
        </p>
      </div>

      {/* Login Card */}
      <div className="rounded-2xl border border-border bg-surface p-8 shadow-xl dark:bg-slate-800 dark:border-slate-700">
        <div className="mb-6">
          <h2 className="text-xl font-semibold text-text-primary dark:text-slate-100">
            Welcome back
          </h2>
          <p className="mt-1 text-sm text-text-muted dark:text-slate-400">
            Sign in to your dashboard
          </p>
        </div>

        <LoginForm />

        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-text-muted dark:text-slate-500">
          <Waves className="h-3.5 w-3.5" />
          <span>Biofloc Monitoring System</span>
        </div>
      </div>
    </div>
  );
}

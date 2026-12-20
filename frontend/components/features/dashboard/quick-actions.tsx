"use client";

import { UtensilsCrossed, Camera, Droplets, Zap } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, Button } from "@/components/ui";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

interface QuickActionProps {
  icon: React.ElementType;
  label: string;
  description: string;
  onClick: () => void;
  variant?: "primary" | "secondary";
  disabled?: boolean;
}

function QuickActionButton({ icon: Icon, label, description, onClick, variant = "secondary", disabled }: QuickActionProps) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex items-center gap-3 w-full rounded-xl p-4 text-left transition-all",
        "hover:shadow-md active:scale-[0.98]",
        variant === "primary"
          ? "bg-primary-50 hover:bg-primary-100 dark:bg-primary-900/20 dark:hover:bg-primary-900/30"
          : "bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700",
        disabled && "opacity-50 cursor-not-allowed"
      )}
    >
      <div className={cn(
        "flex h-10 w-10 items-center justify-center rounded-lg shrink-0",
        variant === "primary"
          ? "bg-primary-100 text-primary-600 dark:bg-primary-800 dark:text-primary-400"
          : "bg-slate-200 text-slate-600 dark:bg-slate-600 dark:text-slate-300"
      )}>
        <Icon className="h-5 w-5" />
      </div>
      <div>
        <p className="text-sm font-medium text-text-primary dark:text-slate-200">{label}</p>
        <p className="text-xs text-text-muted dark:text-slate-400">{description}</p>
      </div>
    </button>
  );
}

export function QuickActions() {
  const [confirmAction, setConfirmAction] = useState<string | null>(null);
  const { success, info } = useToast();

  const handleAction = (action: string) => {
    setConfirmAction(null);
    switch (action) {
      case "feed":
        success("Manual Feed", "Feed command sent to Node 2");
        break;
      case "snapshot":
        info("Snapshot Requested", "Waiting for image from Node 3...");
        break;
      case "drain":
        success("Drain Started", "Drain valve opened on Node 1");
        break;
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-text-muted" />
          Quick Actions
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-2">
          <QuickActionButton
            icon={UtensilsCrossed}
            label="Manual Feed"
            description="Dispense feed immediately"
            onClick={() => setConfirmAction("feed")}
            variant="primary"
          />
          <QuickActionButton
            icon={Camera}
            label="Request Snapshot"
            description="Capture pond image now"
            onClick={() => setConfirmAction("snapshot")}
          />
          <QuickActionButton
            icon={Droplets}
            label="Manual Drain"
            description="Open drain valve"
            onClick={() => setConfirmAction("drain")}
          />
        </div>
      </CardContent>

      {/* Confirmation Dialog */}
      <Dialog open={!!confirmAction} onOpenChange={() => setConfirmAction(null)}>
        <DialogContent
          title={`Confirm ${confirmAction === "feed" ? "Manual Feed" : confirmAction === "snapshot" ? "Snapshot Request" : "Manual Drain"}`}
          description={
            confirmAction === "feed"
              ? "This will dispense feed immediately regardless of schedule. Continue?"
              : confirmAction === "snapshot"
              ? "This will request a snapshot from the ESP32-CAM. Continue?"
              : "This will open the drain valve. Make sure this is intentional."
          }
        >
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmAction(null)}>
              Cancel
            </Button>
            <Button
              variant={confirmAction === "drain" ? "destructive" : "primary"}
              onClick={() => handleAction(confirmAction!)}
            >
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

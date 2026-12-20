import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui";
import { BrainCircuit } from "lucide-react";
import { WaterClarityWidget } from "./water-clarity-widget";
import { ClarityScheduleControl } from "./clarity-schedule-control";
import { ClarityLogTable } from "./clarity-log-table";

// ─── INFERENSI TAB (Phase 6) ─────────────────────────────────────────────────

export function InferensiTab() {
  return (
    <>
      {/* Overview */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Overview</CardTitle>
        </CardHeader>
        <CardContent>
          <WaterClarityWidget />
        </CardContent>
      </Card>

      {/* Kontrol Snapshot Inferensi */}
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4 text-blue-500" />
            Kontrol Snapshot Inferensi
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ClarityScheduleControl />
        </CardContent>
      </Card>

      {/* Log Inferensi */}
      <ClarityLogTable />
    </>
  );
}

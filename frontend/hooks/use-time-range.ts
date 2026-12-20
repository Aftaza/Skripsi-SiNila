"use client";

import { useState, useCallback } from "react";
import type { TimeRangeValue } from "@/lib/constants";
import { TIME_RANGES } from "@/lib/constants";

export function useTimeRange(defaultValue: TimeRangeValue = "24h") {
  const [value, setValue] = useState<TimeRangeValue>(defaultValue);

  const selected = TIME_RANGES.find((r) => r.value === value) ?? TIME_RANGES[2];

  /** Call this to get the current time window (from, to) on-demand. */
  const getRange = useCallback(() => ({
    from: new Date(Date.now() - selected.ms),
    to: new Date(),
  }), [selected.ms]);

  return {
    value,
    setValue,
    getRange,
    options: TIME_RANGES,
    label: selected.label,
  };
}

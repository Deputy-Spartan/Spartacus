"use client";

import { useSyncExternalStore } from "react";

// Whether the open page is still loading what it shows (set by PageGate),
// for the thin bar across the top of the dashboard.
let loading = false;
const listeners = new Set<() => void>();

export function setPageLoading(v: boolean) {
  if (loading === v) return;
  loading = v;
  listeners.forEach((l) => l());
}

export function usePageLoading(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => loading,
    () => false,
  );
}

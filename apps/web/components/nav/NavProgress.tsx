"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { usePendingNav } from "../../lib/pendingNav";
import { usePageLoading } from "../../lib/pageLoading";

// The thin bar across the top of the dashboard while a page opens: it starts
// the moment you tap, creeps along while the page loads, then fills and fades.
export function NavProgress() {
  const pending = usePendingNav();
  const loading = usePageLoading();
  const pathname = usePathname();
  // Tapping the page that's already open isn't a page change.
  const busy = (!!pending && pending.split("?")[0] !== pathname) || loading;
  const [phase, setPhase] = useState<"idle" | "run" | "done">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (busy) {
      setPhase("run");
    } else {
      setPhase((p) => (p === "run" ? "done" : p));
      timer.current = setTimeout(() => setPhase("idle"), 400);
    }
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [busy]);

  if (phase === "idle") return null;
  return <div className={`sp-navbar ${phase === "done" ? "is-done" : ""}`} role="progressbar" aria-label="Opening page" />;
}

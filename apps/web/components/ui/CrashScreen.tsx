"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api";

// What a page shows instead of going blank when something in it breaks.
// The crash is also saved to the server's Errors page, so it can be fixed.
export function CrashScreen({ error, reset, compact }: { error: Error & { digest?: string }; reset: () => void; compact?: boolean }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    console.error("[dashboard] page crashed:", error);
    const path = window.location.pathname;
    const guildId = path.match(/^\/dashboard\/(\d{15,25})(?:\/|$)/)?.[1];
    if (guildId) {
      const page = path.slice(`/dashboard/${guildId}`.length) || "/";
      api.reportPageCrash(guildId, { message: error.message || String(error), stack: error.stack, page }).catch(() => null);
    }
  }, [error]);

  return (
    <div className={`flex flex-col items-center justify-center gap-3 px-4 text-center ${compact ? "py-20" : "min-h-screen bg-base-950"}`}>
      <p className="text-4xl" aria-hidden="true">⚠️</p>
      <h1 className="text-lg font-semibold text-slate-100">This page hit an error</h1>
      <p className="text-sm text-slate-400 max-w-sm">Your settings are safe. Try again, and if it keeps happening, send a screenshot of this page.</p>
      {error.digest && <p className="text-[11px] text-slate-600">Error code {error.digest}</p>}
      <div className="flex flex-wrap justify-center gap-2 mt-2">
        <button type="button" onClick={reset} className="neon-button">
          Try again
        </button>
        <a href="/dashboard" className="rounded-lg border border-white/10 px-4 py-2 text-sm text-slate-200 hover:bg-white/5">
          Back to dashboard
        </a>
      </div>
      <button type="button" onClick={() => setOpen(!open)} className="text-[11px] text-slate-500 hover:text-slate-300 mt-1">
        {open ? "Hide details" : "Show details"}
      </button>
      {open && <pre className="max-w-xl w-full whitespace-pre-wrap break-words text-left text-[11px] text-rose-300 bg-base-950 border border-white/10 rounded-lg p-3">{error.message || String(error)}</pre>}
    </div>
  );
}

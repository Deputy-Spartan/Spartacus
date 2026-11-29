"use client";

import { checkDiscordText, type DiscordCheckOptions, type DiscordTextKind } from "@spartacus/shared";

const STYLE = {
  ok: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  warn: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  bad: "border-rose-500/40 bg-rose-500/10 text-rose-300",
} as const;
const ICON = { ok: "✓", warn: "⚠", bad: "✕" } as const;

// The line under a text box: green = posts fine, yellow = posts but will look
// off, red = Discord would refuse it.
export function DiscordTextCheck({ kind, value, className, ...opts }: { kind: DiscordTextKind; value: string | null | undefined; className?: string } & DiscordCheckOptions) {
  const r = checkDiscordText(kind, value, opts);
  return (
    <div className={`mt-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${STYLE[r.level]} ${className ?? ""}`} role="status" aria-live="polite">
      <div className="flex items-baseline gap-2">
        <span className="flex-1 min-w-0">
          {ICON[r.level]} {r.head}
        </span>
        {kind !== "url" && (
          <span className="shrink-0 font-medium tabular-nums opacity-80">
            {r.length} / {r.max}
          </span>
        )}
      </div>
      {r.notes.length > 0 && (
        <ul className="mt-0.5 list-disc pl-4 font-medium">
          {r.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

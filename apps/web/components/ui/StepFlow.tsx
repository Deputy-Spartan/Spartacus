"use client";

import { useRef, type ReactNode } from "react";

// A setup split into numbered steps, one at a time: progress dots at the top,
// a "What this does" box, the settings, and a bar along the bottom
// (‹ Back · status · 👁 Preview · Next ›) that sits just above the phone's tab bar.

export type StepTone = "ok" | "warn" | "bad";

export interface FlowStep {
  id: string;
  icon: string;
  name: string;
  optional?: boolean;
  what: ReactNode; // the "What this does" explanation
  body: ReactNode;
  tone?: StepTone; // yellow/red dot when something in this step needs a look
}

const TONE_TEXT: Record<StepTone | "dirty" | "idle", string> = {
  ok: "text-emerald-300",
  warn: "text-amber-300",
  bad: "text-rose-300",
  dirty: "text-amber-300",
  idle: "text-slate-500",
};

export function StepFlow({
  steps,
  step,
  setStep,
  status,
  finish,
  onPreview,
  previewClass = "xl:hidden",
}: {
  steps: FlowStep[];
  step: number;
  setStep: (i: number) => void;
  status: { tone: StepTone | "dirty" | "idle"; text: string };
  finish: { label: string; onClick: () => void; disabled?: boolean; title?: string };
  onPreview?: () => void;
  // Hide the bar's Preview button where the preview already shows beside the steps.
  previewClass?: string;
}) {
  const s = steps[Math.min(step, steps.length - 1)];
  const last = step >= steps.length - 1;
  const top = useRef<HTMLDivElement>(null);
  // Back to the top of the steps (not the page: a module's editor can sit lower down).
  const go = (i: number) => {
    setStep(Math.max(0, Math.min(steps.length - 1, i)));
    const el = top.current;
    if (el && el.getBoundingClientRect().top < 80) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div ref={top} className="grid gap-3 min-w-0 scroll-mt-20">
      <nav className="flex gap-1 overflow-x-auto pb-0.5" aria-label="Steps">
        {steps.map((x, j) => {
          const on = j === step;
          const done = j < step && !x.tone;
          const ring =
            x.tone === "bad"
              ? "border-rose-400 text-rose-300 bg-rose-500/10"
              : x.tone === "warn"
                ? "border-amber-400 text-amber-300 bg-amber-400/10"
                : done
                  ? "border-emerald-400 bg-emerald-400 text-emerald-950"
                  : on
                    ? "border-neon-blue text-neon-blue"
                    : "border-white/15 text-slate-500";
          return (
            <button key={x.id} type="button" onClick={() => go(j)} aria-current={on ? "step" : undefined} className="flex-1 min-w-[34px] grid justify-items-center gap-1 text-[11px] font-semibold">
              <span className={`w-7 h-7 rounded-full border-2 grid place-items-center text-xs font-extrabold ${ring}`}>{x.tone === "bad" ? "!" : x.tone === "warn" ? "⚠" : done ? "✓" : j + 1}</span>
              <span className={`whitespace-nowrap ${on ? "text-white block" : "text-slate-500 hidden sm:block"}`}>{x.name}</span>
            </button>
          );
        })}
      </nav>

      <section className="rounded-xl border border-white/10 bg-base-900/60 p-4 grid gap-4 min-w-0">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-base-950 grid place-items-center text-xl shrink-0">{s.icon}</span>
          <div className="min-w-0">
            <p className="text-xs text-slate-500">
              Step {step + 1} of {steps.length}
            </p>
            <h2 className="text-lg font-bold leading-tight">
              {s.name}
              {s.optional && <span className="ml-2 align-middle rounded-md border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-300">OPTIONAL</span>}
            </h2>
          </div>
        </div>
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2.5 text-[13px] leading-relaxed text-sky-100 grid gap-1">{s.what}</div>
        {s.body}
      </section>

      {/* Stays at the bottom of the screen, above the phone tab bar. */}
      <div
        className="sticky z-20 flex items-center gap-2 rounded-xl border border-white/10 bg-base-950/95 backdrop-blur px-2.5 py-2 shadow-xl"
        style={{ bottom: "calc(var(--tabbar-h, 0px) + 8px)" }}
      >
        <button type="button" disabled={step === 0} onClick={() => go(step - 1)} className="rounded-lg border border-white/10 px-3 py-2 text-sm font-semibold disabled:opacity-30">
          ‹ Back
        </button>
        <span className={`flex-1 min-w-0 truncate text-xs font-semibold ${TONE_TEXT[status.tone]}`}>{status.text}</span>
        {onPreview && (
          <button type="button" onClick={onPreview} className={`${previewClass} rounded-lg border border-white/10 px-3 py-2 text-sm font-semibold`}>
            👁 Preview
          </button>
        )}
        {last ? (
          <button type="button" onClick={finish.onClick} disabled={finish.disabled} title={finish.title} className="rounded-lg bg-emerald-400 px-3.5 py-2 text-sm font-bold text-emerald-950 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap">
            {finish.label}
          </button>
        ) : (
          <button type="button" onClick={() => go(step + 1)} className="rounded-lg bg-neon-blue px-3.5 py-2 text-sm font-bold text-slate-950 whitespace-nowrap">
            {s.optional ? "Next (or skip) ›" : "Next ›"}
          </button>
        )}
      </div>
    </div>
  );
}

// Full-screen preview for phones.
export function PreviewSheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-base-950 overflow-auto p-4 pb-24" role="dialog" aria-label="Preview">
      <div className="flex items-center gap-2 mb-3">
        <b className="flex-1 text-lg">👁 Preview</b>
        <button type="button" className="rounded-lg border border-white/10 px-3 py-1.5 text-sm font-semibold" onClick={onClose}>
          Close
        </button>
      </div>
      {children}
    </div>
  );
}

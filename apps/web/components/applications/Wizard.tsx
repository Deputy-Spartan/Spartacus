"use client";

// The numbered step-by-step frame used to make and edit applications and
// panels: a step bar on top, what the step is for plus a tip, and Back /
// Next along the bottom. Next stays off until the step has what it needs.

export interface WizardStep {
  key: string;
  label: string;
  title: string;
  intro: string;
  tip: string;
}

export function Stepper({
  steps,
  current,
  done,
  free,
  onGo,
}: {
  steps: WizardStep[];
  current: number;
  done: Set<number>;
  /** Editing: any step can be opened. Making: only ones reached so far. */
  free?: boolean;
  onGo: (i: number) => void;
}) {
  const reach = Math.max(current, ...Array.from(done), 0);
  return (
    <ol aria-label="Steps" className="flex items-center gap-0 overflow-x-auto rounded-xl border border-white/10 bg-base-900/60 px-3 py-2.5 mb-5">
      {steps.map((s, i) => {
        const on = i === current;
        const ok = !on && done.has(i);
        const can = free || i <= reach;
        return (
          <li key={s.key} className="flex flex-1 items-center min-w-max">
            <button
              type="button"
              disabled={!can}
              aria-current={on ? "step" : undefined}
              onClick={() => onGo(i)}
              className={`flex items-center gap-2 px-1 py-1 text-sm whitespace-nowrap disabled:opacity-50 disabled:cursor-default ${on ? "text-slate-100 font-semibold" : "text-slate-400 hover:text-slate-200"}`}
            >
              <span
                className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 text-xs font-bold ${
                  on
                    ? "border-neon-blue bg-neon-blue text-base-950 shadow-[0_0_0_4px_rgba(76,141,255,0.18)]"
                    : ok
                      ? "border-emerald-400 bg-emerald-400/15 text-emerald-400"
                      : "border-white/15 bg-base-800 text-slate-400"
                }`}
              >
                {ok ? "✓" : i + 1}
              </span>
              <span className={on ? "" : "hidden lg:inline"}>{s.label}</span>
            </button>
            {i < steps.length - 1 && <span className={`mx-2 h-0.5 min-w-[14px] flex-1 rounded ${ok ? "bg-emerald-400/50" : "bg-white/10"}`} />}
          </li>
        );
      })}
    </ol>
  );
}

export function StepIntro({ steps, current }: { steps: WizardStep[]; current: number }) {
  const s = steps[current];
  return (
    <div className="mb-4">
      <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-neon-blue">
        Step {current + 1} of {steps.length}
      </p>
      <h3 className="mt-1 text-xl font-bold">{s.title}</h3>
      <p className="mt-1 max-w-2xl text-sm text-slate-400">{s.intro}</p>
      {s.tip && (
        <div className="mt-3 flex gap-2.5 rounded-lg border border-sky-400/25 bg-sky-400/[0.07] px-3 py-2.5 text-sm text-slate-300">
          <span aria-hidden="true">💡</span>
          <p>
            <b className="text-sky-300">Tip</b> {s.tip}
          </p>
        </div>
      )}
    </div>
  );
}

export function WizardNav({
  index,
  total,
  nextLabel,
  blocker,
  busy,
  finishLabel,
  status,
  onBack,
  onNext,
  onFinish,
  onSaveNow,
}: {
  index: number;
  total: number;
  nextLabel?: string;
  blocker: string | null;
  busy?: boolean;
  finishLabel: string;
  status?: React.ReactNode;
  onBack: () => void;
  onNext: () => void;
  onFinish: () => void;
  /** Editing: save without walking to the last step. */
  onSaveNow?: () => void;
}) {
  const last = index === total - 1;
  return (
    <div className="sticky bottom-0 z-20 -mx-1 mt-5 flex flex-wrap items-center gap-2 rounded-t-xl border-t-2 border-neon-blue/60 bg-base-950/95 px-3 py-3 backdrop-blur">
      <button type="button" onClick={onBack} disabled={index === 0 || busy} className="px-4 py-2 text-sm rounded-lg border border-white/10 text-slate-300 hover:text-white disabled:opacity-40">
        ← Back
      </button>
      <span className="mr-auto text-sm">{blocker ? <span className="text-amber-300">{blocker}</span> : <span className="text-slate-400">{status ?? `Step ${index + 1} of ${total}`}</span>}</span>
      {onSaveNow && !last && (
        <button type="button" onClick={onSaveNow} disabled={busy} className="px-4 py-2 text-sm rounded-lg border border-neon-blue/40 text-neon-blue hover:bg-neon-blue/10 disabled:opacity-50">
          {busy ? "Saving…" : "Save now"}
        </button>
      )}
      {last ? (
        <button type="button" onClick={onFinish} disabled={busy || !!blocker} className="neon-button disabled:opacity-50">
          {busy ? "Saving…" : finishLabel}
        </button>
      ) : (
        <button type="button" onClick={onNext} disabled={!!blocker || busy} className="neon-button disabled:opacity-50">
          Next: {nextLabel} →
        </button>
      )}
    </div>
  );
}

/** Big tap-to-pick card (templates, answer types, button or menu). */
export function ChoiceCard({ on, icon, title, desc, onClick }: { on: boolean; icon: string; title: string; desc: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`relative flex flex-col gap-1 rounded-xl border-2 p-4 text-left transition-colors ${on ? "border-neon-blue bg-neon-blue/10" : "border-white/10 bg-base-950 hover:border-white/25"}`}
    >
      <span className="text-2xl">{icon}</span>
      <span className="font-semibold text-slate-100">{title}</span>
      <span className="text-xs text-slate-400">{desc}</span>
      {on && <span className="absolute right-3 top-3 text-xs font-bold text-neon-blue">✓ Picked</span>}
    </button>
  );
}

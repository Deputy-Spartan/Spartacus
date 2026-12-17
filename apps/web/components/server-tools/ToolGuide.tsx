"use client";

import { useState } from "react";
import {
  GUIDE_KINDS,
  SERVER_TOOL_TABS,
  TOOL_GUIDE,
  type GuideKind,
} from "@spartacus/shared";

// "How to set up" for all 100 tools: what each is for, the steps and where it
// lives. Opens on the tab you were looking at; Open tab jumps to its settings.

const KIND_STYLE: Record<GuideKind, string> = {
  off: "text-amber-300",
  cmd: "text-emerald-400",
  page: "text-sky-400",
  live: "text-pink-400",
};

export function ToolGuide({
  startTab,
  onOpenTab,
}: {
  startTab: string;
  onOpenTab: (tab: string) => void;
}) {
  const [tab, setTab] = useState(startTab);
  const [kind, setKind] = useState<GuideKind | "">("");
  const [q, setQ] = useState("");

  const words = q.trim().toLowerCase();
  const shown = TOOL_GUIDE.map((g, i) => ({ ...g, n: i + 1 })).filter(
    (g) =>
      (tab === "all" || g.tab === tab) &&
      (!kind || g.kind === kind) &&
      (!words ||
        [g.name, g.what, g.best, g.where, ...g.steps]
          .join(" ")
          .toLowerCase()
          .includes(words)),
  );

  return (
    <div>
      <div className="grid gap-3 mb-5 sm:grid-cols-3">
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm">
          <b className="block text-amber-300">1 · Set your time zone</b>
          Channels tab → Server time zone. Every tool that runs at set times
          uses it.
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm">
          <b className="block text-amber-300">2 · Watch for yellow</b>A yellow
          dot on a tab means a tool is on but missing something.
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-sm">
          <b className="block text-amber-300">3 · Commands need a moment</b>New
          / commands show up after the bot restarts.
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 mb-4 lg:grid-cols-4">
        {(Object.keys(GUIDE_KINDS) as GuideKind[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => setKind(kind === k ? "" : k)}
            className={`rounded-xl border p-3 text-left transition-colors ${kind === k ? "border-current bg-white/[0.06]" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"} ${KIND_STYLE[k]}`}
          >
            <span className="flex items-center gap-2 font-semibold">
              <span className="h-2.5 w-2.5 rounded-full bg-current" />
              <span className="text-white">{GUIDE_KINDS[k].label}</span>
              <span className="ml-auto text-lg font-bold">
                {TOOL_GUIDE.filter((g) => g.kind === k).length}
              </span>
            </span>
            <span className="block mt-1 text-xs text-slate-400">
              {GUIDE_KINDS[k].help}
            </span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2 mb-3">
        {[{ key: "all", icon: "📚", tab: "All 100" }, ...SERVER_TOOL_TABS].map(
          (t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`h-9 rounded-full px-3.5 text-sm font-semibold transition-colors ${tab === t.key ? "bg-neon-blue/20 text-neon-blue ring-1 ring-neon-blue" : "bg-white/[0.04] text-slate-300 hover:text-white"}`}
            >
              <span aria-hidden="true">{t.icon}</span> {t.tab}
            </button>
          ),
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-5">
        <label htmlFor="guide-search" className="text-sm font-semibold">
          Search
        </label>
        <input
          id="guide-search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Try: voice, poll, /roles, threads"
          className="h-11 flex-1 min-w-[220px] rounded-lg border border-white/10 bg-black/30 px-3 text-base"
        />
        <span className="text-sm text-slate-400">
          Showing {shown.length} of 100
        </span>
      </div>

      {shown.length === 0 ? (
        <p className="py-8 text-slate-400">
          Nothing matches. Try another word or pick All 100.
        </p>
      ) : (
        SERVER_TOOL_TABS.map((t) => {
          const group = shown.filter((g) => g.tab === t.key);
          if (!group.length) return null;
          return (
            <section key={t.key} className="mb-7">
              <div className="flex flex-wrap items-center gap-3 mb-3">
                <h2 className="text-lg font-bold">
                  <span aria-hidden="true">{t.icon}</span> {t.label}
                </h2>
                <button
                  type="button"
                  onClick={() => onOpenTab(t.key)}
                  className="text-sm text-neon-blue underline"
                >
                  Open {t.tab} tab
                </button>
              </div>
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 items-start">
                {group.map((g) => (
                  <article
                    key={g.n}
                    className="sp-tab-in flex flex-col gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-4"
                  >
                    <h3 className="flex gap-2.5 font-semibold leading-snug">
                      <span className="min-w-[24px] text-xs font-bold text-amber-300 pt-0.5">
                        {g.n}
                      </span>
                      {g.name}
                    </h3>
                    <p className="text-sm text-slate-300">{g.what}</p>
                    <p className="rounded-lg bg-white/[0.04] px-2.5 py-2 text-sm">
                      <b className="text-amber-300">Best for:</b> {g.best}
                    </p>
                    <ol className="list-decimal space-y-0.5 pl-5 text-sm text-slate-200">
                      {g.steps.map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ol>
                    <p className="text-xs text-slate-400">
                      Where:{" "}
                      <code className="break-words text-slate-200">
                        {g.where || `${t.tab} tab`}
                      </code>
                    </p>
                    <span
                      className={`inline-flex items-center gap-1.5 self-start rounded-full bg-white/[0.05] px-2.5 py-0.5 text-xs font-semibold ${KIND_STYLE[g.kind]}`}
                    >
                      <span className="h-2 w-2 rounded-full bg-current" />
                      {GUIDE_KINDS[g.kind].label}
                    </span>
                  </article>
                ))}
              </div>
            </section>
          );
        })
      )}
    </div>
  );
}

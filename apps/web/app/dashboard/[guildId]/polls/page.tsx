"use client";

import { useEffect, useState } from "react";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { EmojiPicker } from "../../../../components/ui/EmojiPicker";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../../../../components/ui/DiscordPreview";
import { DiscordMarkdown } from "../../../../components/ui/DiscordMarkdown";
import { useMemberNames } from "../../../../lib/useMemberNames";
import { MultiPartPolls } from "../../../../components/polls/MultiPartPolls";
import { api, type PollRow, type PollInput, type PollDurationMode, type PollResultsStyle, type PollBarStyle } from "../../../../lib/api";

type Tab = "active" | "past" | "create";

const COLOR_PRESETS = ["#00E5FF", "#5865F2", "#7CB88F", "#D8AE6B", "#C77B7B", "#B98AD1"];

// Default numbering for a new option: 1️⃣.."9️⃣, then 🔟 for ten. Discord has
// no single-emoji glyph for 11+ (keycap digits don't combine into one
// reaction), so past ten this falls back to 🇦 🇧 🇨... — still unique,
// still one click, just letters instead of numbers. Always just a default:
// every option's emoji can be changed with the picker next to it.
function defaultEmojiFor(position: number): string {
  if (position >= 1 && position <= 9) return `${position}⃣`;
  if (position === 10) return "🔟";
  return String.fromCodePoint(0x1f1e6 + ((position - 11) % 26)); // 11 -> 🇦, 12 -> 🇧, ...
}

// Mirrors the bot's own bar-rendering exactly (apps/bot/src/modules/engagement/pollVotes.ts).
// Both bar styles are plain characters — Discord can't color plain text, so
// primary/secondary color only ever affects this preview, never the live
// message, which the UI calls out next to those fields.
function barChars(barStyle: PollBarStyle): [string, string] {
  return barStyle === "SOLID" ? ["█", "░"] : ["▰", "▱"];
}

// Presets plus a raw <input type=color> for any custom RGB value — shared
// by the Embed Color and Result Bar Color fields.
function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {COLOR_PRESETS.map((c) => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          className={`w-6 h-6 rounded-full border-2 ${value.toLowerCase() === c.toLowerCase() ? "border-white" : "border-transparent"}`}
          style={{ background: c }}
          title={c}
        />
      ))}
      <label className="relative w-6 h-6 rounded-full border-2 border-dashed border-white/20 cursor-pointer overflow-hidden shrink-0" title="Custom color">
        <input
          type="color"
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : "#00e5ff"}
          onChange={(e) => onChange(e.target.value)}
          className="absolute -top-1 -left-1 w-8 h-8 cursor-pointer"
        />
      </label>
      <span className="text-xs font-mono text-slate-500">{value}</span>
    </div>
  );
}

interface Option {
  label: string;
  emoji: string;
}

interface Draft {
  question: string;
  channelId: string | null;
  options: Option[];
  allowMultiselect: boolean;
  color: string;
  barColor: string;
  barColorSecondary: string;
  resultsStyle: PollResultsStyle;
  barStyle: PollBarStyle;
  isPrivate: boolean;
  allowWriteIn: boolean;
  allowLockIn: boolean;
  durationMode: PollDurationMode;
  hours: string;
  minutes: string;
}

const EMPTY_DRAFT: Draft = {
  question: "",
  channelId: null,
  options: [
    { label: "", emoji: defaultEmojiFor(1) },
    { label: "", emoji: defaultEmojiFor(2) },
  ],
  allowMultiselect: false,
  color: "#00E5FF",
  barColor: "#00E5FF",
  barColorSecondary: "#99AAB5",
  resultsStyle: "BARS",
  barStyle: "SOLID",
  isPrivate: false,
  allowWriteIn: false,
  allowLockIn: false,
  durationMode: "MANUAL",
  hours: "24",
  minutes: "0",
};

const BAR_STYLE_OPTIONS: Array<{ value: PollBarStyle; label: string; sample: string }> = [
  { value: "CLASSIC", label: "Classic bar", sample: "▰▰▰▱▱" },
  { value: "SOLID", label: "Solid bar", sample: "██████░░░░" },
];

export default function PollsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;

  return (
    <div>
      <ModuleHeader
        guildId={guildId}
        moduleKey="POLLS"
        title="Polls"
        description="Single polls ask one question with emoji options and track votes live. Multi-part polls ask in steps, where each answer can lead to a different next question."
      />
      <PollKinds guildId={guildId} />
    </div>
  );
}

type Kind = "single" | "multi";

// The two kinds of poll, as big tabs at the top. ?tab=multi opens the second one.
function PollKinds({ guildId }: { guildId: string }) {
  const [kind, setKind] = useState<Kind>("single");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("tab") === "multi") setKind("multi");
  }, []);
  function pick(k: Kind) {
    setKind(k);
    const url = new URL(window.location.href);
    if (k === "multi") url.searchParams.set("tab", "multi");
    else url.searchParams.delete("tab");
    window.history.replaceState(null, "", url.toString());
  }
  const tabs: Array<[Kind, string, string, string]> = [
    ["single", "🗳️", "Single poll", "One question, emoji options"],
    ["multi", "🔀", "Multi-part poll", "Answers lead to the next question"],
  ];
  return (
    <div>
      <div className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-2" role="tablist" aria-label="Kind of poll">
        {tabs.map(([k, icon, title, hint]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={kind === k}
            onClick={() => pick(k)}
            className={[
              "flex items-center gap-3 rounded-xl border px-4 py-3 text-left transition-colors",
              kind === k ? "border-neon-blue/60 bg-neon-blue/10" : "border-white/10 bg-base-900/40 hover:border-white/25",
            ].join(" ")}
          >
            <span className="text-2xl">{icon}</span>
            <span>
              <span className={`block font-semibold ${kind === k ? "text-neon-blue" : "text-slate-200"}`}>{title}</span>
              <span className="block text-xs text-slate-500">{hint}</span>
            </span>
          </button>
        ))}
      </div>
      {kind === "single" ? <PollsTabs guildId={guildId} /> : <MultiPartPolls guildId={guildId} />}
    </div>
  );
}

function PollsTabs({ guildId }: { guildId: string }) {
  const [tab, setTab] = useState<Tab>("active");
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [draftKey, setDraftKey] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div>
      <div className="flex gap-1 mb-5 border-b border-white/5">
        <button
          onClick={() => setTab("active")}
          className={[
            "px-4 py-2 text-sm border-b-2 transition-colors",
            tab === "active" ? "border-neon-blue text-neon-blue" : "border-transparent text-slate-500 hover:text-slate-300",
          ].join(" ")}
        >
          Active Polls
        </button>
        <button
          onClick={() => setTab("past")}
          className={[
            "px-4 py-2 text-sm border-b-2 transition-colors",
            tab === "past" ? "border-neon-blue text-neon-blue" : "border-transparent text-slate-500 hover:text-slate-300",
          ].join(" ")}
        >
          Past Polls
        </button>
        <button
          onClick={() => {
            setDraft(EMPTY_DRAFT);
            setDraftKey((k) => k + 1);
            setTab("create");
          }}
          className={[
            "px-4 py-2 text-sm border-b-2 transition-colors",
            tab === "create" ? "border-neon-blue text-neon-blue" : "border-transparent text-slate-500 hover:text-slate-300",
          ].join(" ")}
        >
          + Create New
        </button>
      </div>

      {tab === "active" && (
        <PollsList
          guildId={guildId}
          refreshKey={refreshKey}
          filter="active"
          onGoCreate={() => {
            setDraft(EMPTY_DRAFT);
            setDraftKey((k) => k + 1);
            setTab("create");
          }}
        />
      )}
      {tab === "past" && (
        <PollsList
          guildId={guildId}
          refreshKey={refreshKey}
          filter="past"
          onGoCreate={() => {
            setDraft(EMPTY_DRAFT);
            setDraftKey((k) => k + 1);
            setTab("create");
          }}
        />
      )}
      {tab === "create" && (
        <CreateWizard
          key={draftKey}
          guildId={guildId}
          draft={draft}
          onChange={(patch) => setDraft({ ...draft, ...patch })}
          onCreated={() => {
            setTab("active");
            setRefreshKey((k) => k + 1);
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Active / Past Polls
// ---------------------------------------------------------------------------

function PollsList({
  guildId,
  refreshKey,
  filter,
  onGoCreate,
}: {
  guildId: string;
  refreshKey: number;
  filter: "active" | "past";
  onGoCreate: () => void;
}) {
  const confirm = useConfirm();
  const [allRows, setAllRows] = useState<PollRow[] | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const rows = allRows ? allRows.filter((r) => (filter === "active" ? !r.closed : r.closed)) : null;
  const { displayName, user } = useMemberNames(guildId, rows?.flatMap((r) => [...r.votes.map((v) => v.userId), ...r.writeIns.map((w) => w.userId)]) ?? []);

  function refresh() {
    api.getPolls(guildId).then(setAllRows);
  }
  useEffect(refresh, [guildId, refreshKey]);

  async function stop(poll: PollRow) {
    if (!(await confirm(`Stop "${poll.question}" now? This reveals the final results immediately.`))) return;
    setError(null);
    try {
      await api.stopPoll(guildId, poll.id);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to stop poll");
    }
  }

  async function remove(poll: PollRow) {
    if (!(await confirm(`Delete "${poll.question}"? This removes it (and its votes/write-ins) from the dashboard — delete the Discord message yourself if you want it gone too.`)))
      return;
    setError(null);
    try {
      await api.deletePoll(guildId, poll.id);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete poll");
    }
  }

  if (rows === null) return <p className="text-sm text-slate-500">Loading…</p>;

  if (rows.length === 0) {
    return (
      <NeonCard>
        <div className="text-center py-10">
          <p className="text-sm text-slate-400 mb-1">{filter === "active" ? "No active polls." : "No past polls yet."}</p>
          <p className="text-xs text-slate-600 mb-4">
            {filter === "active" ? "Create one to get live, reaction-based voting in any channel." : "Closed polls will show up here."}
          </p>
          {filter === "active" && (
            <button onClick={onGoCreate} className="neon-button-sm">
              + Create New
            </button>
          )}
        </div>
      </NeonCard>
    );
  }

  return (
    <div className="space-y-3">
      {error && <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">{error}</p>}
      {rows.map((p) => {
        const counts = p.emojis.map((e) => p.votes.filter((v) => v.emoji === e).length);
        const total = counts.reduce((a, b) => a + b, 0);
        const statusLabel = p.closed ? "Closed" : p.durationMode === "TIMER" ? "Open · timer" : "Open · manual stop";
        const statusColor = p.closed ? "text-slate-500" : "text-emerald-400";

        return (
          <NeonCard key={p.id}>
            <div className="flex items-center justify-between gap-3">
              <button className="min-w-0 flex-1 text-left" onClick={() => setExpanded(expanded === p.id ? null : p.id)}>
                <p className="font-medium truncate">{p.question}</p>
                <p className="text-xs text-slate-500">
                  <span className={statusColor}>{statusLabel}</span> · {total} vote{total === 1 ? "" : "s"}
                  {p.allowWriteIn ? ` · ${p.writeIns.length} write-in(s)` : ""}
                  {p.allowLockIn ? ` · ${p.submissions.length} locked in` : ""}
                  {p.isPrivate && !p.closed ? " · 🔒 hidden" : ""}
                </p>
              </button>
              <div className="flex items-center gap-3 shrink-0">
                {!p.closed && (
                  <button onClick={() => stop(p)} className="text-xs text-amber-400 hover:text-amber-300">
                    Stop Now
                  </button>
                )}
                <button onClick={() => remove(p)} className="text-xs text-slate-500 hover:text-rose-400">
                  Remove
                </button>
              </div>
            </div>

            {expanded === p.id && (
              <div className="mt-4 pt-4 border-t border-white/5 space-y-3">
                <div className="space-y-1.5">
                  {p.options.map((opt, i) => {
                    const pct = total ? Math.round((counts[i] / total) * 100) : 0;
                    const hidden = p.isPrivate && !p.closed;
                    return (
                      <div key={i} className="text-sm">
                        <div className="flex items-center justify-between mb-1">
                          <span>
                            {p.emojis[i]} {opt}
                          </span>
                          <span className="text-xs text-slate-500">{hidden ? "🔒 hidden" : `${counts[i]} (${pct}%)`}</span>
                        </div>
                        <div className="h-1.5 rounded-full bg-base-800 overflow-hidden">
                          {!hidden && <div className="h-full" style={{ width: `${pct}%`, background: p.barColor || "#00E5FF" }} />}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {p.allowWriteIn && (
                  <div>
                    <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1.5">Write-in answers ({p.writeIns.length})</p>
                    {p.writeIns.length === 0 ? (
                      <p className="text-xs text-slate-600">None submitted yet.</p>
                    ) : (
                      <div className="space-y-1">
                        {p.writeIns.map((w) => (
                          <div key={w.id} className="bg-base-950 border border-white/10 rounded-lg px-3 py-2 text-xs">
                            <span className="text-neon-blue">{user(w.userId)}:</span> {w.text}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </NeonCard>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Create — 3-step wizard (Question → Options → Settings)
// ---------------------------------------------------------------------------

function CreateWizard({
  guildId,
  draft,
  onChange,
  onCreated,
}: {
  guildId: string;
  draft: Draft;
  onChange: (patch: Partial<Draft>) => void;
  onCreated: () => void;
}) {
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  function validateStep(n: number): string | null {
    if (n === 1) {
      if (!draft.question.trim()) return "Enter a question.";
      if (!draft.channelId) return "Pick a channel to post this poll in.";
    }
    if (n === 2) {
      const filled = draft.options.filter((o) => o.label.trim());
      if (filled.length < 2) return "Add at least 2 options with a label.";
      const emojis = filled.map((o) => o.emoji);
      if (new Set(emojis).size !== emojis.length) return "Each option needs a different emoji.";
    }
    return null;
  }

  function goStep(n: number) {
    if (n > step) {
      const err = validateStep(step);
      if (err) return setError(err);
    }
    setError(null);
    setStep(n);
  }

  function addOption() {
    onChange({ options: [...draft.options, { label: "", emoji: defaultEmojiFor(draft.options.length + 1) }] });
  }
  function updateOption(i: number, patch: Partial<Option>) {
    const next = [...draft.options];
    next[i] = { ...next[i], ...patch };
    onChange({ options: next });
  }
  function removeOption(i: number) {
    onChange({ options: draft.options.filter((_, idx) => idx !== i) });
  }

  async function create() {
    const err = validateStep(2) || validateStep(1);
    if (err) return setError(err);
    setError(null);
    setCreating(true);
    try {
      const filled = draft.options.filter((o) => o.label.trim());
      const payload: PollInput = {
        channelId: draft.channelId!,
        question: draft.question.trim(),
        options: filled.map((o) => o.label.trim()),
        emojis: filled.map((o) => o.emoji),
        allowMultiselect: draft.allowMultiselect,
        color: draft.color,
        barColor: draft.barColor,
        barColorSecondary: draft.barColorSecondary,
        resultsStyle: draft.resultsStyle,
        barStyle: draft.barStyle,
        isPrivate: draft.isPrivate,
        allowWriteIn: draft.allowWriteIn,
        allowLockIn: draft.allowLockIn,
        durationMode: draft.durationMode,
        hours: Number(draft.hours) || 0,
        minutes: Number(draft.minutes) || 0,
      };
      await api.addPoll(guildId, payload);
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create poll");
    }
    setCreating(false);
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 items-start">
      <div className="min-w-0">
        <NeonCard>
          <div className="flex gap-1 mb-4">
            {(["1. Question", "2. Options", "3. Settings"] as const).map((label, i) => (
              <button
                key={label}
                onClick={() => goStep(i + 1)}
                className={`flex-1 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  step === i + 1
                    ? "bg-neon-blue/10 border-neon-blue/40 text-neon-blue"
                    : step > i + 1
                    ? "bg-base-800 border-white/10 text-emerald-400"
                    : "bg-base-950 border-white/10 text-slate-500"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {step === 1 && (
            <>
              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Question</label>
              <input
                className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4"
                placeholder="Best patch this season?"
                value={draft.question}
                onChange={(e) => onChange({ question: e.target.value })}
              />
              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Post In Channel</label>
              <ChannelSelect guildId={guildId} value={draft.channelId} onChange={(id) => onChange({ channelId: id })} kind="text" />
              <div className="flex justify-end mt-4">
                <button onClick={() => goStep(2)} className="neon-button-sm">
                  Next: Options →
                </button>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <p className="text-xs text-slate-500 mb-3">Add each option with its own reaction emoji — members click the reaction to vote.</p>
              <div className="space-y-2 mb-3">
                {draft.options.map((o, i) => (
                  <div key={i} className="flex items-center gap-2 bg-base-950 border border-white/10 rounded-lg p-2">
                    <EmojiPicker guildId={guildId} value={o.emoji} onChange={(emoji) => updateOption(i, { emoji })} />
                    <input
                      className="flex-1 bg-base-900 border border-white/10 rounded-lg p-2 text-sm"
                      placeholder="Option label"
                      value={o.label}
                      onChange={(e) => updateOption(i, { label: e.target.value })}
                    />
                    <button onClick={() => removeOption(i)} className="text-slate-500 hover:text-rose-400 text-sm px-1" disabled={draft.options.length <= 2}>
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <button onClick={addOption} disabled={draft.options.length >= 20} className="neon-button-sm disabled:opacity-50">
                + Add option
              </button>

              <div className="mt-5 pt-4 border-t border-white/5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">Allow write-in answers</p>
                    <p className="text-xs text-slate-500">
                      Adds a "✍️ Write In" button — clicking it opens a pop-up form right there in the channel to collect a typed answer, if none of the
                      options fit. Answers show up back here on the Active &amp; Past Polls tab.
                    </p>
                  </div>
                  <ToggleSwitch enabled={draft.allowWriteIn} onChange={(v) => onChange({ allowWriteIn: v })} />
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">Allow multiple answers</p>
                    <p className="text-xs text-slate-500">
                      Members can react to more than one option, and submit a write-in on top of their reaction(s). Off (default): each member gets one
                      answer total — reacting to a different option, or submitting a write-in, replaces whatever they picked before.
                    </p>
                  </div>
                  <ToggleSwitch enabled={draft.allowMultiselect} onChange={(v) => onChange({ allowMultiselect: v })} />
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium">Let members lock in their answer</p>
                    <p className="text-xs text-slate-500">
                      Adds a "🔒 Lock In" button. Once a member clicks it, their current reaction(s)/write-in are final — further reactions get removed on
                      the spot and un-reacting no longer undoes their vote.
                    </p>
                  </div>
                  <ToggleSwitch enabled={draft.allowLockIn} onChange={(v) => onChange({ allowLockIn: v })} />
                </div>
              </div>

              <div className="flex justify-between mt-4">
                <button onClick={() => goStep(1)} className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200">
                  ← Back
                </button>
                <button onClick={() => goStep(3)} className="neon-button-sm">
                  Next: Settings →
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Results Display</label>
                  <div className="flex gap-2 mb-4">
                    <button
                      onClick={() => onChange({ resultsStyle: "BARS" })}
                      className={`flex-1 px-3 py-2 rounded-lg text-xs font-medium border ${
                        draft.resultsStyle === "BARS" ? "bg-neon-blue/10 border-neon-blue/40 text-neon-blue" : "bg-base-950 border-white/10 text-slate-400"
                      }`}
                    >
                      📊 Bars + counts
                    </button>
                    <button
                      onClick={() => onChange({ resultsStyle: "SIMPLE" })}
                      className={`flex-1 px-3 py-2 rounded-lg text-xs font-medium border ${
                        draft.resultsStyle === "SIMPLE" ? "bg-neon-blue/10 border-neon-blue/40 text-neon-blue" : "bg-base-950 border-white/10 text-slate-400"
                      }`}
                    >
                      📋 Counts only (reactions only, no bars)
                    </button>
                  </div>

                  {draft.resultsStyle === "BARS" && (
                    <>
                      <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Bar Style</label>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                        {BAR_STYLE_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            onClick={() => onChange({ barStyle: opt.value })}
                            className={`px-2 py-2 rounded-lg text-xs border text-center ${
                              draft.barStyle === opt.value ? "bg-neon-blue/10 border-neon-blue/40 text-neon-blue" : "bg-base-950 border-white/10 text-slate-400"
                            }`}
                          >
                            <div className="mb-1">{opt.sample}</div>
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
                        <div>
                          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-1">Primary Color</label>
                          <p className="text-[11px] text-slate-600 mb-2">
                            The filled part of the results bars here on the dashboard. Discord can't color text, so in Discord the bars show in its normal
                            text color, as in the preview.
                          </p>
                          <ColorPicker value={draft.barColor} onChange={(c) => onChange({ barColor: c })} />
                        </div>
                        <div>
                          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-1">Secondary Color</label>
                          <p className="text-[11px] text-slate-600 mb-2">The empty/remaining part of the bar. Same rules as Primary Color above.</p>
                          <ColorPicker value={draft.barColorSecondary} onChange={(c) => onChange({ barColorSecondary: c })} />
                        </div>
                      </div>
                    </>
                  )}

                  <label className="text-xs uppercase tracking-wide text-slate-500 block mb-1">Embed Color</label>
                  <p className="text-[11px] text-slate-600 mb-2">The left border accent on the real Discord message.</p>
                  <div className="mb-4">
                    <ColorPicker value={draft.color} onChange={(c) => onChange({ color: c })} />
                  </div>

                  <div className="flex items-center justify-between mb-4 bg-base-950 border border-white/10 rounded-lg px-3 py-2.5">
                    <div>
                      <p className="text-sm font-medium">Hide results until it ends</p>
                      <p className="text-xs text-slate-500">The embed's tally stays locked — live reaction counts on the message are still natively visible on Discord, that part can't be hidden.</p>
                    </div>
                    <ToggleSwitch enabled={draft.isPrivate} onChange={(v) => onChange({ isPrivate: v })} />
                  </div>

              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Duration</label>
              <div className="flex gap-2 mb-3">
                <button
                  onClick={() => onChange({ durationMode: "TIMER" })}
                  className={`flex-1 px-3 py-2 rounded-lg text-xs font-medium border ${
                    draft.durationMode === "TIMER" ? "bg-neon-blue/10 border-neon-blue/40 text-neon-blue" : "bg-base-950 border-white/10 text-slate-400"
                  }`}
                >
                  ⏱ Timer
                </button>
                <button
                  onClick={() => onChange({ durationMode: "MANUAL" })}
                  className={`flex-1 px-3 py-2 rounded-lg text-xs font-medium border ${
                    draft.durationMode === "MANUAL" ? "bg-neon-blue/10 border-neon-blue/40 text-neon-blue" : "bg-base-950 border-white/10 text-slate-400"
                  }`}
                >
                  🖐 Manual stop only
                </button>
              </div>
              <p className="text-[11px] text-slate-600 mb-3">
                Either way, when it ends the bot posts a reply announcing the poll is closed and locks it — reactions after that point are removed and
                don't count.
              </p>
              {draft.durationMode === "TIMER" && (
                <div className="flex gap-3 mb-2">
                  <div className="flex-1">
                    <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Hours</label>
                    <input
                      className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                      value={draft.hours}
                      onChange={(e) => onChange({ hours: e.target.value })}
                    />
                  </div>
                  <div className="flex-1">
                    <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Minutes</label>
                    <input
                      className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                      value={draft.minutes}
                      onChange={(e) => onChange({ minutes: e.target.value })}
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-between mt-4">
                <button onClick={() => goStep(2)} className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200">
                  ← Back
                </button>
                <button onClick={create} disabled={creating} className="neon-button disabled:opacity-50">
                  {creating ? "Posting…" : "Post Poll"}
                </button>
              </div>
            </>
          )}

          {error && <p className="text-xs text-rose-400 mt-3">{error}</p>}
        </NeonCard>
      </div>

      <div>
        <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-2 flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
          Live preview
        </p>
        <PollPreview draft={draft} />
      </div>
    </div>
  );
}

// Built the same way as renderPollEmbed in apps/bot/src/modules/engagement/pollVotes.ts,
// with a few sample votes so the bars have something to show.
function PollPreview({ draft }: { draft: Draft }) {
  const filled = draft.options.filter((o) => o.label.trim());
  const counts = filled.map((_, i) => (i === 0 ? 5 : i === 1 ? 3 : 1));
  const total = counts.reduce((a, b) => a + b, 0);
  const barLen = 20;
  const [filledChar, emptyChar] = barChars(draft.barStyle);

  const lines = filled.map((o, i) => {
    if (draft.resultsStyle === "SIMPLE") return `${o.emoji} **${o.label}**`;
    if (draft.isPrivate) return `${o.emoji} **${o.label}**\n${emptyChar.repeat(barLen)} · 🔒 hidden`;
    const pct = total ? Math.round((counts[i] / total) * 100) : 0;
    const on = total ? Math.round((pct / 100) * barLen) : 0;
    return `${o.emoji} **${o.label}** — ${counts[i]} vote${counts[i] === 1 ? "" : "s"} (${pct}%)\n${filledChar.repeat(on)}${emptyChar.repeat(barLen - on)}`;
  });
  const endsAt = Math.floor(Date.now() / 1000) + (Number(draft.hours) || 0) * 3600 + (Number(draft.minutes) || 0) * 60;
  let status = draft.isPrivate
    ? "🔒 Results hidden — reaction counts on this message are still visible to anyone, as usual on Discord"
    : draft.durationMode === "TIMER"
      ? `⏱️ Ends <t:${endsAt}:R>`
      : "🖐 Open until a staff member stops it";
  if (draft.allowWriteIn) status += " · Click ✍️ Write In below to submit your own answer";
  if (draft.allowLockIn) status += " · Click 🔒 Lock In once you're done to make your answer final";

  return (
    <DiscordMessage>
      <DiscordEmbed
        color={draft.color || "#00E5FF"}
        title={`🗳️ ${draft.question || "Your question here"}`}
        description={filled.length ? [lines.join("\n\n"), status].join("\n\n") : "*Add some options to see them here.*"}
        footer={`${total} vote${total === 1 ? "" : "s"} total`}
      />
      {/* The bot reacts with each option's emoji; members vote by clicking them. */}
      <div className="flex flex-wrap gap-1">
        {filled.map((o, i) => (
          <span key={i} className="inline-flex items-center gap-1.5 rounded-lg bg-[#2b2d31] border border-transparent px-1.5 py-0.5 text-sm text-[#dbdee1]">
            <DiscordMarkdown inline text={o.emoji} />
            <span className="text-xs font-semibold">{counts[i] + 1}</span>
          </span>
        ))}
      </div>
      {(draft.allowWriteIn || draft.allowLockIn) && (
        <DiscordButtonRow>
          {draft.allowWriteIn && <DiscordButton label="✍️ Write In" />}
          {draft.allowLockIn && <DiscordButton label="🔒 Lock In" style="danger" />}
        </DiscordButtonRow>
      )}
    </DiscordMessage>
  );
}

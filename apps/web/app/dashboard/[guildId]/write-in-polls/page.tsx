"use client";

import { useEffect, useMemo, useState } from "react";
import {
  WIP_COLORS,
  WIP_DEFAULTS,
  WIP_LIMITS,
  WIP_TOP,
  WIP_ZONES,
  wipFooter,
  wipGroups,
  wipHowTo,
  wipPingText,
  wipResultsText,
  wipTextKey,
  wipTimeKey,
  wipTimeLabel,
  type WipInput,
} from "@spartacus/shared";
import { api, type WipRow } from "../../../../lib/api";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { RolesPicker } from "../../../../components/ui/RolesPicker";
import { PageGuideButton } from "../../../../components/nav/PageGuideButton";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../../../../components/ui/DiscordPreview";

// Posts & Stats › Write-in Polls: members type (or pick a day and time for)
// their own answer, and one results embed counts matching answers together.

const label = "text-[11px] uppercase tracking-wider text-slate-500 font-semibold block mb-1.5";
const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const hint = "text-xs text-slate-500";
const button = "text-sm px-3 py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/30 transition-colors disabled:opacity-40";
const small = "text-xs px-2.5 py-1.5 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/30 transition-colors disabled:opacity-40";

const SWITCHES: Array<[keyof WipInput, string, string]> = [
  ["oneEach", "One answer each", "Answering again changes their answer. Off: people can add more than one different answer."],
  ["names", "Show who answered", "@names under each answer in the results (mentions in embeds never ping)."],
  ["live", "Live updates", "Results change the moment someone answers. Off: answers are saved, and results change when you tap 🔄 Update now."],
  ["hideResults", "Hide results until it closes", "Members only see how many answered, so early answers don't sway the rest."],
];

// Made up, to show the layout in the preview.
const SAMPLE_USERS: Record<string, string> = { "100000000000000001": "Raven", "100000000000000002": "Kodiak", "100000000000000003": "Mara", "100000000000000004": "ZeroDrop", "100000000000000005": "Bricks" };
const SAMPLE_PICKS: Array<[number, number, string, string]> = [
  [4, 19, "America/New_York", "100000000000000001"],
  [4, 18, "America/Chicago", "100000000000000002"],
  [4, 16, "America/Los_Angeles", "100000000000000003"],
  [5, 12, "America/New_York", "100000000000000004"],
  [3, 20, "America/New_York", "100000000000000005"],
];
const SAMPLE_TEXT: Array<[string, string]> = [
  ["Friday 7pm", "100000000000000001"],
  ["friday 7 PM", "100000000000000002"],
  ["Friday 7:00pm", "100000000000000003"],
  ["Saturday noon", "100000000000000004"],
  ["Thursday night", "100000000000000005"],
];

const ago = (t: string) => {
  const s = Math.round((Date.now() - new Date(t).getTime()) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : new Date(t).toLocaleDateString();
};
const myZone = () => {
  try {
    const z = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return WIP_ZONES.some(([id]) => id === z) ? z : "America/New_York";
  } catch {
    return "America/New_York";
  }
};

export default function WriteInPollsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const draftKey = `wip-draft:${guildId}`;
  const confirm = useConfirm();
  const [d, setD] = useState<WipInput>(WIP_DEFAULTS);
  const [rows, setRows] = useState<WipRow[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [zone, setZone] = useState("America/New_York");
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [detailMsg, setDetailMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setZone(myZone());
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) || "null");
      if (saved && typeof saved === "object") setD({ ...WIP_DEFAULTS, ...saved });
    } catch {}
    const load = () => api.getWriteInPolls(guildId).then((v) => setRows(v.polls)).catch(() => setRows((r) => r ?? []));
    load();
    // New answers come in from Discord while the page is open.
    const t = setInterval(() => !document.hidden && load(), 15_000);
    return () => clearInterval(t);
  }, [guildId, draftKey]);

  useEffect(() => {
    try {
      localStorage.setItem(draftKey, JSON.stringify(d));
    } catch {}
  }, [draftKey, d]);

  const set = (p: Partial<WipInput>) => setD((x) => ({ ...x, ...p }));
  const missing = [
    !d.title.trim() && "Type a title",
    d.title.trim().length > WIP_LIMITS.title && "Shorten the title",
    d.question.trim().length > WIP_LIMITS.question && "Shorten the question",
    !d.channelId && "Pick the channel to post in",
  ].filter(Boolean) as string[];

  async function post() {
    setBusy("post");
    setResult(null);
    try {
      const v = await api.postWriteInPoll(guildId, d);
      setRows(v.polls);
      setSel(v.id ?? null);
      setPicked([]);
      setResult({ ok: true, text: "Posted. It's in the channel now." });
      setD({ ...WIP_DEFAULTS, channelId: d.channelId, color: d.color, mode: d.mode });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "Couldn't post it. Try again." });
    } finally {
      setBusy("");
    }
  }

  async function act(key: string, run: () => Promise<{ polls: WipRow[]; warning?: string }>, ok: string) {
    setBusy(key);
    setDetailMsg(null);
    try {
      const v = await run();
      setRows(v.polls);
      setDetailMsg(v.warning ? { ok: false, text: v.warning } : { ok: true, text: ok });
    } catch (e) {
      setDetailMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't change it. Try again." });
    } finally {
      setBusy("");
    }
  }

  // The preview: made-up answers in the picked mode.
  const sample = useMemo(
    () =>
      d.mode === "time"
        ? SAMPLE_PICKS.map(([day, h, z, id]) => ({ userId: id, name: SAMPLE_USERS[id], key: wipTimeKey(day, h, z), label: "" }))
        : SAMPLE_TEXT.map(([t, id]) => ({ userId: id, name: SAMPLE_USERS[id], key: wipTextKey(t), label: t })),
    [d.mode],
  );
  const sampleGroups = wipGroups(sample);
  const sampleText = wipResultsText(sampleGroups, { top: d.top, names: d.names });

  const p = rows?.find((r) => r.id === sel) ?? null;
  const groups = p ? wipGroups(p.votes, p.merges) : [];
  const labelOf = (key: string, fallback: string) => (key.startsWith("T") ? wipTimeLabel(key, zone) : fallback);

  return (
    <div className="max-w-6xl">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">✍️ Write-in Polls</h1>
          <p className="text-slate-400 text-sm mt-1">Members fill in their own answer. One results embed counts matching answers together and keeps updating.</p>
        </div>
        <PageGuideButton guildId={guildId} inline />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] items-start">
        <div className="space-y-4 min-w-0">
          <NeonCard>
            <p className="font-medium">✏️ Make a write-in poll</p>
            <p className={`${hint} mb-3`}>Members see the title and question, with a button to add their answer.</p>
            <label className="block">
              <span className={label}>Title</span>
              <input className={field} value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="Next wipe: when do we start?" />
            </label>
            <label className="block mt-2">
              <span className={label}>Question</span>
              <textarea className={`${field} min-h-[80px]`} value={d.question} onChange={(e) => set({ question: e.target.value })} placeholder="What's the best day and time to start the next server wipe? The first 24 hours decide who gets the head start." />
              <p className={`text-[11px] text-right mt-0.5 tabular-nums ${d.question.trim().length > WIP_LIMITS.question ? "text-rose-300" : "text-slate-500"}`}>
                {d.question.trim().length}/{WIP_LIMITS.question}
              </p>
            </label>

            <span className={`${label} mt-2`}>How people answer</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["time", "🕒 Day & time", "They pick a day, a time and their time zone. The bot converts it, so the same moment counts together."],
                  ["text", "✍️ Free text", "They type anything. \"Friday 7pm\" and \"friday 7 PM\" count as one answer."],
                ] as const
              ).map(([v, n, desc]) => (
                <button key={v} type="button" aria-pressed={d.mode === v} onClick={() => set({ mode: v })} className={`text-left rounded-lg border p-2.5 transition-colors ${d.mode === v ? "border-neon-blue bg-neon-blue/10" : "border-white/10 hover:border-white/25"}`}>
                  <span className="block font-semibold text-sm">{n}</span>
                  <span className={hint}>{desc}</span>
                </button>
              ))}
            </div>

            <div className="grid sm:grid-cols-2 gap-3 mt-4">
              <div>
                <span className={label}>Post it in</span>
                <ChannelSelect guildId={guildId} value={d.channelId || null} onChange={(id) => set({ channelId: id || "" })} placeholder="Pick a channel" />
              </div>
              <label className="block">
                <span className={label}>Button words</span>
                <input className={field} value={d.button} maxLength={WIP_LIMITS.button} onChange={(e) => set({ button: e.target.value })} placeholder="Add your answer" />
              </label>
            </div>

            <span className={`${label} mt-4`}>Ping when it&apos;s posted (optional)</span>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {(
                [
                  [null, "No @everyone"],
                  ["everyone", "@everyone"],
                  ["here", "@here"],
                ] as const
              ).map(([v, n]) => (
                <button key={n} type="button" aria-pressed={d.pingAll === v} onClick={() => set({ pingAll: v })} className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${d.pingAll === v ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300 hover:border-white/25"}`}>
                  {n}
                </button>
              ))}
            </div>
            <RolesPicker guildId={guildId} value={d.pingRoleIds} onChange={(pingRoleIds) => set({ pingRoleIds })} empty="No roles pinged." add="Add a role to ping…" />
            <p className={`${hint} mt-1`}>Pinged once, when it&apos;s posted. Answers and updates never ping again.</p>

            <div className="grid sm:grid-cols-2 gap-3 mt-4">
              <div>
                <span className={label}>Color</span>
                <div className="flex gap-2">
                  {WIP_COLORS.map((c) => (
                    <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={d.color === c} onClick={() => set({ color: c })} className={`w-7 h-7 rounded-full border-2 ${d.color === c ? "border-white" : "border-transparent"}`} style={{ background: c }} />
                  ))}
                </div>
              </div>
              <label className="block">
                <span className={label}>Answers shown in the results</span>
                <select className={field} value={d.top} onChange={(e) => set({ top: Number(e.target.value) })}>
                  {WIP_TOP.map((n) => (
                    <option key={n} value={n}>
                      Top {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid sm:grid-cols-2 gap-2 mt-4">
              {SWITCHES.map(([k, n, desc]) => (
                <label key={k} className="flex items-start gap-3 rounded-lg border border-white/10 p-2.5 cursor-pointer">
                  <ToggleSwitch size="sm" enabled={!!d[k]} onChange={(v) => set({ [k]: v } as Partial<WipInput>)} label={n} />
                  <span>
                    <span className="text-sm font-medium block">{n}</span>
                    <span className={hint}>{desc}</span>
                  </span>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 mt-4">
              <button className="neon-button" disabled={!!busy || missing.length > 0} onClick={post}>
                {busy === "post" ? "Posting…" : "📤 Post it"}
              </button>
              {missing.length > 0 && <span className="text-xs text-amber-200">{missing.join(" · ")}</span>}
            </div>
            {result && <p className={`text-sm mt-2 ${result.ok ? "text-emerald-300" : "text-rose-300"}`}>{result.text}</p>}
          </NeonCard>

          <NeonCard>
            <p className="font-medium">🗂 Your polls</p>
            <p className={`${hint} mb-2`}>Tap one to see every answer, merge answers and change how it works. It refreshes by itself.</p>
            {rows === null ? (
              <p className={hint}>Loading…</p>
            ) : rows.length === 0 ? (
              <p className={hint}>Nothing posted yet. Make one above.</p>
            ) : (
              <div className="space-y-2">
                {rows.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSel(sel === r.id ? null : r.id);
                      setPicked([]);
                      setDetailMsg(null);
                    }}
                    aria-expanded={sel === r.id}
                    className={`w-full text-left rounded-lg border px-3 py-2 flex flex-wrap items-center gap-2 ${sel === r.id ? "border-neon-blue bg-neon-blue/10" : "border-white/10 hover:border-white/25"}`}
                  >
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold text-sm truncate">{r.title}</span>
                      <span className={hint}>
                        {r.mode === "time" ? "🕒 Day & time" : "✍️ Free text"} · {r.votes.length} answer{r.votes.length === 1 ? "" : "s"} · {ago(r.createdAt)}
                      </span>
                    </span>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${r.open ? "bg-emerald-400/15 text-emerald-300" : "bg-rose-400/15 text-rose-300"}`}>{r.open ? "Open" : "Closed"}</span>
                    {r.hideResults && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300">🙈 Results hidden</span>}
                    {!r.live && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-slate-300">⏸ Not live</span>}
                  </button>
                ))}
              </div>
            )}
          </NeonCard>

          {p && (
            <NeonCard>
              <p className="font-medium">{p.title}</p>
              <p className={hint}>
                {p.votes.length} answer{p.votes.length === 1 ? "" : "s"} · {groups.length} different · posted {ago(p.createdAt)}
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button className={button} disabled={!!busy} onClick={() => act("open", () => api.changeWriteInPoll(guildId, p.id, { open: !p.open }), p.open ? "Closed. The results stay, and the button stops taking answers." : "It's taking answers again.")}>
                  {p.open ? "⛔ Close poll" : "▶ Reopen"}
                </button>
                <button className={button} disabled={!!busy} onClick={() => act("hide", () => api.changeWriteInPoll(guildId, p.id, { hideResults: !p.hideResults }), p.hideResults ? "Results are shown now." : "Results are hidden until it closes.")}>
                  {p.hideResults ? "👀 Show results" : "🙈 Hide results until it closes"}
                </button>
                <button className={button} disabled={!!busy} onClick={() => act("names", () => api.changeWriteInPoll(guildId, p.id, { names: !p.names }), p.names ? "@names are hidden now." : "@names show under each answer.")}>
                  {p.names ? "Hide @names" : "Show @names"}
                </button>
                <button className={button} disabled={!!busy} onClick={() => act("live", () => api.changeWriteInPoll(guildId, p.id, { live: !p.live }), p.live ? "Live updates are off. Tap 🔄 Update now when you want the results to change." : "Live updates are on.")}>
                  {p.live ? "⏸ Turn off live updates" : "▶ Turn on live updates"}
                </button>
                <button className={button} disabled={!!busy} onClick={() => act("now", () => api.changeWriteInPoll(guildId, p.id, {}), "The results in Discord are up to date.")}>
                  {busy === "now" ? "Updating…" : "🔄 Update now"}
                </button>
                <button
                  className={`${button} text-rose-300`}
                  disabled={!!busy}
                  onClick={async () => {
                    if (!(await confirm("Delete this poll? Its message is removed from Discord, and the answers are gone.", { title: "Delete", confirmLabel: "Delete", danger: true }))) return;
                    await act("delete", () => api.deleteWriteInPoll(guildId, p.id), "Deleted.");
                    setSel(null);
                  }}
                >
                  🗑 Delete
                </button>
              </div>
              {detailMsg && <p className={`text-sm mt-2 ${detailMsg.ok ? "text-emerald-300" : "text-rose-300"}`}>{detailMsg.text}</p>}

              {p.mode === "time" && (
                <label className="block mt-3 max-w-xs">
                  <span className={label}>Show times in</span>
                  <select className={field} value={zone} onChange={(e) => setZone(e.target.value)}>
                    {WIP_ZONES.map(([id, n]) => (
                      <option key={id} value={id}>
                        {n}
                      </option>
                    ))}
                  </select>
                  <span className={hint}>In Discord, everyone sees the times in their own time zone.</span>
                </label>
              )}

              <span className={`${label} mt-4`}>Results · tap answers that mean the same thing, then merge them</span>
              {groups.length === 0 ? (
                <p className={hint}>No answers yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {groups.map((g, i) => {
                    const share = p.votes.length ? g.votes / p.votes.length : 0;
                    const on = picked.includes(g.key);
                    return (
                      <button
                        key={g.key}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setPicked(on ? picked.filter((k) => k !== g.key) : [...picked, g.key])}
                        className={`w-full text-left rounded-lg border px-3 py-2 ${on ? "border-amber-300 bg-amber-300/10" : "border-white/10 hover:border-white/25"}`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="text-slate-400 text-sm font-semibold w-6">{i + 1}.</span>
                          <span className="flex-1 min-w-0 font-semibold text-sm break-words">{labelOf(g.key, g.label)}</span>
                          <span className="text-xs text-slate-400 tabular-nums">
                            {g.votes} · {Math.round(share * 100)}%
                          </span>
                        </span>
                        <span className="block mt-1.5 h-1.5 rounded-full bg-white/5 overflow-hidden">
                          <span className="block h-full rounded-full bg-amber-300" style={{ width: `${share * 100}%` }} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              <div className="flex flex-wrap gap-2 mt-2">
                <button
                  className={button}
                  disabled={!!busy || picked.length < 2}
                  onClick={async () => {
                    await act("merge", () => api.mergeWriteInAnswers(guildId, p.id, picked), "Merged. Their votes count together now.");
                    setPicked([]);
                  }}
                >
                  🔗 Merge {picked.length >= 2 ? picked.length : ""} selected
                </button>
                {Object.keys(p.merges).length > 0 && (
                  <button className={button} disabled={!!busy} onClick={() => act("unmerge", () => api.unmergeWriteInAnswers(guildId, p.id), "Merges undone. Every answer counts on its own again.")}>
                    ↩ Undo merges
                  </button>
                )}
              </div>

              <span className={`${label} mt-4`}>Every answer</span>
              <div className="max-h-[420px] overflow-y-auto divide-y divide-white/10">
                {p.votes.length === 0 ? (
                  <p className={hint}>No answers yet.</p>
                ) : (
                  [...p.votes].reverse().map((v) => (
                    <div key={v.id} className="py-2 flex items-center gap-3">
                      <div className="flex-1 min-w-0 text-sm">
                        <span className="rounded px-1 font-semibold bg-[#5865f2]/25 text-[#c9cdfb]">@{v.name}</span>
                        <span className="ml-2 text-slate-200 break-words">{v.label}</span>
                        {v.key.startsWith("T") && <span className={`${hint} ml-2`}>= {wipTimeLabel(v.key, zone)} in your pick above</span>}
                        <span className={`${hint} ml-2`}>{ago(v.at)}</span>
                      </div>
                      <button
                        className={small}
                        disabled={!!busy}
                        aria-label={`Remove ${v.name}'s answer`}
                        onClick={async () => {
                          if (await confirm(`Remove ${v.name}'s answer?`, { title: "Remove answer", confirmLabel: "Remove", danger: true })) await act("rm", () => api.removeWriteInVote(guildId, p.id, v.id), "Answer removed.");
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ))
                )}
              </div>
            </NeonCard>
          )}
        </div>

        <div className="lg:sticky lg:top-20 min-w-0">
          <NeonCard className="!p-3 sm:!p-4">
            <p className="font-medium mb-2">👀 How it looks in Discord</p>
            <div className="rounded-lg bg-[#313338] p-3">
              <DiscordMessage content={wipPingText(d) || undefined} names={{ users: SAMPLE_USERS }}>
                <DiscordEmbed color={d.color} title={`✍️ ${d.title.trim() || "Your title"}`} description={[d.question.trim() || "Your question", `*${wipHowTo(d.mode, d.oneEach)}*`].join("\n\n")} />
                <DiscordEmbed
                  color={d.color}
                  title="📊 Results"
                  names={{ users: SAMPLE_USERS }}
                  description={d.hideResults ? `🙈 Results are hidden until the poll closes.\n**${sample.length}** answers so far.` : sampleText.text}
                  footer={d.hideResults ? undefined : wipFooter({ votes: sample.length, people: sample.length, answers: sampleGroups.length, shown: sampleText.shown, open: true, mode: d.mode })}
                  timestamp
                />
                <div className="mt-2">
                  <DiscordButtonRow>
                    <DiscordButton label={d.button || "Add your answer"} emoji={d.mode === "time" ? "🕒" : "✍️"} style="primary" />
                  </DiscordButtonRow>
                </div>
              </DiscordMessage>
            </div>
            <p className={`${hint} mt-2`}>
              Raven, Kodiak, Mara, ZeroDrop and Bricks are made up, to show the layout.
              {d.mode === "time" ? " Their picks were made in different time zones, and the same moment counts together. Times show in your own time zone, like Discord does." : " \"Friday 7pm\", \"friday 7 PM\" and \"Friday 7:00pm\" count as one answer."}
              {!d.live && " Live updates are off, so results only change when you tap 🔄 Update now."}
            </p>
          </NeonCard>
        </div>
      </div>
    </div>
  );
}

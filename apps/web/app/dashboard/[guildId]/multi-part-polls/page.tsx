"use client";

import { useEffect, useState } from "react";
import {
  MP_CLOSE_HOURS,
  MP_MAX_PARTS,
  mpAnswerText,
  mpCameFrom,
  mpCurrentPart,
  mpFixLinks,
  mpLongest,
  mpMaxOptions,
  mpProblems,
  mpTally,
  type MpAnswer,
  type MpInput,
  type MpPart,
  type MpResults,
} from "@spartacus/shared";
import { api, type MultiPollRow } from "../../../../lib/api";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RolesPicker } from "../../../../components/ui/RolesPicker";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { FormError } from "../../../../components/ui/FormError";
import { PageGuideButton } from "../../../../components/nav/PageGuideButton";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../../../../components/ui/DiscordPreview";
import { StepIntro, Stepper, WizardNav, type WizardStep } from "../../../../components/applications/Wizard";

// Posts & Stats › Multi-part Polls: a vote in parts. Each button can lead to a
// different next question, and any part can take a written answer.

const field = "w-full min-w-0 rounded-lg border border-white/10 bg-base-950 px-3 py-2 text-sm outline-none focus:border-neon-blue/60";
const label = "mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-500";
const small = "rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-300 transition-colors hover:border-white/30 hover:text-white disabled:opacity-40";
const chip = (on: boolean) =>
  `rounded-lg border px-3 py-2 text-left text-sm transition-colors ${on ? "border-neon-blue/60 bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300 hover:border-white/30"}`;

const STEPS: WizardStep[] = [
  { key: "basics", label: "Basics", title: "Name your poll", intro: "The title and short note at the top of the vote, and where it's posted.", tip: "Start from the meeting vote if you're picking a night and time. Every part of it can be changed." },
  { key: "parts", label: "Parts", title: "Questions and where each answer leads", intro: "Each part is one question with buttons. Pick where each button goes next: a later part, or Finish. Turn on “write your own” to let people type an answer.", tip: "Keep it to 2–4 questions on any one path. People finish short votes." },
  { key: "paths", label: "Paths", title: "Check every path", intro: "Every way someone can go through the poll. Fix anything with ⚠️ before posting.", tip: "Every part after the first needs something pointing to it, or nobody will ever see it." },
  { key: "settings", label: "Settings", title: "Results and posting", intro: "Who sees the results, and when the vote closes.", tip: "Live results help people pick a time that already works for others." },
];

let seq = 100;
const newId = () => `p${seq++}`;
const opt = (emoji: string, label: string, next: string) => ({ emoji, label, next });

function meetingVote(): MpInput {
  return {
    title: "Meeting vote",
    intro: "Pick the night, then the time. Can't make either night? Tell us what works instead.",
    channelId: "",
    parts: [
      { id: "p1", q: "Which night works for you this week?", options: [opt("📅", "Wednesday", "p2"), opt("📅", "Thursday", "p2"), opt("👍", "Either night", "p2"), opt("❌", "Neither", "p3")], writeIn: false, writeLabel: "Write my own", writeNext: "end" },
      { id: "p2", q: "What time works best? (Eastern)", options: [opt("🕖", "7 PM", "p4"), opt("🕗", "8 PM", "p4"), opt("🕘", "9 PM", "p4"), opt("🕙", "10 PM", "p4")], writeIn: true, writeLabel: "Another time", writeNext: "p4" },
      { id: "p3", q: "What night would work instead?", options: [opt("🎉", "Friday", "p4"), opt("🌙", "Saturday", "p4"), opt("☀️", "Sunday", "p4")], writeIn: true, writeLabel: "Write my own", writeNext: "p4" },
      { id: "p4", q: "What do you most want to talk about?", options: [opt("🔑", "Getting more access", "end"), opt("📜", "Rules & expectations", "end"), opt("📣", "Growing the server", "end"), opt("🎮", "Keeping members active", "end")], writeIn: true, writeLabel: "My own idea", writeNext: "end" },
    ],
    results: "live",
    change: true,
    names: true,
    closeHours: 48,
    pingRoleIds: [],
    color: "#f2b33d",
  };
}
function blank(): MpInput {
  return { ...meetingVote(), title: "", intro: "", parts: [{ id: "p1", q: "", options: [opt("🔘", "", "end"), opt("🔘", "", "end")], writeIn: false, writeLabel: "Write my own", writeNext: "end" }] };
}
const closeLabel = (h: number) => (h === 0 ? "Never" : h < 24 ? `${h} hours` : h === 168 ? "1 week" : `${h / 24} day${h === 24 ? "" : "s"}`);

function Switch({ title, hint, on, onChange }: { title: string; hint: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-white/5 py-2.5 last:border-0">
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-slate-500">{hint}</p>
      </div>
      <ToggleSwitch enabled={on} onChange={onChange} label={title} />
    </div>
  );
}

function TargetSelect({ parts, from, value, onChange }: { parts: MpPart[]; from: number; value: string; onChange: (v: string) => void }) {
  return (
    <select className={field} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Then go to">
      {parts.map((p, j) =>
        j > from ? (
          <option key={p.id} value={p.id}>
            Part {j + 1}: {(p.q || "(no question)").slice(0, 28)}
          </option>
        ) : null
      )}
      <option value="end">✅ Finish</option>
    </select>
  );
}

/** A working copy of the vote: tap through it like a member would. */
function TryIt({ d }: { d: MpInput }) {
  const [answers, setAnswers] = useState<MpAnswer[]>([]);
  const [text, setText] = useState("");
  const [writing, setWriting] = useState(false);
  const part = mpCurrentPart(d.parts, answers);
  const done = answers.length > 0 && !part;
  const go = (a: MpAnswer) => {
    setAnswers([...answers, a]);
    setWriting(false);
    setText("");
  };
  return (
    <div className="space-y-3">
      <DiscordMessage>
        <DiscordEmbed color={d.color} title={`🗳️ ${d.title || "Your poll"}`} description={`${d.intro ? d.intro + "\n\n" : ""}*Tap Vote. Your answers decide the next question.*`} footer={`0 people voted · ${d.change ? "You can change your vote" : "One vote each"}`} />
        <div className="mt-2">
          <DiscordButtonRow>
            <button type="button" onClick={() => setAnswers([])}>
              <DiscordButton label="Vote" emoji="🗳️" style="primary" />
            </button>
          </DiscordButtonRow>
        </div>
      </DiscordMessage>
      <DiscordMessage ephemeral content={done ? `✅ **Your vote is in. Thanks!**\n${answers.map((a) => `• ${mpAnswerText(a)}`).join("\n")}` : part ? `**Question ${answers.length + 1}**${answers.length ? `\n-# ${answers.map(mpAnswerText).join(" → ")}` : ""}\n### ${part.q || "(no question)"}` : "Add a part to try it."}>
        {part && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {part.options.map((o, k) => (
                <button key={k} type="button" onClick={() => go({ partId: part.id, label: o.label })}>
                  <DiscordButton label={`${o.emoji ? o.emoji + " " : ""}${o.label || "(blank)"}`} style="primary" />
                </button>
              ))}
              {part.writeIn && (
                <button type="button" onClick={() => setWriting(true)}>
                  <DiscordButton label={`✏️ ${part.writeLabel}`} style="secondary" />
                </button>
              )}
            </div>
            {writing && (
              <div className="flex gap-2">
                <input className={field} autoFocus value={text} maxLength={100} placeholder="Type your answer" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && text.trim() && go({ partId: part.id, text: text.trim() })} />
                <button type="button" className={small} disabled={!text.trim()} onClick={() => go({ partId: part.id, text: text.trim() })}>
                  Submit
                </button>
              </div>
            )}
            {answers.length > 0 && (
              <button type="button" onClick={() => setAnswers(answers.slice(0, -1))}>
                <DiscordButton label="← Back" style="secondary" />
              </button>
            )}
          </div>
        )}
        {done && (
          <button type="button" className="mt-2" onClick={() => setAnswers([])}>
            <DiscordButton label="🔁 Change my vote" style="secondary" />
          </button>
        )}
      </DiscordMessage>
      <p className="text-xs text-slate-500">Tap the buttons to try every path. Nothing is sent to Discord until you post it.</p>
    </div>
  );
}

function Builder({ guildId, onClose, onPosted }: { guildId: string; onClose: () => void; onPosted: (msg: string) => void }) {
  const [d, setD] = useState<MpInput>(meetingVote);
  const [step, setStep] = useState(0);
  const [done, setDone] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (c: Partial<MpInput>) => setD((x) => ({ ...x, ...c }));
  const setParts = (parts: MpPart[]) => setD((x) => ({ ...x, parts: mpFixLinks(parts) }));
  const patchPart = (i: number, c: Partial<MpPart>) => setParts(d.parts.map((p, j) => (j === i ? { ...p, ...c } : p)));
  const key = STEPS[step].key;
  const problems = mpProblems(d.parts);

  function blockerFor(k: string): string | null {
    if (k === "basics") return !d.title.trim() ? "Give the poll a title." : !d.channelId ? "Pick a channel to post it in." : null;
    if (k === "parts" || k === "paths") return problems[0] ?? null;
    return null;
  }
  const go = (i: number) => {
    setDone((s) => new Set(s).add(step));
    setStep(i);
  };

  function movePart(i: number, by: number) {
    const j = i + by;
    const next = [...d.parts];
    [next[i], next[j]] = [next[j], next[i]];
    setParts(next);
  }
  function removePart(i: number) {
    const gone = d.parts[i].id;
    setParts(
      d.parts
        .filter((_, j) => j !== i)
        .map((p) => ({ ...p, options: p.options.map((o) => (o.next === gone ? { ...o, next: "end" } : o)), writeNext: p.writeNext === gone ? "end" : p.writeNext }))
    );
  }

  async function post() {
    const bad = STEPS.map((s) => blockerFor(s.key)).find(Boolean);
    if (bad) return setError(bad);
    setBusy(true);
    setError(null);
    try {
      const r = await api.postMultiPoll(guildId, d);
      onPosted(r.warning ? `⚠️ ${r.warning}` : "✅ Posted! Try the Vote button in Discord.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't post it.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <NeonCard>
      <div className="mb-3 flex items-center justify-between">
        <p className="font-semibold">🔀 New multi-part poll</p>
        <button type="button" onClick={onClose} className={small}>
          Close
        </button>
      </div>
      <Stepper steps={STEPS} current={step} done={done} onGo={go} />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_440px]">
        <div className="min-w-0 space-y-4">
          <StepIntro steps={STEPS} current={step} />

          {key === "basics" && (
            <NeonCard>
              <span className={label}>Start from</span>
              <div className="mb-3 flex flex-wrap gap-2">
                <button type="button" className={chip(false)} onClick={() => setD({ ...meetingVote(), channelId: d.channelId, pingRoleIds: d.pingRoleIds })}>
                  📅 Meeting vote (night → time → topic)
                </button>
                <button type="button" className={chip(false)} onClick={() => setD({ ...blank(), channelId: d.channelId, pingRoleIds: d.pingRoleIds })}>
                  ✏️ Start blank
                </button>
              </div>
              <span className={label}>Title</span>
              <input className={field} value={d.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} placeholder="Like: Meeting vote" />
              <span className={`${label} mt-3`}>Short note</span>
              <textarea className={field} rows={2} value={d.intro} maxLength={2000} onChange={(e) => set({ intro: e.target.value })} />
              <span className={`${label} mt-3`}>Post in</span>
              <ChannelSelect guildId={guildId} value={d.channelId || null} onChange={(id) => set({ channelId: id || "" })} placeholder="Pick a channel" />
              <span className={`${label} mt-3`}>Ping (only when it's first posted)</span>
              <RolesPicker guildId={guildId} value={d.pingRoleIds} onChange={(pingRoleIds) => set({ pingRoleIds })} empty="No roles pinged." add="Add a role to ping…" />
              <span className={`${label} mt-3`}>Colour</span>
              <div className="flex gap-2">
                {["#f2b33d", "#FF6B1A", "#5865f2", "#23a55a", "#ECE6DA"].map((c) => (
                  <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={d.color === c} onClick={() => set({ color: c })} className={`h-7 w-7 rounded-full ${d.color === c ? "ring-2 ring-white ring-offset-2 ring-offset-base-950" : ""}`} style={{ background: c }} />
                ))}
              </div>
            </NeonCard>
          )}

          {key === "parts" && (
            <div className="space-y-3">
              {d.parts.map((p, i) => {
                const from = mpCameFrom(d.parts, p.id);
                const full = p.options.length >= mpMaxOptions(p);
                return (
                  <NeonCard key={p.id}>
                    <div className="flex items-center gap-2">
                      <span className="rounded-md bg-neon-blue/15 px-2 py-0.5 text-xs font-bold text-neon-blue">Part {i + 1}</span>
                      <input className={field} value={p.q} maxLength={100} placeholder="Type the question" onChange={(e) => patchPart(i, { q: e.target.value })} aria-label={`Part ${i + 1} question`} />
                      <button type="button" className={small} disabled={!i} onClick={() => movePart(i, -1)} aria-label="Move up">
                        ↑
                      </button>
                      <button type="button" className={small} disabled={i === d.parts.length - 1} onClick={() => movePart(i, 1)} aria-label="Move down">
                        ↓
                      </button>
                      <button type="button" className={`${small} text-red-300`} disabled={d.parts.length < 2} onClick={() => removePart(i)} aria-label="Remove part">
                        ✕
                      </button>
                    </div>
                    <p className={`mt-1.5 text-xs ${i > 0 && !from.length ? "text-amber-300" : "text-slate-500"}`}>
                      {i === 0 ? "▶ Everyone starts here" : from.length ? `Shown after: ${from.join(", ")}` : "⚠️ Nothing leads here yet. Pick this part in a “then” box above."}
                    </p>
                    <div className="mt-2 space-y-1.5">
                      {p.options.map((o, k) => (
                        <div key={k} className="grid grid-cols-[52px_minmax(0,1fr)_16px_minmax(0,180px)_32px] items-center gap-1.5">
                          <input className={field} value={o.emoji} maxLength={8} onChange={(e) => patchPart(i, { options: p.options.map((x, j) => (j === k ? { ...x, emoji: e.target.value } : x)) })} aria-label="Emoji" />
                          <input className={field} value={o.label} maxLength={80} placeholder="Button text" onChange={(e) => patchPart(i, { options: p.options.map((x, j) => (j === k ? { ...x, label: e.target.value } : x)) })} aria-label={`Button ${k + 1}`} />
                          <span className="text-center text-slate-500">→</span>
                          <TargetSelect parts={d.parts} from={i} value={o.next} onChange={(next) => patchPart(i, { options: p.options.map((x, j) => (j === k ? { ...x, next } : x)) })} />
                          <button type="button" className={`${small} text-red-300`} onClick={() => patchPart(i, { options: p.options.filter((_, j) => j !== k) })} aria-label="Remove button">
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={full}
                      onClick={() => patchPart(i, { options: [...p.options, opt("🔘", "", d.parts[i + 1]?.id ?? "end")] })}
                      className="mt-2 w-full rounded-lg border border-dashed border-white/15 py-1.5 text-sm text-slate-400 hover:border-neon-blue/50 hover:text-neon-blue disabled:opacity-40"
                    >
                      {full ? `5 buttons is the most for one part${p.writeIn ? " (counting ✏️)" : ""}` : `+ Add a button (${p.options.length}/${mpMaxOptions(p)})`}
                    </button>
                    <div className="mt-3 border-t border-dashed border-white/10 pt-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium">✏️ Let them write their own answer</p>
                          <p className="text-xs text-slate-500">Adds a button that opens a text box</p>
                        </div>
                        <ToggleSwitch enabled={p.writeIn} disabled={!p.writeIn && p.options.length > 4} onChange={(writeIn) => patchPart(i, { writeIn })} label={`Part ${i + 1} write your own`} />
                      </div>
                      {p.writeIn && (
                        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_16px_minmax(0,180px)] items-center gap-1.5">
                          <input className={field} value={p.writeLabel} maxLength={80} onChange={(e) => patchPart(i, { writeLabel: e.target.value })} aria-label="Write-in button text" />
                          <span className="text-center text-slate-500">→</span>
                          <TargetSelect parts={d.parts} from={i} value={p.writeNext} onChange={(writeNext) => patchPart(i, { writeNext })} />
                        </div>
                      )}
                      {!p.writeIn && p.options.length > 4 && <p className="mt-1 text-xs text-slate-500">Remove a button first: 5 is the most, counting ✏️.</p>}
                    </div>
                  </NeonCard>
                );
              })}
              <button
                type="button"
                disabled={d.parts.length >= MP_MAX_PARTS}
                onClick={() => setParts([...d.parts, { id: newId(), q: "", options: [opt("🔘", "", "end")], writeIn: false, writeLabel: "Write my own", writeNext: "end" }])}
                className="w-full rounded-lg border border-dashed border-white/15 py-2 text-sm text-neon-blue hover:border-neon-blue/50 disabled:opacity-40"
              >
                + Add a part ({d.parts.length}/{MP_MAX_PARTS})
              </button>
            </div>
          )}

          {key === "paths" && (
            <div className="space-y-2">
              {d.parts.map((p, i) => {
                const from = mpCameFrom(d.parts, p.id);
                const nameOf = (id: string) => (id === "end" ? "✅ Finish" : `Part ${d.parts.findIndex((x) => x.id === id) + 1}`);
                return (
                  <NeonCard key={p.id}>
                    <p className="font-medium">
                      <span className="mr-2 rounded-md bg-neon-blue/15 px-2 py-0.5 text-xs font-bold text-neon-blue">Part {i + 1}</span>
                      {p.q || "(no question)"}
                    </p>
                    <p className={`mt-1 text-xs ${i > 0 && !from.length ? "text-amber-300" : "text-slate-500"}`}>{i === 0 ? "▶ Everyone starts here" : from.length ? `Reached from: ${from.join(", ")}` : "⚠️ Nothing leads here"}</p>
                    <ul className="mt-2 space-y-0.5 text-sm">
                      {p.options.map((o, k) => (
                        <li key={k}>
                          {o.emoji} {o.label || "(blank)"} <span className="text-slate-500">→</span> <span className={o.next === "end" ? "text-emerald-400" : "text-neon-blue"}>{nameOf(o.next)}</span>
                        </li>
                      ))}
                      {p.writeIn && (
                        <li>
                          ✏️ {p.writeLabel} <span className="text-slate-500">→</span> <span className={p.writeNext === "end" ? "text-emerald-400" : "text-neon-blue"}>{nameOf(p.writeNext)}</span>
                        </li>
                      )}
                    </ul>
                  </NeonCard>
                );
              })}
              <p className={`rounded-lg border px-3 py-2 text-sm ${problems.length ? "border-amber-400/40 bg-amber-400/5 text-amber-200" : "border-emerald-500/40 bg-emerald-500/5 text-emerald-300"}`}>
                {problems.length ? problems.map((x) => `⚠️ ${x}`).join("  ") : `✅ Every path ends. The longest path asks ${mpLongest(d.parts)} question${mpLongest(d.parts) === 1 ? "" : "s"}.`}
              </p>
            </div>
          )}

          {key === "settings" && (
            <NeonCard>
              <span className={label}>Who sees the results</span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {(
                  [
                    ["live", "Everyone, live", "Counts update on the post"],
                    ["closed", "After it closes", "Hidden until then"],
                    ["staff", "Staff only", "Only on this page"],
                  ] as Array<[MpResults, string, string]>
                ).map(([k, t, h]) => (
                  <button key={k} type="button" aria-pressed={d.results === k} onClick={() => set({ results: k })} className={chip(d.results === k)}>
                    <span className="block font-medium">{t}</span>
                    <span className="block text-xs text-slate-500">{h}</span>
                  </button>
                ))}
              </div>
              <span className={`${label} mt-4`}>Closes after</span>
              <div className="flex flex-wrap gap-2">
                {MP_CLOSE_HOURS.map((h) => (
                  <button key={h} type="button" aria-pressed={d.closeHours === h} onClick={() => set({ closeHours: h })} className={chip(d.closeHours === h)}>
                    {closeLabel(h)}
                  </button>
                ))}
              </div>
              <div className="mt-3">
                <Switch title="Let people change their vote" hint="Voting again replaces their old answers" on={d.change} onChange={(change) => set({ change })} />
                <Switch title="Show names on this page" hint="See who picked what. Members never see names in Discord" on={d.names} onChange={(names) => set({ names })} />
              </div>
              <p className="mt-2 text-xs text-slate-500">Written answers that match (“friday”, “Friday!”) are counted together.</p>
            </NeonCard>
          )}
          <FormError message={error} />
        </div>
        <aside className="min-w-0 xl:sticky xl:top-4 xl:self-start">
          <p className="mb-2 flex justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <span>Try it</span>
            <span className="text-emerald-400">● Live</span>
          </p>
          <TryIt d={d} />
        </aside>
      </div>
      <WizardNav
        index={step}
        total={STEPS.length}
        nextLabel={STEPS[step + 1]?.label}
        blocker={blockerFor(key)}
        busy={busy}
        finishLabel="🗳️ Post the vote"
        onBack={() => setStep((s) => Math.max(0, s - 1))}
        onNext={() => go(step + 1)}
        onFinish={post}
      />
    </NeonCard>
  );
}

function Results({ guildId, p, onChange }: { guildId: string; p: MultiPollRow; onChange: (polls: MultiPollRow[], note?: string) => void }) {
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);
  const tally = mpTally(p.parts, p.votes);
  const act = async (fn: () => Promise<{ polls: MultiPollRow[]; warning?: string }>, ok: string) => {
    setBusy(true);
    try {
      const r = await fn();
      onChange(r.polls, r.warning ? `⚠️ ${r.warning}` : ok);
    } catch (e) {
      onChange([], `⚠️ ${e instanceof Error ? e.message : "That didn't work."}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <NeonCard>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-lg font-semibold">🗳️ {p.title}</p>
          <p className="text-xs text-slate-500">
            {p.votes.length} {p.votes.length === 1 ? "person" : "people"} voted · {p.open ? (p.closesAt ? `closes ${new Date(p.closesAt).toLocaleString()}` : "open") : "closed"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={small} disabled={busy} onClick={() => act(() => api.changeMultiPoll(guildId, p.id, { open: !p.open }), p.open ? "Closed." : "Reopened.")}>
            {p.open ? "🔒 Close" : "🔓 Reopen"}
          </button>
          <select className="rounded-lg border border-white/10 bg-base-950 px-2 py-1 text-xs" value={p.results} onChange={(e) => act(() => api.changeMultiPoll(guildId, p.id, { results: e.target.value as MpResults }), "Saved.")} aria-label="Who sees results">
            <option value="live">Results: everyone, live</option>
            <option value="closed">Results: after it closes</option>
            <option value="staff">Results: staff only</option>
          </select>
          <button type="button" className={small} disabled={busy} onClick={() => act(() => api.changeMultiPoll(guildId, p.id, {}), "Updated in Discord.")}>
            🔄 Update now
          </button>
          <button
            type="button"
            className={`${small} text-red-300`}
            disabled={busy}
            onClick={async () => {
              if (await confirm("Delete this poll? Its message is removed from Discord, and the votes are gone.", { title: "Delete", confirmLabel: "Delete", danger: true }))
                await act(() => api.deleteMultiPoll(guildId, p.id), "Deleted.");
            }}
          >
            Delete
          </button>
        </div>
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        {p.parts.map((part, i) => {
          const t = tally[i];
          const max = Math.max(1, t.total);
          return (
            <div key={part.id} className="rounded-lg border border-white/10 bg-base-900/60 p-3">
              <p className="text-sm font-medium">
                <span className="mr-1 text-xs text-neon-blue">Part {i + 1}</span> {part.q} <span className="text-xs text-slate-500">· {t.total} answered</span>
              </p>
              {t.options.map((o) => (
                <div key={o.label} className="mt-1.5">
                  <div className="flex justify-between text-sm">
                    <span>
                      {o.emoji} {o.label}
                    </span>
                    <span className="text-slate-400">{o.count}</span>
                  </div>
                  <div className="h-1.5 rounded bg-white/5">
                    <div className="h-full rounded bg-neon-blue" style={{ width: `${(o.count / max) * 100}%` }} />
                  </div>
                  {p.names && o.who.length > 0 && <p className="text-xs text-slate-500">{o.who.join(", ")}</p>}
                </div>
              ))}
              {part.writeIn && (
                <div className="mt-2">
                  <p className="text-xs text-slate-500">✏️ Written answers{t.written.length ? "" : ": none yet"}</p>
                  {t.written.map((w) => (
                    <p key={w.shown} className="text-sm">
                      “{w.shown}” <span className="text-slate-400">×{w.count}</span>
                      {p.names && <span className="text-xs text-slate-500"> · {w.who.join(", ")}</span>}
                    </p>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {p.votes.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-neon-blue">Every vote ({p.votes.length})</summary>
          <table className="mt-2 w-full text-sm">
            <tbody>
              {p.votes.map((v) => (
                <tr key={v.id} className="border-t border-white/5 align-top">
                  <td className="py-1.5 pr-3">{p.names ? v.name : "Someone"}</td>
                  <td className="py-1.5 pr-3 text-slate-300">{v.answers.map(mpAnswerText).join(" → ")}</td>
                  <td className="py-1.5 text-right">
                    <button
                      type="button"
                      className={`${small} text-red-300`}
                      onClick={async () => {
                        if (await confirm(`Remove ${p.names ? v.name : "this"}'s vote?`, { title: "Remove vote", confirmLabel: "Remove", danger: true }))
                          await act(() => api.removeMultiPollVote(guildId, p.id, v.id), "Vote removed.");
                      }}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </NeonCard>
  );
}

export default function MultiPartPollsPage({ params }: { params: { guildId: string } }) {
  const { guildId } = params;
  const [polls, setPolls] = useState<MultiPollRow[] | null>(null);
  const [making, setMaking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () =>
    api
      .getMultiPolls(guildId)
      .then((r) => setPolls(r.polls))
      .catch((e: Error) => setError(e.message || "Couldn't load polls."));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  return (
    <div className="max-w-6xl">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">🔀 Multi-part Polls</h1>
          <p className="mt-1 text-sm text-slate-400">A vote in parts. Each answer can lead to a different next question, and any part can take a written answer.</p>
        </div>
        <PageGuideButton guildId={guildId} inline />
      </div>
      {note && <p className="mb-3 rounded-lg border border-white/10 bg-base-900/60 px-3 py-2 text-sm">{note}</p>}
      <FormError message={error} />
      {making ? (
        <Builder
          guildId={guildId}
          onClose={() => setMaking(false)}
          onPosted={(msg) => {
            setMaking(false);
            setNote(msg);
            void load();
          }}
        />
      ) : (
        <div className="space-y-4">
          <NeonCard>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">Your multi-part polls</p>
                <p className="text-xs text-slate-500">Results update here as people vote.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNote(null);
                  setMaking(true);
                }}
                className="rounded-lg bg-[#f2b33d] px-4 py-2 text-sm font-semibold text-[#141922] hover:brightness-110"
              >
                + New multi-part poll
              </button>
            </div>
            {polls === null && !error && <p className="mt-3 text-sm text-slate-500">Loading…</p>}
            {polls?.length === 0 && <p className="mt-3 text-sm text-slate-500">None yet. Start with the meeting vote: night, then time, then topic.</p>}
          </NeonCard>
          {polls?.map((p) => (
            <Results
              key={p.id}
              guildId={guildId}
              p={p}
              onChange={(next, msg) => {
                if (next.length || msg?.startsWith("Deleted")) setPolls(next);
                setNote(msg ?? null);
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

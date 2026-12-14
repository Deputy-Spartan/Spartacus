"use client";

import { useEffect, useState } from "react";
import { QN_COLORS, QN_DEFAULTS, QN_LIMITS, QN_MAX_QUESTIONS, qnAnswerFields, qnAnswersFooter, qnPingText, qnPostBody, qnPostFooter, type QnInput } from "@spartacus/shared";
import { api, type QnRow } from "../../../../lib/api";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { RolesPicker } from "../../../../components/ui/RolesPicker";
import { PageGuideButton } from "../../../../components/nav/PageGuideButton";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../../../../components/ui/DiscordPreview";

// Posts & Stats › Questionnaires: up to 5 questions with an Answer button.
// Answers collect in one embed the bot keeps editing, shown to everyone or
// kept for staff, and can be locked so nobody changes theirs.

const label = "text-[11px] uppercase tracking-wider text-slate-500 font-semibold block mb-1.5";
const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const hint = "text-xs text-slate-500";
const button = "text-sm px-3 py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/30 transition-colors disabled:opacity-40";
const small = "text-xs px-2.5 py-1.5 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/30 transition-colors disabled:opacity-40";

const START: QnInput = { ...QN_DEFAULTS, questions: [{ q: "", long: true }] };

const SWITCHES: Array<[keyof QnInput, string, string]> = [
  ["live", "Live updates", "The answers embed updates the moment someone answers. Off: answers are saved, and the embed changes when you tap 🔄 Update now."],
  ["oneEach", "One answer each", "Answering again changes their answer instead of adding another."],
  ["locked", "Lock answers", "Once sent, an answer can't be changed. They get one shot."],
  ["names", "Show @names to everyone", "Off: the public embed shows Answer #1, #2… The staff copy always shows who."],
  ["showCount", "Answer count on the post", "The post shows how many answers so far."],
  ["dmCopy", "Copy in their DMs", "Sends people a copy of what they answered."],
];

function Count({ n, max }: { n: number; max: number }) {
  return <p className={`text-[11px] text-right mt-0.5 tabular-nums ${n > max ? "text-rose-300" : n > max * 0.9 ? "text-amber-300" : "text-slate-500"}`}>{n}/{max}</p>;
}

const ago = (t: string) => {
  const s = Math.round((Date.now() - new Date(t).getTime()) / 1000);
  return s < 60 ? "just now" : s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : new Date(t).toLocaleDateString();
};

export default function QuestionnairesPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const draftKey = `qn-draft:${guildId}`;
  const confirm = useConfirm();
  const [d, setD] = useState<QnInput>(START);
  const [rows, setRows] = useState<QnRow[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [detailMsg, setDetailMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) || "null");
      if (saved && typeof saved === "object") setD({ ...START, ...saved });
    } catch {}
    const load = () => api.getQuestionnaires(guildId).then((v) => setRows(v.questionnaires)).catch(() => setRows((r) => r ?? []));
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

  const set = (p: Partial<QnInput>) => setD((x) => ({ ...x, ...p }));
  const setQ = (i: number, p: Partial<QnInput["questions"][number]>) => set({ questions: d.questions.map((q, j) => (j === i ? { ...q, ...p } : q)) });
  const filled = d.questions.filter((q) => q.q.trim());
  const tooLongQ = d.questions.findIndex((q) => q.q.trim().length > QN_LIMITS.question);
  const missing = [
    !d.title.trim() && "Type a title",
    d.title.trim().length > QN_LIMITS.title && "Shorten the title",
    d.intro.trim().length > QN_LIMITS.intro && "Shorten the note",
    !filled.length && "Add a question",
    tooLongQ >= 0 && `Shorten question ${tooLongQ + 1} to ${QN_LIMITS.question} characters`,
    !d.channelId && "Pick the channel to post in",
    d.staffChannelId && d.staffChannelId === d.channelId && "Pick a different staff channel",
  ].filter(Boolean) as string[];

  async function post() {
    setBusy("post");
    setResult(null);
    try {
      const v = await api.postQuestionnaire(guildId, { ...d, questions: filled });
      setRows(v.questionnaires);
      setSel(v.id ?? null);
      setResult({ ok: true, text: "Posted. It's in the channel now." });
      setD({ ...START, channelId: d.channelId, staffChannelId: d.staffChannelId, color: d.color });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "Couldn't post it. Try again." });
    } finally {
      setBusy("");
    }
  }

  async function act(key: string, run: () => Promise<{ questionnaires: QnRow[]; warning?: string }>, ok: string) {
    setBusy(key);
    setDetailMsg(null);
    try {
      const v = await run();
      setRows(v.questionnaires);
      setDetailMsg(v.warning ? { ok: false, text: v.warning } : { ok: true, text: ok });
    } catch (e) {
      setDetailMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't change it. Try again." });
    } finally {
      setBusy("");
    }
  }

  // The preview: two made-up answers so you can see the layout.
  const sample = [
    { userId: "", name: "Raven", texts: filled.map((_, i) => ["M4 with a red dot", "Evenings", "Yes"][i] ?? "Sure"), edited: false },
    { userId: "", name: "ghostbuilder", texts: filled.map((_, i) => ["Shotgun only", "Weekends", "No"][i] ?? "Yep"), edited: false },
  ];
  const sampleFields = qnAnswerFields(filled.length ? filled : [{ q: "Your question", long: true }], sample, false).fields.map((f, i) => ({
    name: f.name,
    value: d.names ? f.value.replace(/^\*\*Answer #\d+\*\*/, `**${i + 1}.** @${sample[i].name}`) : f.value,
  }));
  const postFoot = qnPostFooter({ count: 2, showCount: d.showCount, show: d.show, locked: d.locked, open: true });
  const q = rows?.find((r) => r.id === sel) ?? null;

  return (
    <div className="max-w-6xl">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">📋 Questionnaires</h1>
          <p className="text-slate-400 text-sm mt-1">Post up to {QN_MAX_QUESTIONS} questions with an Answer button. Answers collect in one embed that keeps updating.</p>
        </div>
        <PageGuideButton guildId={guildId} inline />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] items-start">
        <div className="space-y-4 min-w-0">
          <NeonCard>
            <p className="font-medium">✏️ Make a questionnaire</p>
            <p className={`${hint} mb-3`}>Members see the title, your note and the questions, with a button to answer.</p>
            <label className="block">
              <span className={label}>Title</span>
              <input className={field} value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder="FUBAR recruit check-in" />
              <Count n={d.title.trim().length} max={QN_LIMITS.title} />
            </label>
            <label className="block mt-2">
              <span className={label}>Note under the title (optional)</span>
              <textarea className={`${field} min-h-[70px]`} value={d.intro} onChange={(e) => set({ intro: e.target.value })} placeholder="Answer these so we can get you squadded up." />
              <Count n={d.intro.trim().length} max={QN_LIMITS.intro} />
            </label>

            <span className={`${label} mt-3`}>Questions (up to {QN_MAX_QUESTIONS}, Discord&apos;s limit for one pop-up)</span>
            <div className="space-y-2">
              {d.questions.map((x, i) => (
                <div key={i} className="rounded-lg border border-white/10 p-2.5">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className="text-xs text-slate-400 font-semibold flex-1">Question {i + 1}</span>
                    <select className="bg-base-950 border border-white/10 rounded-md px-2 py-1 text-xs" value={x.long ? "1" : "0"} onChange={(e) => setQ(i, { long: e.target.value === "1" })} aria-label={`Answer box for question ${i + 1}`}>
                      <option value="1">Big box ({QN_LIMITS.long})</option>
                      <option value="0">One line ({QN_LIMITS.short})</option>
                    </select>
                    <button
                      type="button"
                      className={small}
                      disabled={i === 0}
                      aria-label={`Move question ${i + 1} up`}
                      onClick={() => {
                        const qs = [...d.questions];
                        [qs[i - 1], qs[i]] = [qs[i], qs[i - 1]];
                        set({ questions: qs });
                      }}
                    >
                      ↑
                    </button>
                    <button type="button" className={`${small} text-rose-300`} disabled={d.questions.length === 1} aria-label={`Remove question ${i + 1}`} onClick={() => set({ questions: d.questions.filter((_, j) => j !== i) })}>
                      ✕
                    </button>
                  </div>
                  <input className={field} value={x.q} onChange={(e) => setQ(i, { q: e.target.value })} placeholder="What's your main loadout?" aria-label={`Question ${i + 1}`} />
                  <Count n={x.q.trim().length} max={QN_LIMITS.question} />
                </div>
              ))}
            </div>
            <button type="button" className={`${small} mt-2`} disabled={d.questions.length >= QN_MAX_QUESTIONS} onClick={() => set({ questions: [...d.questions, { q: "", long: false }] })}>
              ＋ Add a question
            </button>

            <div className="grid sm:grid-cols-2 gap-3 mt-4">
              <div>
                <span className={label}>Post it in</span>
                <ChannelSelect guildId={guildId} value={d.channelId || null} onChange={(id) => set({ channelId: id || "" })} placeholder="Pick a channel" />
              </div>
              <label className="block">
                <span className={label}>Button words</span>
                <input className={field} value={d.button} maxLength={QN_LIMITS.button} onChange={(e) => set({ button: e.target.value })} placeholder="Answer" />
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
            <p className={`${hint} mt-1`}>Pinged once, when it&apos;s posted. Answers and changes never ping again.</p>

            <span className={`${label} mt-4`}>Who sees the answers</span>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ["everyone", "👀 Show to everyone", "An answers embed goes under the questions, for all to see."],
                  ["hidden", "🙈 Hide", "Only staff see answers. Members just see their own."],
                ] as const
              ).map(([v, n, desc]) => (
                <button key={v} type="button" aria-pressed={d.show === v} onClick={() => set({ show: v })} className={`text-left rounded-lg border p-2.5 transition-colors ${d.show === v ? "border-neon-blue bg-neon-blue/10" : "border-white/10 hover:border-white/25"}`}>
                  <span className="block font-semibold text-sm">{n}</span>
                  <span className={hint}>{desc}</span>
                </button>
              ))}
            </div>
            <div className="mt-3">
              <span className={label}>Staff copy goes to (optional)</span>
              <ChannelSelect guildId={guildId} value={d.staffChannelId} onChange={(id) => set({ staffChannelId: id || null })} placeholder="No staff copy" />
              <p className={`${hint} mt-1`}>Every answer with @names, even when answers are hidden. Use a staff-only channel. All answers are also on this page.</p>
            </div>

            <span className={`${label} mt-4`}>Color</span>
            <div className="flex gap-2">
              {QN_COLORS.map((c) => (
                <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={d.color === c} onClick={() => set({ color: c })} className={`w-7 h-7 rounded-full border-2 ${d.color === c ? "border-white" : "border-transparent"}`} style={{ background: c }} />
              ))}
            </div>

            <div className="grid sm:grid-cols-2 gap-2 mt-4">
              {SWITCHES.map(([k, n, desc]) => {
                const forced = k === "oneEach" && d.locked;
                const off = k === "names" && d.show === "hidden";
                return (
                  <label key={k} className={`flex items-start gap-3 rounded-lg border border-white/10 p-2.5 ${forced || off ? "opacity-50" : "cursor-pointer"}`}>
                    <ToggleSwitch size="sm" enabled={forced || !!d[k]} disabled={forced || off} onChange={(v) => set({ [k]: v } as Partial<QnInput>)} label={n} />
                    <span>
                      <span className="text-sm font-medium block">{n}</span>
                      <span className={hint}>{forced ? "On because answers are locked." : off ? "Answers are hidden, so this doesn't apply." : desc}</span>
                    </span>
                  </label>
                );
              })}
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
            <p className="font-medium">🗂 Your questionnaires</p>
            <p className={`${hint} mb-2`}>Tap one to see every answer and change how it works. It refreshes by itself.</p>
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
                      setDetailMsg(null);
                    }}
                    aria-expanded={sel === r.id}
                    className={`w-full text-left rounded-lg border px-3 py-2 flex flex-wrap items-center gap-2 ${sel === r.id ? "border-neon-blue bg-neon-blue/10" : "border-white/10 hover:border-white/25"}`}
                  >
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold text-sm truncate">{r.title}</span>
                      <span className={hint}>
                        {r.questions.length} question{r.questions.length === 1 ? "" : "s"} · {r.answers.length} answer{r.answers.length === 1 ? "" : "s"} · {ago(r.createdAt)}
                      </span>
                    </span>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${r.open ? "bg-emerald-400/15 text-emerald-300" : "bg-rose-400/15 text-rose-300"}`}>{r.open ? "Open" : "Closed"}</span>
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${r.show === "everyone" ? "bg-white/10 text-slate-300" : "bg-amber-400/15 text-amber-300"}`}>{r.show === "everyone" ? "👀 Shown" : "🙈 Hidden"}</span>
                    {r.locked && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-400/15 text-amber-300">🔒 Locked</span>}
                    {!r.live && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-slate-300">⏸ Not live</span>}
                  </button>
                ))}
              </div>
            )}
          </NeonCard>

          {q && (
            <NeonCard>
              <p className="font-medium">{q.title}</p>
              <p className={hint}>
                {q.answers.length} answer{q.answers.length === 1 ? "" : "s"} · posted {ago(q.createdAt)}
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button className={button} disabled={!!busy} onClick={() => act("show", () => api.changeQuestionnaire(guildId, q.id, { show: q.show === "everyone" ? "hidden" : "everyone" }), q.show === "everyone" ? "Answers are hidden now." : "Answers are shown to everyone now.")}>
                  {q.show === "everyone" ? "🙈 Hide answers" : "👀 Show answers to everyone"}
                </button>
                <button className={button} disabled={!!busy} onClick={() => act("lock", () => api.changeQuestionnaire(guildId, q.id, { locked: !q.locked }), q.locked ? "Answers can be changed again." : "Answers are locked.")}>
                  {q.locked ? "🔓 Unlock answers" : "🔒 Lock answers"}
                </button>
                <button className={button} disabled={!!busy} onClick={() => act("open", () => api.changeQuestionnaire(guildId, q.id, { open: !q.open }), q.open ? "It stopped taking answers." : "It's taking answers again.")}>
                  {q.open ? "⛔ Stop taking answers" : "▶ Take answers again"}
                </button>
                <button className={button} disabled={!!busy} onClick={() => act("live", () => api.changeQuestionnaire(guildId, q.id, { live: !q.live }), q.live ? "Live updates are off. Tap 🔄 Update now when you want the embed to change." : "Live updates are on.")}>
                  {q.live ? "⏸ Turn off live updates" : "▶ Turn on live updates"}
                </button>
                <button className={button} disabled={!!busy} onClick={() => act("now", () => api.changeQuestionnaire(guildId, q.id, {}), "The embeds in Discord are up to date.")}>
                  {busy === "now" ? "Updating…" : "🔄 Update now"}
                </button>
                <button
                  className={`${button} text-rose-300`}
                  disabled={!!busy}
                  onClick={async () => {
                    if (!(await confirm("Delete this questionnaire? Its post and answer embeds are removed from Discord, and the answers are gone.", { title: "Delete", confirmLabel: "Delete", danger: true }))) return;
                    await act("delete", () => api.deleteQuestionnaire(guildId, q.id), "Deleted.");
                    setSel(null);
                  }}
                >
                  🗑 Delete
                </button>
              </div>
              {detailMsg && <p className={`text-sm mt-2 ${detailMsg.ok ? "text-emerald-300" : "text-rose-300"}`}>{detailMsg.text}</p>}
              <div className="mt-3 max-h-[480px] overflow-y-auto divide-y divide-white/10">
                {q.answers.length === 0 ? (
                  <p className={hint}>No answers yet.</p>
                ) : (
                  [...q.answers].reverse().map((a, i) => (
                    <div key={a.id} className="py-2.5 flex gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm">
                          <span className="font-semibold text-slate-400 mr-1.5">{q.answers.length - i}.</span>
                          <span className="rounded px-1 font-semibold bg-[#5865f2]/25 text-[#c9cdfb]">@{a.name}</span>
                          <span className={`${hint} ml-2`}>
                            {a.edited ? "changed " : ""}
                            {ago(a.at)}
                          </span>
                        </p>
                        {q.questions.map((x, j) => (
                          <div key={j} className="mt-1.5">
                            <p className="text-xs font-semibold text-slate-300">{x.q}</p>
                            <p className="text-sm text-slate-200 whitespace-pre-wrap break-words border-l-2 border-white/15 pl-2">{a.texts[j] || "—"}</p>
                          </div>
                        ))}
                      </div>
                      <button
                        className={`${small} self-start`}
                        disabled={!!busy}
                        aria-label={`Remove ${a.name}'s answer`}
                        onClick={async () => {
                          if (await confirm(`Remove ${a.name}'s answer?`, { title: "Remove answer", confirmLabel: "Remove", danger: true })) await act("rm", () => api.removeQuestionnaireAnswer(guildId, q.id, a.id), "Answer removed.");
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
            <div className="rounded-lg bg-[#313338] p-3 space-y-4">
              <DiscordMessage content={qnPingText(d) || undefined}>
                <DiscordEmbed color={d.color} title={`📋 ${d.title.trim() || "Your title"}`} description={qnPostBody(d.intro, filled.length ? filled : [{ q: "Your question", long: true }])} footer={postFoot || undefined} />
                <div className="mt-2">
                  <DiscordButtonRow>
                    <DiscordButton label={d.button || "Answer"} emoji="✍️" style="success" />
                  </DiscordButtonRow>
                </div>
              </DiscordMessage>
              {d.show === "everyone" ? (
                <DiscordMessage>
                  <DiscordEmbed color={d.color} title={`📥 Answers: ${d.title.trim() || "Your title"}`} fields={sampleFields} footer={qnAnswersFooter({ count: 2, hidden: 0, staff: false, show: d.show, locked: d.locked, open: true })} />
                </DiscordMessage>
              ) : (
                <p className="text-xs text-[#949ba4] px-2">🙈 Answers are hidden: nothing shows under the post. {d.staffChannelId ? "They go to the staff copy." : "They're on this page."}</p>
              )}
            </div>
            <p className={`${hint} mt-2`}>
              Raven and ghostbuilder are made up, to show the layout. Each answer shows the person as a highlighted @name (it doesn&apos;t ping), with a line between people.
              {!d.live && " Live updates are off, so this embed only changes when you tap 🔄 Update now."}
            </p>
          </NeonCard>
        </div>
      </div>
    </div>
  );
}

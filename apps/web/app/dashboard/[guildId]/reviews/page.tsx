"use client";

import { useEffect, useState } from "react";
import { REVIEW_KINDS, reviewStars } from "@spartacus/shared";
import { api, type ReviewPanelInput, type ReviewPanelRow, type ReviewsView } from "../../../../lib/api";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { EmojiPicker } from "../../../../components/ui/EmojiPicker";
import { FormError } from "../../../../components/ui/FormError";
import { PageGuideButton } from "../../../../components/nav/PageGuideButton";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";
import { StepIntro, Stepper, WizardNav, type WizardStep, ChoiceCard } from "../../../../components/applications/Wizard";
import { ForumPicker, ReviewButtonPreview, ReviewPostPreview, ReviewQuestionsEditor, ReviewSwitch } from "../../../../components/reviews/ReviewParts";

// Support › Reviews: a "Leave a review" button for anything. Members tap it,
// pick 1–5 stars, answer up to 5 questions, and each review becomes its own
// post in a forum. Application reviews are set up on each application's
// Review step, and show in the list here too.

const field = "w-full min-w-0 rounded-lg border border-white/10 bg-base-950 px-3 py-2 text-sm outline-none focus:border-neon-blue/60";
const label = "mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-500";
const small = "rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-300 transition-colors hover:border-white/30 hover:text-white disabled:opacity-40";
const COLORS = ["#f2b33d", "#22c55e", "#4a95ff", "#a855f7", "#ef4444", "#94a3b8"];

const STEPS: WizardStep[] = [
  { key: "what", label: "What it's for", title: "What are people reviewing?", intro: "Pick one, or name your own. It's the name on every review post.", tip: "Make one button per thing, like one for the server and one for the store, so the reviews stay sorted." },
  { key: "questions", label: "Questions", title: "What to ask", intro: "Stars (1 to 5) are always asked first, as buttons. Then a pop-up asks your questions.", tip: "Two or three questions is plenty. People skip long forms." },
  { key: "where", label: "Where reviews go", title: "Where the reviews go", intro: "Each review becomes its own post in a forum channel, titled with the stars and the name.", tip: "Use a forum that members can read but not post in, so it only has reviews." },
  { key: "button", label: "The button", title: "The button members tap", intro: "Spartacus posts this message with a ⭐ button. You can change it any time.", tip: "Pin it, or post it in a channel people already visit, like #general or #store." },
];

function blank(): ReviewPanelInput {
  const k = REVIEW_KINDS[0];
  return {
    kind: k.id,
    name: k.name,
    emoji: k.emoji,
    questions: k.questions.map((label) => ({ label, long: false, required: false })),
    forumId: null,
    tagStars: true,
    anon: false,
    replies: true,
    once: true,
    staffLog: true,
    title: `Rate ${k.name.toLowerCase()}`,
    text: "Tap the button, pick your stars, and tell us what you think. Every review gets read.",
    buttonLabel: "Leave a review",
    color: "#f2b33d",
    channelId: null,
  };
}

function Stars({ value }: { value: number }) {
  return <span className="tracking-tight text-[#f2b33d]">{reviewStars(Math.round(value))}</span>;
}

function Wizard({ guildId, initial, onClose, onSaved }: { guildId: string; initial: ReviewPanelRow | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const isNew = !initial;
  const [d, setD] = useState<ReviewPanelInput>(() => (initial ? { ...initial } : blank()));
  const [step, setStep] = useState(0);
  const [done, setDone] = useState<Set<number>>(() => new Set(isNew ? [] : STEPS.map((_, i) => i)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const patch = (c: Partial<ReviewPanelInput>) => setD((x) => ({ ...x, ...c }));
  const key = STEPS[step].key;

  function blockerFor(k: string): string | null {
    if (k === "what") return d.name.trim() ? null : "Name what's being reviewed to go on.";
    if (k === "questions") {
      const empty = d.questions.findIndex((q) => !q.label.trim());
      return empty >= 0 ? `Question ${empty + 1} is empty. Type it or remove it.` : null;
    }
    if (k === "where") return d.forumId ? null : "Pick a forum to go on.";
    if (k === "button") return d.channelId ? null : "Pick a channel for the button.";
    return null;
  }
  const blocker = blockerFor(key);

  function go(i: number) {
    setDone((s) => new Set(s).add(step));
    setStep(i);
  }

  function pickKind(id: string) {
    const k = REVIEW_KINDS.find((x) => x.id === id)!;
    patch({
      kind: k.id,
      name: k.id === "custom" ? "" : k.name,
      emoji: k.emoji,
      questions: k.questions.map((label) => ({ label, long: false, required: false })),
      title: k.id === "custom" ? "Leave a review" : `Rate ${k.name.toLowerCase()}`,
    });
  }

  async function save() {
    const bad = STEPS.map((s) => blockerFor(s.key)).find(Boolean);
    if (bad) return setError(bad);
    setBusy(true);
    setError(null);
    try {
      const row = initial ? await api.updateReviewPanel(guildId, initial.id, d) : await api.addReviewPanel(guildId, d);
      if (!row.result.ok) {
        setError(`Saved, but: ${row.result.message}`);
        return;
      }
      onSaved(initial ? "✅ Saved. The button in Discord is up to date." : "✅ Posted! Try the button in Discord.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save it.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between">
        <p className="font-semibold">{isNew ? "⭐ New review button" : `✏️ ${initial.emoji} ${initial.name}`}</p>
        <button type="button" onClick={onClose} className={small}>
          Close
        </button>
      </div>
      <Stepper steps={STEPS} current={step} done={done} free={!isNew} onGo={go} />
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 space-y-4">
          <StepIntro steps={STEPS} current={step} />

          {key === "what" && (
            <NeonCard>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {REVIEW_KINDS.map((k) => (
                  <ChoiceCard key={k.id} on={d.kind === k.id} icon={k.emoji} title={k.name} desc={k.hint} onClick={() => pickKind(k.id)} />
                ))}
              </div>
              <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] items-end gap-3">
                <div>
                  <span className={label}>Emoji</span>
                  <EmojiPicker guildId={guildId} value={d.emoji} onChange={(emoji: string) => patch({ emoji: emoji || "⭐" })} />
                </div>
                <div>
                  <span className={label}>Name</span>
                  <input className={field} value={d.name} maxLength={60} placeholder="Like: The server, Friday game night" onChange={(e) => patch({ name: e.target.value })} />
                </div>
              </div>
            </NeonCard>
          )}

          {key === "questions" && (
            <NeonCard>
              <ReviewQuestionsEditor value={d.questions} onChange={(questions) => patch({ questions })} />
              <p className="mt-3 text-xs text-slate-500">No questions is fine too: then a star tap posts the review straight away.</p>
            </NeonCard>
          )}

          {key === "where" && (
            <NeonCard>
              <span className={label}>Forum channel</span>
              <ForumPicker guildId={guildId} value={d.forumId} onChange={(forumId) => patch({ forumId })} />
              <div className="mt-3">
                <ReviewSwitch label="Tag by stars" hint="Adds a ⭐ 4 stars tag, so you can filter the forum" enabled={d.tagStars} onChange={(tagStars) => patch({ tagStars })} />
                <ReviewSwitch label="Hide who wrote it" hint="Posted as Anonymous. Staff still see the name in the log" enabled={d.anon} onChange={(anon) => patch({ anon })} />
                <ReviewSwitch label="Let members reply" hint="Off locks each post so only the review shows" enabled={d.replies} onChange={(replies) => patch({ replies })} />
                <ReviewSwitch label="One review per person" hint="Reviewing again changes their old post instead of making a new one" enabled={d.once} onChange={(once) => patch({ once })} />
                <ReviewSwitch label="Copy to the staff log" hint="Sends each review to your Reviews log, with who wrote it" enabled={d.staffLog} onChange={(staffLog) => patch({ staffLog })} />
              </div>
            </NeonCard>
          )}

          {key === "button" && (
            <NeonCard>
              <div className="space-y-3">
                <div>
                  <span className={label}>Title</span>
                  <input className={field} value={d.title} maxLength={200} onChange={(e) => patch({ title: e.target.value })} />
                </div>
                <div>
                  <span className={label}>Message</span>
                  <textarea className={field} rows={3} value={d.text} maxLength={3000} onChange={(e) => patch({ text: e.target.value })} />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <span className={label}>Button text</span>
                    <input className={field} value={d.buttonLabel} maxLength={80} onChange={(e) => patch({ buttonLabel: e.target.value })} />
                  </div>
                  <div>
                    <span className={label}>Colour</span>
                    <div className="flex gap-2 pt-1">
                      {COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-label={`Colour ${c}`}
                          aria-pressed={d.color === c}
                          onClick={() => patch({ color: c })}
                          className={`h-7 w-7 rounded-full ${d.color === c ? "ring-2 ring-white ring-offset-2 ring-offset-base-950" : ""}`}
                          style={{ background: c }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
                <div>
                  <span className={label}>Post it in</span>
                  <ChannelSelect guildId={guildId} value={d.channelId} onChange={(channelId) => patch({ channelId })} />
                </div>
              </div>
            </NeonCard>
          )}
          <FormError message={error} />
        </div>

        <aside className="min-w-0 space-y-3 xl:sticky xl:top-4 xl:self-start">
          <p className="flex justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <span>In Discord</span>
            <span className="text-emerald-400">● Live</span>
          </p>
          {key === "button" && <ReviewButtonPreview title={d.title} text={d.text} emoji={d.emoji} label={d.buttonLabel} color={d.color} />}
          <ReviewPostPreview what={d.name} emoji={d.emoji} questions={d.questions} anon={d.anon} tagStars={d.tagStars} locked={!d.replies} />
        </aside>
      </div>
      <WizardNav
        index={step}
        total={STEPS.length}
        nextLabel={STEPS[step + 1]?.label}
        blocker={blocker}
        busy={busy}
        finishLabel={isNew ? "⭐ Post the button" : "✓ Save changes"}
        status={!isNew ? <span>Step {step + 1} of {STEPS.length} · <span className="text-amber-300">changes aren&apos;t saved until you save</span></span> : undefined}
        onBack={() => setStep((s) => Math.max(0, s - 1))}
        onNext={() => go(step + 1)}
        onFinish={save}
        onSaveNow={!isNew ? save : undefined}
      />
    </div>
  );
}

export default function ReviewsPage({ params }: { params: { guildId: string } }) {
  const { guildId } = params;
  const confirm = useConfirm();
  const [view, setView] = useState<ReviewsView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ReviewPanelRow | "new" | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const [flash, setFlash] = useState<string | null>(null);

  const refresh = () =>
    api
      .getReviews(guildId)
      .then((v) => {
        setView(v);
        setLoadError(null);
      })
      .catch((e: Error) => setLoadError(e.message || "Couldn't load reviews."));
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  async function repost(p: ReviewPanelRow) {
    setNote((n) => ({ ...n, [p.id]: "Posting…" }));
    try {
      const r = await api.repostReviewPanel(guildId, p.id);
      setNote((n) => ({ ...n, [p.id]: `✅ ${r.message}` }));
      void refresh();
    } catch (e) {
      setNote((n) => ({ ...n, [p.id]: `⚠️ ${e instanceof Error ? e.message : "Couldn't post it."}` }));
    }
  }

  async function remove(p: ReviewPanelRow) {
    const ok = await confirm("The button message is removed from Discord. Reviews already posted in the forum stay.", { title: `Delete "${p.name}"?`, confirmLabel: "Delete", danger: true });
    if (!ok) return;
    await api.deleteReviewPanel(guildId, p.id);
    void refresh();
  }

  return (
    <div className="max-w-6xl">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">⭐ Reviews</h1>
          <p className="mt-1 text-sm text-slate-400">A review button for anything. Members pick 1–5 stars and answer your questions, and each review becomes its own forum post.</p>
        </div>
        <PageGuideButton guildId={guildId} inline />
      </div>

      {flash && <p className="mb-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-300">{flash}</p>}
      {loadError && <p className="mb-3 text-sm text-amber-300">⚠️ {loadError}</p>}

      {editing ? (
        <NeonCard>
          <Wizard
            guildId={guildId}
            initial={editing === "new" ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={(msg) => {
              setEditing(null);
              setFlash(msg);
              void refresh();
            }}
          />
        </NeonCard>
      ) : (
        <div className="space-y-4">
          <NeonCard>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-medium">Review buttons</p>
                <p className="text-xs text-slate-500">Reviews after applications are set up on each application, in its Review step.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFlash(null);
                  setEditing("new");
                }}
                className="rounded-lg bg-[#f2b33d] px-4 py-2 text-sm font-semibold text-[#141922] hover:brightness-110"
              >
                + New review button
              </button>
            </div>
            <div className="mt-4 space-y-2">
              {view === null && !loadError && <p className="text-sm text-slate-500">Loading…</p>}
              {view?.panels.length === 0 && (
                <div className="rounded-lg border border-dashed border-white/10 py-8 text-center">
                  <div className="text-4xl">⭐</div>
                  <p className="mt-2 font-medium">No review buttons yet</p>
                  <p className="text-sm text-slate-500">Make one for the server, a stream, the store, staff, or anything else.</p>
                </div>
              )}
              {view?.panels.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-white/10 bg-base-900/60 p-3">
                  <span className="text-2xl">{p.emoji}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{p.name}</p>
                    <p className="text-xs text-slate-500">
                      {p.count ? (
                        <>
                          <Stars value={p.average ?? 0} /> {(p.average ?? 0).toFixed(1)} · {p.count} review{p.count === 1 ? "" : "s"}
                        </>
                      ) : (
                        "No reviews yet"
                      )}
                      {" · "}
                      {p.messageId ? "Posted" : <span className="text-amber-300">Not posted</span>}
                      {p.anon ? " · Anonymous" : ""}
                    </p>
                    {note[p.id] && <p className="mt-1 text-xs text-slate-400">{note[p.id]}</p>}
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className={small} onClick={() => setEditing(p)}>
                      Edit
                    </button>
                    <button type="button" className={small} onClick={() => repost(p)}>
                      {p.messageId ? "Repost" : "Post"}
                    </button>
                    <button type="button" className={`${small} text-red-300`} onClick={() => remove(p)}>
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </NeonCard>

          <NeonCard>
            <p className="font-medium">Latest reviews</p>
            <p className="mb-3 text-xs text-slate-500">From every review button and every application. Staff see who wrote each one, even anonymous ones.</p>
            {view && !view.latest.length && <p className="text-sm text-slate-500">No reviews yet.</p>}
            <div className="space-y-2">
              {view?.latest.map((r) => (
                <details key={r.id} className="rounded-lg border border-white/10 bg-base-900/60 p-3">
                  <summary className="flex cursor-pointer flex-wrap items-center gap-2 text-sm">
                    <Stars value={r.stars} />
                    <span className="font-medium">{r.what}</span>
                    {r.result && <span className="text-xs">{r.result === "accepted" ? "✅ Accepted" : "❌ Denied"}</span>}
                    <span className="text-slate-500">· {r.name}</span>
                    <span className="ml-auto text-xs text-slate-500">{new Date(r.at).toLocaleString()}</span>
                  </summary>
                  <div className="mt-2 space-y-1.5 pl-1 text-sm">
                    {r.answers.map((a, i) => (
                      <p key={i}>
                        <span className="text-slate-500">{a.label}</span>
                        <br />
                        {a.answer || <i className="text-slate-500">No answer</i>}
                      </p>
                    ))}
                    {r.threadId && (
                      <a className="text-xs text-neon-blue hover:underline" href={`https://discord.com/channels/${guildId}/${r.threadId}`} target="_blank" rel="noreferrer">
                        Open the post in Discord ↗
                      </a>
                    )}
                  </div>
                </details>
              ))}
            </div>
          </NeonCard>
        </div>
      )}
    </div>
  );
}

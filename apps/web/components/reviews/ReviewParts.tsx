"use client";

import { useEffect, useState } from "react";
import { REVIEW_LABEL_MAX, REVIEW_MAX_QUESTIONS, reviewPostTitle, reviewStars, type ReviewQuestion } from "@spartacus/shared";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../ui/DiscordPreview";
import { api, type ForumView } from "../../lib/api";

// Pieces shared by Support › Reviews and the Review step of an application.

const input = "w-full rounded-lg border border-white/10 bg-base-950 px-3 py-2 text-sm outline-none focus:border-neon-blue/60";

export function ReviewSwitch({ label, hint, enabled, onChange }: { label: string; hint?: string; enabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-white/5 py-2.5 last:border-0">
      <div>
        <p className="text-sm font-medium">{label}</p>
        {hint && <p className="text-xs text-slate-500">{hint}</p>}
      </div>
      <ToggleSwitch enabled={enabled} onChange={onChange} label={label} />
    </div>
  );
}

/** Forum channels only: each review becomes its own post there. */
export function ForumPicker({ guildId, value, onChange }: { guildId: string; value: string | null; onChange: (id: string | null) => void }) {
  const [forums, setForums] = useState<ForumView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => {
    setError(null);
    api
      .getForums(guildId)
      .then(setForums)
      .catch((e: Error) => setError(e.message || "Couldn't load the forums."));
  };
  useEffect(load, [guildId]);
  const picked = forums?.find((f) => f.id === value);
  return (
    <div>
      <div className="flex gap-2">
        <select className={input} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)} aria-label="Reviews forum">
          <option value="">{forums === null ? "Loading forums…" : forums.length ? "Pick a forum…" : "No forum channels yet"}</option>
          {(forums ?? []).map((f) => (
            <option key={f.id} value={f.id}>
              💬 {f.name}
            </option>
          ))}
        </select>
        <button type="button" onClick={load} title="Refresh" className="shrink-0 rounded-lg border border-white/10 px-3 text-slate-400 hover:text-neon-blue">
          ⟳
        </button>
      </div>
      {error && <p className="mt-1 text-xs text-amber-300">⚠️ {error}</p>}
      {forums && !forums.length && <p className="mt-1 text-xs text-slate-500">Make a Forum channel in Discord (Create Channel › Forum), then press ⟳.</p>}
      {picked && !picked.manageable && (
        <p className="mt-1 text-xs text-amber-300">⚠️ Spartacus can post here but can&apos;t add tags or lock posts. Give it Manage Channels on this forum.</p>
      )}
    </div>
  );
}

/** Up to 5 questions (Discord's pop-up form holds 5 boxes). Stars are always asked first. */
export function ReviewQuestionsEditor({ value, onChange }: { value: ReviewQuestion[]; onChange: (q: ReviewQuestion[]) => void }) {
  const set = (i: number, c: Partial<ReviewQuestion>) => onChange(value.map((q, j) => (j === i ? { ...q, ...c } : q)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 rounded-lg border border-[#f2b33d]/30 bg-[#f2b33d]/5 px-3 py-2 text-sm">
        <span>⭐</span>
        <span className="flex-1">
          <b>Stars, 1 to 5</b> <span className="text-xs text-slate-500">· always asked first, as buttons</span>
        </span>
      </div>
      {value.map((q, i) => (
        <div key={i} className="rounded-lg border border-white/10 bg-base-900/60 p-3">
          <div className="flex items-center gap-2">
            <span className="w-5 text-xs text-slate-500">{i + 1}.</span>
            <input
              className={input}
              value={q.label}
              maxLength={REVIEW_LABEL_MAX}
              placeholder="Type a question"
              onChange={(e) => set(i, { label: e.target.value })}
              aria-label={`Question ${i + 1}`}
            />
            <span className={`w-12 text-right text-xs ${q.label.length >= REVIEW_LABEL_MAX ? "text-amber-300" : "text-slate-500"}`}>
              {q.label.length}/{REVIEW_LABEL_MAX}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-4 pl-7 text-xs text-slate-400">
            <label className="flex items-center gap-2">
              <ToggleSwitch size="sm" enabled={q.long} onChange={(long) => set(i, { long })} label={`Question ${i + 1} big box`} />
              Big answer box
            </label>
            <label className="flex items-center gap-2">
              <ToggleSwitch size="sm" enabled={q.required} onChange={(required) => set(i, { required })} label={`Question ${i + 1} must answer`} />
              Must answer
            </label>
            <span className="ml-auto flex gap-1">
              <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="rounded px-2 py-1 hover:bg-white/5 disabled:opacity-30" aria-label="Move up">
                ↑
              </button>
              <button type="button" onClick={() => move(i, 1)} disabled={i === value.length - 1} className="rounded px-2 py-1 hover:bg-white/5 disabled:opacity-30" aria-label="Move down">
                ↓
              </button>
              <button type="button" onClick={() => onChange(value.filter((_, j) => j !== i))} className="rounded px-2 py-1 text-red-300 hover:bg-red-500/10">
                Remove
              </button>
            </span>
          </div>
        </div>
      ))}
      {value.length < REVIEW_MAX_QUESTIONS ? (
        <button
          type="button"
          onClick={() => onChange([...value, { label: "", long: false, required: false }])}
          className="w-full rounded-lg border border-dashed border-white/15 py-2 text-sm text-slate-400 hover:border-neon-blue/50 hover:text-neon-blue"
        >
          + Add a question ({value.length}/{REVIEW_MAX_QUESTIONS})
        </button>
      ) : (
        <p className="text-center text-xs text-slate-500">That&apos;s 5, the most a Discord pop-up can hold.</p>
      )}
    </div>
  );
}

const SAMPLE_ANSWERS = ["Everyone is friendly and the game nights are great.", "More events on weekends, please.", "Yes", "Quick replies from staff", "Nothing else!"];

/** What one review looks like as a forum post. Tap the stars to try them. */
export function ReviewPostPreview({
  what,
  emoji,
  questions,
  anon,
  tagStars,
  result,
  locked,
}: {
  what: string;
  emoji: string;
  questions: ReviewQuestion[];
  anon: boolean;
  tagStars: boolean;
  result?: "accepted" | "denied" | null;
  locked?: boolean;
}) {
  const [stars, setStars] = useState(4);
  const author = anon ? "Anonymous" : "tonyisgaming";
  const tags = [tagStars ? `⭐ ${stars} star${stars === 1 ? "" : "s"}` : null, result === "accepted" ? "✅ Accepted" : result === "denied" ? "❌ Denied" : null].filter(Boolean);
  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">1 · They tap a star (try it)</p>
        <DiscordMessage ephemeral content={`${emoji} **How many stars for ${what || "this"}?**`}>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" onClick={() => setStars(n)} className={stars === n ? "ring-2 ring-white/70 rounded-lg" : ""}>
                <DiscordButton label={`${n} ⭐`} style={n >= 4 ? "success" : n === 3 ? "primary" : "secondary"} />
              </button>
            ))}
          </div>
        </DiscordMessage>
      </div>
      <div>
        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">2 · The post in your forum</p>
        <div className="rounded-lg border border-white/10 bg-[#313338] p-3">
          <p className="text-sm font-semibold text-white">{reviewPostTitle(stars, author, what || "Something")}</p>
          <div className="mt-1 flex flex-wrap gap-1.5 text-[11px]">
            {tags.map((t) => (
              <span key={t} className="rounded-full bg-[#4e5058] px-2 py-0.5 text-white">
                {t}
              </span>
            ))}
            {locked && <span className="rounded-full bg-[#4e5058] px-2 py-0.5 text-white">🔒 Replies off</span>}
          </div>
          <div className="mt-3">
            <DiscordMessage name={author} tag="" content={anon ? null : "@tonyisgaming"}>
              <DiscordEmbed
                color={stars >= 4 ? "#22c55e" : stars === 3 ? "#f2b33d" : "#ef4444"}
                author={anon ? "Anonymous member" : "tonyisgaming"}
                title={`${emoji} ${what || "Something"}`}
                description={`## ${reviewStars(stars)}\n${stars} out of 5`}
                fields={questions.filter((q) => q.label.trim()).map((q, i) => ({ name: q.label, value: SAMPLE_ANSWERS[i] ?? "…" }))}
                footer={result === "accepted" ? "✅ Their application was accepted" : result === "denied" ? "❌ Their application was denied" : null}
              />
            </DiscordMessage>
          </div>
        </div>
        <p className="mt-1 text-xs text-slate-500">The post is made by Spartacus. {anon ? "Members don't see who wrote it; staff do, in the log." : "It names who wrote it."}</p>
      </div>
    </div>
  );
}

export function ReviewButtonPreview({ title, text, emoji, label, color }: { title: string; text: string; emoji: string; label: string; color: string }) {
  return (
    <DiscordMessage>
      <DiscordEmbed color={color} title={`${emoji} ${title || "Leave a review"}`} description={text || null} />
      <div className="mt-2">
        <DiscordButtonRow>
          <DiscordButton label={label || "Leave a review"} emoji="⭐" style="success" />
        </DiscordButtonRow>
      </div>
    </DiscordMessage>
  );
}

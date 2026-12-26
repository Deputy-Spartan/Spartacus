"use client";

import { useEffect, useState } from "react";
import type { ForumRule, ReadOnlyForum } from "@spartacus/shared";
import { api, type ForumTagView, type ForumView } from "../../lib/api";
import { combinedStatus, useTool } from "../../lib/useTool";
import { ChannelSelect } from "../ui/ChannelSelect";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { SaveStatus } from "../ui/SaveStatus";
import { SettingRow, SettingsSection } from "../ui/Settings";
import { RolesPicker } from "../ui/RolesPicker";
import { btnBlue, btnGhost, card, CommandList, input, Msg, RemoveButton, TimeInput, ToolHeader } from "../tools/ToolBits";

const RO_MODES: [ReadOnlyForum["mode"], string][] = [
  ["picked", "Only posts I pick"],
  ["pinned", "Pinned posts"],
  ["all", "Every post"],
];
const RO_WHERE: ["post" | "dm" | "both", string][] = [
  ["post", "In the post, then it disappears"],
  ["dm", "In their DMs"],
  ["both", "Both"],
];

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function Switch({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) {
  return (
    <label className="flex items-center gap-2 text-sm text-slate-300">
      <ToggleSwitch enabled={on} onChange={set} label={label} size="sm" />
      {label}
    </label>
  );
}

function TagManager({ guildId, forum, onSaved }: { guildId: string; forum: ForumView; onSaved: (f: ForumView[]) => void }) {
  const [tags, setTags] = useState<ForumTagView[]>(forum.tags);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | undefined>();
  const [busy, setBusy] = useState(false);
  useEffect(() => setTags(forum.tags), [forum]);
  const edit = (n: number, patch: Partial<ForumTagView>) => setTags(tags.map((t, i) => (i === n ? { ...t, ...patch } : t)));
  const move = (n: number, d: number) => {
    const next = [...tags];
    const [t] = next.splice(n, 1);
    next.splice(n + d, 0, t);
    setTags(next);
  };
  return (
    <div className={card}>
      <h4 className="text-sm font-semibold text-slate-200">#{forum.name}</h4>
      {!forum.manageable && <p className="text-xs text-amber-300">Spartacus needs Manage Channels on this forum to change its tags.</p>}
      <ul className="flex flex-col gap-2">
        {tags.map((t, n) => (
          <li key={t.id ?? `new-${n}`} className="flex flex-wrap items-center gap-2">
            <input className={`${input} w-16`} placeholder="🏷️" maxLength={8} value={t.emoji ?? ""} onChange={(e) => edit(n, { emoji: e.target.value || null })} aria-label="Tag emoji" />
            <input className={`${input} w-48`} maxLength={20} value={t.name} onChange={(e) => edit(n, { name: e.target.value })} aria-label="Tag name" />
            <Switch on={t.moderated} set={(v) => edit(n, { moderated: v })} label="Staff only" />
            <button type="button" className={btnGhost} disabled={n === 0} onClick={() => move(n, -1)} aria-label="Move up">
              ↑
            </button>
            <button type="button" className={btnGhost} disabled={n === tags.length - 1} onClick={() => move(n, 1)} aria-label="Move down">
              ↓
            </button>
            <RemoveButton onClick={() => setTags(tags.filter((_, i) => i !== n))} label={`Remove tag ${t.name}`} />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnGhost} disabled={tags.length >= 20} onClick={() => setTags([...tags, { name: "", emoji: null, moderated: false }])}>
          + Add a tag
        </button>
        <button
          type="button"
          className={btnBlue}
          disabled={busy || !forum.manageable}
          onClick={async () => {
            setBusy(true);
            try {
              onSaved(await api.saveForumTags(guildId, forum.id, tags));
              setMsg({ ok: true, text: "Tags saved." });
            } catch (e) {
              setMsg({ ok: false, text: (e as Error).message });
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : "Save tags"}
        </button>
      </div>
      <p className="text-xs text-slate-500">Up to 20 tags. Discord tags have no colors. Removing a tag takes it off every post.</p>
      <Msg m={msg} />
    </div>
  );
}

export default function ForumToolsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const ft = useTool(guildId, "forumTools");
  const digest = useTool(guildId, "forumDigest");
  const ro = useTool(guildId, "readOnlyPosts");
  const [forums, setForums] = useState<ForumView[] | null>(null);
  const [forumError, setForumError] = useState<string | null>(null);
  const [words, setWords] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | undefined>();

  useEffect(() => {
    api
      .getForums(guildId)
      .then(setForums)
      .catch((e) => setForumError((e as Error).message));
  }, [guildId]);

  const all = [ft, digest, ro];
  if (all.some((t) => t.error)) return <p className="text-rose-400">{all.find((t) => t.error)?.error}</p>;
  if (!ft.value || !digest.value || !ro.value) return <p className="text-slate-400">Loading…</p>;
  const rules = ft.value.forums;
  const setRule = (n: number, patch: Partial<ForumRule>) => ft.set({ forums: rules.map((r, i) => (i === n ? { ...r, ...patch } : r)) });
  const unused = (forums ?? []).filter((f) => !rules.some((r) => r.channelId === f.id));
  const setRo = (n: number, patch: Partial<ReadOnlyForum>) => ro.set({ forums: ro.value!.forums.map((r, i) => (i === n ? { ...r, ...patch } : r)) });
  const roUnused = (forums ?? []).filter((f) => !ro.value!.forums.some((r) => r.channelId === f.id));

  return (
    <div>
      <ToolHeader icon="🗂️" title="Forum Tools" description="A starter message with questions, auto-tags, Solved and Claim buttons, post rules, a similar-posts finder, auto-close, a weekly digest and a tag manager." />

      {forumError && <p className="text-rose-400 mb-4">{forumError}</p>}
      {forums && forums.length === 0 && <p className="text-slate-400 mb-4">This server has no forum channels yet. Make one in Discord first.</p>}

      <SettingsSection title="🧩 Forum settings" description="Set up each forum you want Spartacus to help with.">
        <div className="flex flex-col gap-4 py-3">
          {rules.map((r, n) => {
            const forum = forums?.find((f) => f.id === r.channelId);
            return (
              <div key={r.channelId} className={card}>
                <h4 className="font-semibold text-slate-100">#{forum?.name ?? "deleted forum"}</h4>
                <label className="flex flex-col gap-1 text-sm text-slate-300">
                  Starter message (posted in every new post; leave empty for none)
                  <textarea className={`${input} min-h-[90px]`} maxLength={1500} placeholder={"Fill this in so people can find you:\nGame:\nPlatform:\nRank:\nTimes you play:"} value={r.starterText} onChange={(e) => setRule(n, { starterText: e.target.value })} />
                </label>
                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  <Switch on={r.solvedButton} set={(v) => setRule(n, { solvedButton: v })} label="Solved button (closes and locks the post)" />
                  <Switch on={r.claimButton} set={(v) => setRule(n, { claimButton: v })} label="Claim button for staff" />
                  <Switch on={r.findDuplicates} set={(v) => setRule(n, { findDuplicates: v })} label="Point out similar posts" />
                </div>
                <div className="flex flex-col gap-2">
                  <span className="text-sm font-semibold text-slate-200">Post rules</span>
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <Switch on={r.requireTag} set={(v) => setRule(n, { requireTag: v })} label="Must pick a tag" />
                    <Switch on={r.requireImage} set={(v) => setRule(n, { requireImage: v })} label="Must have a picture or video" />
                    <label className="flex items-center gap-2 text-sm text-slate-300">
                      Title at least
                      <input type="number" className={`${input} w-16`} min={0} max={50} value={r.minTitle} onChange={(e) => setRule(n, { minTitle: Number(e.target.value) || 0 })} aria-label="Shortest title" /> letters
                    </label>
                  </div>
                  <p className="text-xs text-slate-500">Posts that break a rule are removed and the person gets a DM saying why, with their text. Staff posts are never removed.</p>
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-300">
                  Close posts with no replies for
                  <input type="number" className={`${input} w-16`} min={0} max={90} value={r.closeDays} onChange={(e) => setRule(n, { closeDays: Number(e.target.value) || 0 })} aria-label="Days" /> days (0 = never)
                </label>
                <div className="flex flex-col gap-2">
                  <span className="text-sm font-semibold text-slate-200">Auto-tags</span>
                  {r.autoTags.map((t, k) => (
                    <div key={k} className="flex flex-wrap items-center gap-2">
                      <select className={input} value={t.tagId} onChange={(e) => setRule(n, { autoTags: r.autoTags.map((x, i) => (i === k ? { ...x, tagId: e.target.value } : x)) })} aria-label="Tag">
                        {(forum?.tags ?? []).map((tag) => (
                          <option key={tag.id} value={tag.id}>
                            {tag.emoji ?? ""} {tag.name}
                          </option>
                        ))}
                      </select>
                      when the post says
                      <input
                        className={`${input} flex-1 min-w-[200px]`}
                        value={words[`${n}:${k}`] ?? t.words.join(", ")}
                        onChange={(e) => setWords((w) => ({ ...w, [`${n}:${k}`]: e.target.value }))}
                        onBlur={() => setRule(n, { autoTags: r.autoTags.map((x, i) => (i === k ? { ...x, words: (words[`${n}:${k}`] ?? x.words.join(", ")).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) } : x)) })}
                        placeholder="apex, apex legends"
                        aria-label="Words, split by commas"
                      />
                      <RemoveButton onClick={() => setRule(n, { autoTags: r.autoTags.filter((_, i) => i !== k) })} label="Remove this auto-tag" />
                    </div>
                  ))}
                  <div>
                    <button type="button" className={btnGhost} disabled={!forum?.tags.length} onClick={() => setRule(n, { autoTags: [...r.autoTags, { tagId: forum!.tags[0].id!, words: [] }] })}>
                      + Add an auto-tag
                    </button>
                    {!forum?.tags.length && <span className="ml-2 text-xs text-slate-500">Add tags to this forum below first.</span>}
                  </div>
                </div>
                <div>
                  <RemoveButton onClick={() => ft.set({ forums: rules.filter((_, i) => i !== n) })} label="Stop using forum tools here" />
                </div>
              </div>
            );
          })}
          {unused.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                className={input}
                value=""
                onChange={(e) =>
                  e.target.value &&
                  ft.set({ forums: [...rules, { channelId: e.target.value, starterText: "", solvedButton: true, claimButton: false, autoTags: [], closeDays: 0, requireTag: false, minTitle: 0, requireImage: false, findDuplicates: true }] })
                }
                aria-label="Add a forum"
              >
                <option value="">+ Add a forum…</option>
                {unused.map((f) => (
                  <option key={f.id} value={f.id}>
                    #{f.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </SettingsSection>

      <SettingsSection
        title="🔒 Read-only posts"
        description="Anything typed in these posts is removed right away. Posts stay unlocked so their buttons keep working, and members can still make new posts. People get a notice with a button to make a new post."
      >
        <SettingRow label="Read-only posts">
          <ToggleSwitch enabled={ro.value.enabled} onChange={(on) => ro.set({ enabled: on })} label="Read-only posts" />
        </SettingRow>
        <div className="flex flex-col gap-4 py-3">
          {ro.value.forums.map((r, n) => {
            const forum = forums?.find((f) => f.id === r.channelId);
            const posts = forum?.posts ?? [];
            return (
              <div key={r.channelId} className={card}>
                <div className="flex flex-wrap items-center gap-3">
                  <h4 className="font-semibold text-slate-100 flex-1">#{forum?.name ?? "deleted forum"}</h4>
                  {forum && (forum.canDelete === false ? <span className="text-xs text-amber-300">Spartacus needs Manage Messages and Send Messages in Posts here</span> : <span className="text-xs text-emerald-400">✓ Spartacus can remove messages here</span>)}
                  <Switch on={r.on} set={(v) => setRo(n, { on: v })} label="On" />
                </div>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Which posts are read-only">
                  {RO_MODES.map(([v, label]) => (
                    <button key={v} type="button" role="radio" aria-checked={r.mode === v} className={r.mode === v ? btnBlue : btnGhost} onClick={() => setRo(n, { mode: v })}>
                      {label}
                    </button>
                  ))}
                </div>
                {r.mode === "picked" ? (
                  <div className="flex flex-col gap-2">
                    {posts.length === 0 && <p className="text-xs text-slate-500">No open posts in this forum right now.</p>}
                    {posts.map((p) => (
                      <Switch
                        key={p.id}
                        on={r.postIds.includes(p.id)}
                        set={(v) => setRo(n, { postIds: v ? [...r.postIds, p.id] : r.postIds.filter((x) => x !== p.id) })}
                        label={`${p.pinned ? "📌 " : ""}${p.name}${p.byBot ? " · by Spartacus" : ""}`}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">{r.mode === "all" ? "Replies in every post are removed. Members can still make new posts." : "Any post you pin in this forum becomes read-only. Unpin it to open it again."}</p>
                )}
                <div>
                  <RemoveButton onClick={() => ro.set({ forums: ro.value!.forums.filter((_, i) => i !== n) })} label="Stop read-only posts in this forum" />
                </div>
              </div>
            );
          })}
          {roUnused.length > 0 && (
            <select
              className={`${input} self-start`}
              value=""
              onChange={(e) => e.target.value && ro.set({ forums: [...ro.value!.forums, { channelId: e.target.value, on: true, mode: "pinned", postIds: [] }] })}
              aria-label="Add a forum"
            >
              <option value="">+ Add a forum…</option>
              {roUnused.map((f) => (
                <option key={f.id} value={f.id}>
                  #{f.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <SettingRow label="Moderators can still type" help="Anyone with Manage Messages or Administrator.">
          <ToggleSwitch enabled={ro.value.allowMods} onChange={(v) => ro.set({ allowMods: v })} label="Moderators can still type" />
        </SettingRow>
        <SettingRow label="Whoever made the post can type" help='Handy with "Every post", so people can add to their own suggestion.'>
          <ToggleSwitch enabled={ro.value.allowOwner} onChange={(v) => ro.set({ allowOwner: v })} label="Whoever made the post can type" />
        </SettingRow>
        <SettingRow label="Extra roles that can type" wide>
          <RolesPicker guildId={guildId} value={ro.value.roleIds} onChange={(ids) => ro.set({ roleIds: ids })} />
        </SettingRow>
        <SettingRow label="Notice" help="What people are told after their message is removed." wide>
          <textarea className={`${input} min-h-[80px] w-full`} maxLength={1000} value={ro.value.notice} onChange={(e) => ro.set({ notice: e.target.value })} aria-label="Notice" />
        </SettingRow>
        <SettingRow label="Button text" help="The button opens a short form that makes a new post in the same forum.">
          <input className={input} maxLength={60} value={ro.value.buttonText} onChange={(e) => ro.set({ buttonText: e.target.value })} aria-label="Button text" />
        </SettingRow>
        <SettingRow label="Where the notice shows" wide>
          <div className="flex flex-wrap items-center gap-2">
            {RO_WHERE.map(([v, label]) => (
              <button key={v} type="button" className={ro.value!.where === v ? btnBlue : btnGhost} aria-pressed={ro.value!.where === v} onClick={() => ro.set({ where: v })}>
                {label}
              </button>
            ))}
            {ro.value.where !== "dm" && (
              <label className="flex items-center gap-2 text-sm text-slate-300">
                disappears after
                <select className={input} value={ro.value.seconds} onChange={(e) => ro.set({ seconds: Number(e.target.value) })} aria-label="Seconds">
                  {[5, 10, 20, 30, 60].map((s) => (
                    <option key={s} value={s}>
                      {s} seconds
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </SettingRow>
        <SettingRow label="DM them a copy of what they wrote" help="So they can paste it into a new post.">
          <ToggleSwitch enabled={ro.value.sendCopy} onChange={(v) => ro.set({ sendCopy: v })} label="DM them a copy of what they wrote" />
        </SettingRow>
        <SettingRow label="Log removed messages in" help="Leave empty for no log.">
          <ChannelSelect guildId={guildId} value={ro.value.logChannelId} onChange={(id) => ro.set({ logChannelId: id || null })} />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🗞️ Weekly forum digest" description="A weekly post of new and busy forum posts, so good ones aren't missed. Uses the time zone on the Channel Tools page.">
        <SettingRow label="Weekly digest">
          <ToggleSwitch enabled={digest.value.enabled} onChange={(on) => digest.set({ enabled: on })} label="Weekly digest" />
        </SettingRow>
        <SettingRow label="Post in" required>
          <ChannelSelect guildId={guildId} value={digest.value.channelId} onChange={(id) => digest.set({ channelId: id || null })} />
        </SettingRow>
        <SettingRow label="When">
          <div className="flex flex-wrap items-center gap-2">
            <select className={input} value={digest.value.day} onChange={(e) => digest.set({ day: Number(e.target.value) })} aria-label="Day">
              {DAYS.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
            <TimeInput value={digest.value.time} onChange={(t) => digest.set({ time: t })} label="Time" />
          </div>
        </SettingRow>
        <SettingRow label="Forums" help="Leave all off for every forum." wide>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {(forums ?? []).map((f) => (
              <Switch key={f.id} on={digest.value!.forumIds.includes(f.id)} set={(v) => digest.set({ forumIds: v ? [...digest.value!.forumIds, f.id] : digest.value!.forumIds.filter((x) => x !== f.id) })} label={`#${f.name}`} />
            ))}
          </div>
        </SettingRow>
        <div className="py-3 flex flex-col gap-2">
          <div>
            <button
              type="button"
              className={btnGhost}
              disabled={!digest.value.channelId}
              onClick={async () => {
                try {
                  await digest.save();
                  await api.postForumDigestNow(guildId);
                  setMsg({ ok: true, text: "Posted this week's digest." });
                } catch (e) {
                  setMsg({ ok: false, text: (e as Error).message });
                }
              }}
            >
              Post it now
            </button>
          </div>
          <Msg m={msg} />
        </div>
      </SettingsSection>

      <SettingsSection title="🏷️ Tag manager" description="Make, rename, order and remove forum tags. Staff-only tags can only be added by staff.">
        <div className="flex flex-col gap-3 py-3">
          {(forums ?? []).map((f) => (
            <TagManager key={f.id} guildId={guildId} forum={f} onSaved={setForums} />
          ))}
        </div>
      </SettingsSection>

      <SettingsSection title="⌨️ Commands">
        <CommandList items={[{ cmd: "Message tools", what: "long-press a message → Apps → Message tools → Make a forum post from this (brings its replies along)" }]} />
      </SettingsSection>

      <SaveStatus status={combinedStatus(all.map((t) => t.status))} onSave={() => Promise.all(all.map((t) => t.save()))} />
    </div>
  );
}

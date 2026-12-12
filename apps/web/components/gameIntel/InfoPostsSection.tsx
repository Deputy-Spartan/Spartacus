"use client";

import { useEffect, useState } from "react";
import { INFO_FIELDS_MAX, INFO_FIELD_STYLES, INFO_POST_DEFAULTS, INFO_TIMER_DEFAULTS, infoBoardLayout, infoTimerDefaultNote, infoTimerText, type InfoField, type InfoPostInput, type InfoTimer } from "@spartacus/shared";
import { api, type InfoPostRow } from "../../lib/api";
import { ChannelSelect } from "../ui/ChannelSelect";
import { RolesPicker } from "../ui/RolesPicker";
import { ImageUrlField } from "../ui/ImageUrlField";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../ui/DiscordPreview";

// Posts & Stats › 📌 Info Board. Make the board here once; after that,
// people with a picked role tap ✏️ Update in Discord to change the words
// under each heading, and ⏱️ Set timer to fix the clock.

const pad = (n: number) => String(n).padStart(2, "0");
const toLocal = (iso: string | null) => {
  const d = iso ? new Date(iso) : new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocal = (s: string) => {
  const t = new Date(s).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

const label = "text-xs font-semibold text-slate-400 block mb-1.5";
const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const btn = "rounded-lg bg-neon-blue px-4 py-2 text-sm font-semibold text-base-950 disabled:opacity-40";
const btn2 = "rounded-lg border border-white/10 px-3 py-2 text-sm font-semibold hover:border-white/25 disabled:opacity-40";
const iconBtn = "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 text-slate-400 hover:border-white/25 hover:text-white disabled:opacity-30 disabled:hover:border-white/10";

// The formatting buttons above each words box.
const FORMATS = [
  { label: "Bold", text: "B", cls: "font-extrabold", before: "**", after: "**", sample: "bold words" },
  { label: "Italic", text: "I", cls: "italic", before: "*", after: "*", sample: "slanted words" },
  { label: "Underline", text: "U", cls: "underline", before: "__", after: "__", sample: "underlined words" },
  { label: "Strike through", text: "S", cls: "line-through", before: "~~", after: "~~", sample: "crossed out" },
  { label: "Small grey line", text: "sm", cls: "", before: "\n-# ", after: "", sample: "small note" },
  { label: "Link", text: "🔗", cls: "", before: "[", after: "](https://)", sample: "link words" },
];

type Draft = Omit<InfoPostInput, "channelId"> & { channelId: string | null };
const fresh = (): Draft => ({ ...INFO_POST_DEFAULTS, fields: INFO_POST_DEFAULTS.fields.map((f) => ({ ...f })), timer: { ...INFO_TIMER_DEFAULTS }, channelId: null });

export function InfoPostsSection({ guildId }: { guildId: string }) {
  const [posts, setPosts] = useState<InfoPostRow[] | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [d, setD] = useState<Draft>(fresh);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.getInfoPosts(guildId).then((v) => setPosts(v.posts)).catch(() => setPosts([]));
  }, [guildId]);

  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const setTimer = (p: Partial<InfoTimer>) => setD((x) => ({ ...x, timer: { ...x.timer, ...p } }));
  const setField = (n: number, p: Partial<InfoField>) => set({ fields: d.fields.map((f, i) => (i === n ? { ...f, ...p } : f)) });

  // The list you drag: each field by its number, plus "timer" where the timer sits.
  const rows: (number | "timer")[] = d.fields.map((_, n) => n);
  if (d.timer.on) rows.splice(Math.min(d.timer.pos ?? 0, d.fields.length), 0, "timer");
  const [grab, setGrab] = useState<number | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const endDrag = () => {
    setGrab(null);
    setDragFrom(null);
    setOver(null);
  };
  function move(from: number, to: number) {
    if (to < 0 || to >= rows.length || from === to) return;
    const next = [...rows];
    const [r] = next.splice(from, 1);
    next.splice(to, 0, r);
    const fields = next.filter((x): x is number => x !== "timer").map((n) => d.fields[n]);
    const pos = next.indexOf("timer");
    setD((x) => ({ ...x, fields, timer: pos >= 0 ? { ...x.timer, pos } : x.timer }));
  }
  const removeField = (n: number) => setD((x) => ({ ...x, fields: x.fields.filter((_, i) => i !== n), timer: { ...x.timer, pos: (x.timer.pos ?? 0) > n ? x.timer.pos - 1 : x.timer.pos } }));

  // Formatting buttons: wrap the highlighted words (or a sample) in Discord's marks.
  function format(n: number, before: string, after: string, sample: string) {
    const el = document.getElementById(`ip-val-${n}`) as HTMLTextAreaElement | null;
    const v = d.fields[n].value;
    const [a, b] = el ? [el.selectionStart, el.selectionEnd] : [v.length, v.length];
    const picked = v.slice(a, b) || sample;
    setField(n, { value: (v.slice(0, a) + before + picked + after + v.slice(b)).slice(0, 1000) });
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(a + before.length, a + before.length + picked.length);
    });
  }

  function open(p: InfoPostRow | null) {
    setMsg(null);
    setEditing(p ? p.id : "new");
    setD(p ? { channelId: p.channelId, title: p.title, fields: p.fields.map((f) => ({ ...f })), color: p.color, logoUrl: p.logoUrl, bannerUrl: p.bannerUrl, footer: p.footer, editRoleIds: [...p.editRoleIds], timer: { ...INFO_TIMER_DEFAULTS, ...(p.timer ?? {}) } } : fresh());
  }

  async function save() {
    if (!d.channelId) return;
    setBusy(true);
    setMsg(null);
    try {
      const v = await api.saveInfoPost(guildId, editing === "new" ? null : editing, { ...d, channelId: d.channelId });
      setPosts(v.posts);
      if (v.error) setMsg({ ok: false, text: `Saved, but ${v.error}` });
      else {
        setMsg({ ok: true, text: editing === "new" ? "✅ Posted." : "✅ Saved and the post is updated." });
        setEditing(null);
      }
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Delete this board? It's taken down from Discord too.")) return;
    setBusy(true);
    try {
      setPosts((await api.deleteInfoPost(guildId, id)).posts);
      if (editing === id) setEditing(null);
    } finally {
      setBusy(false);
    }
  }

  const named = d.fields.filter((f) => f.name.trim());
  const missing = [!d.channelId && "Pick a channel", !named.length && "Add a field with a heading", d.timer.on && d.timer.mode === "down" && !d.timer.at && "Pick when the timer ends"].filter(Boolean) as string[];
  const shownTimer = { ...d.timer, at: d.timer.at ?? new Date().toISOString() };
  const tt = infoTimerText(shownTimer);
  const layout = infoBoardLayout(named, shownTimer);

  return (
    <div className="grid gap-4">
      {posts === null ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <ul className="grid gap-2">
          {posts.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate">
                  {p.title || "Untitled board"}
                  {p.timer?.on ? " · ⏱️" : ""}
                </p>
                <p className="text-xs text-slate-500">
                  {p.fields.map((f) => f.name).join(" · ")} · {p.editRoleIds.length ? `${p.editRoleIds.length} role${p.editRoleIds.length === 1 ? "" : "s"} can update` : "only Manage Server can update"}
                </p>
              </div>
              <button type="button" className={btn2} disabled={busy} onClick={() => open(p)}>
                Edit
              </button>
              <button type="button" className={`${btn2} text-rose-400`} disabled={busy} onClick={() => void remove(p.id)}>
                Delete
              </button>
            </li>
          ))}
          {posts.length === 0 && editing === null && <p className="text-sm text-slate-500">No boards yet.</p>}
        </ul>
      )}
      {editing === null && (
        <button type="button" className={`justify-self-start ${btn}`} onClick={() => open(null)}>
          + New Info Board
        </button>
      )}
      {msg && editing === null && <p className={`text-xs ${msg.ok ? "text-emerald-400" : "text-rose-400"}`}>{msg.text}</p>}

      {editing !== null && (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,1fr)] items-start rounded-xl border border-neon-blue/30 bg-neon-blue/5 p-4">
          <div className="grid gap-4 min-w-0">
            <div>
              <label className={label} htmlFor="ip-title">Title (big heading above the post)</label>
              <input id="ip-title" className={field} maxLength={200} value={d.title} onChange={(e) => set({ title: e.target.value })} />
            </div>
            <div className={`rounded-xl border px-3 py-2.5 grid gap-3 ${d.timer.on ? "border-neon-blue/30 bg-neon-blue/5" : "border-white/10"}`}>
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">⏱️ Timer on the board</p>
                  <p className="text-xs text-slate-500">Counts up (like a server&apos;s lifetime) or down (like time until an event), and changes once a minute. It starts as a big clock at the top: drag ⏱️ Timer in the list below to move it.</p>
                </div>
                <ToggleSwitch enabled={d.timer.on} onChange={(on) => setTimer({ on })} label="Timer on the board" />
              </div>
              {d.timer.on && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className={label} htmlFor="ip-tlabel">Timer name</label>
                      <input id="ip-tlabel" className={field} maxLength={60} value={d.timer.label} onChange={(e) => setTimer({ label: e.target.value })} />
                    </div>
                    <div>
                      <span className={label}>Counts</span>
                      <div className="flex gap-1.5">
                        {(
                          [
                            ["up", "⏱️ Up"],
                            ["down", "⏳ Down"],
                          ] as const
                        ).map(([m, t]) => (
                          <button key={m} type="button" aria-pressed={d.timer.mode === m} onClick={() => setTimer({ mode: m, at: null, followClan: false })} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${d.timer.mode === m ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300"}`}>
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  {d.timer.mode === "up" ? (
                    <>
                      {!d.timer.followClan && (
                        <div>
                          <label className={label} htmlFor="ip-tstart">Started at (now or earlier)</label>
                          <input id="ip-tstart" type="datetime-local" className={field} max={toLocal(null)} value={toLocal(d.timer.at)} onChange={(e) => setTimer({ at: fromLocal(e.target.value) })} />
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold">🖥️ Follow our ROB RUN clan server</p>
                          <p className="text-xs text-slate-500">Counts from when the clan server opened, and switches by itself when you pick a new one (Game Tools › ROB RUN).</p>
                        </div>
                        <ToggleSwitch enabled={d.timer.followClan} onChange={(followClan) => setTimer({ followClan })} label="Follow our ROB RUN clan server" />
                      </div>
                    </>
                  ) : (
                    <div>
                      <label className={label} htmlFor="ip-tend">Ends at</label>
                      <input id="ip-tend" type="datetime-local" className={field} value={d.timer.at ? toLocal(d.timer.at) : ""} onChange={(e) => setTimer({ at: fromLocal(e.target.value) })} />
                    </div>
                  )}
                  <div className="grid gap-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">Small line under the clock</p>
                        <p className="text-xs text-slate-500">
                          Type your own words, or leave it empty for &quot;{infoTimerDefaultNote(d.timer.mode)}&quot;. <code className="text-neon-blue">{"{date}"}</code> shows the date and time, <code className="text-neon-blue">{"{relative}"}</code> shows &quot;in 2 hours&quot; or &quot;3 days ago&quot;.
                        </p>
                      </div>
                      <ToggleSwitch enabled={d.timer.showNote !== false} onChange={(showNote) => setTimer({ showNote })} label="Small line under the clock" />
                    </div>
                    {d.timer.showNote !== false && <input aria-label="Small line under the clock" className={field} maxLength={150} placeholder={infoTimerDefaultNote(d.timer.mode)} value={d.timer.note ?? ""} onChange={(e) => setTimer({ note: e.target.value })} />}
                  </div>
                  <p className="text-xs text-slate-500">In Discord, people with a picked role get ⏱️ Set timer{d.timer.mode === "up" ? " and 🔄 Start at 0" : ""} on the board. Set timer can change the time, the name and the small line.</p>
                </>
              )}
            </div>
            <div>
              <span className={label}>Fields: the heading, then the words under it. Several lines become a list. Pick a style once and every Update in Discord keeps it. Drag ⠿ to change the order{d.timer.on ? " (the timer too)" : ""}.</span>
              <div className="grid gap-2">
                {rows.map((r, i) => (
                  <div
                    key={r === "timer" ? "timer" : `f${r}`}
                    draggable={grab === i}
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      setDragFrom(i);
                    }}
                    onDragOver={(e) => {
                      if (dragFrom === null) return;
                      e.preventDefault();
                      if (over !== i) setOver(i);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragFrom !== null) move(dragFrom, i);
                      endDrag();
                    }}
                    onDragEnd={endDrag}
                    className={`grid gap-2 rounded-lg border p-2.5 ${r === "timer" ? "border-neon-blue/40 bg-neon-blue/5" : "border-white/10"} ${dragFrom === i ? "opacity-40" : ""} ${over === i && dragFrom !== null && dragFrom !== i ? "ring-2 ring-neon-blue" : ""}`}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        role="button"
                        tabIndex={-1}
                        aria-hidden="true"
                        title="Drag to move"
                        className="flex h-10 w-5 shrink-0 cursor-grab select-none items-center justify-center text-lg leading-none text-slate-500 active:cursor-grabbing"
                        onMouseDown={() => setGrab(i)}
                        onMouseUp={() => setGrab(null)}
                        onTouchStart={() => setGrab(i)}
                      >
                        ⠿
                      </span>
                      {r === "timer" ? (
                        <input className={`${field} h-10`} maxLength={60} aria-label="Timer name" placeholder="⏱️ Timer name" value={d.timer.label} onChange={(e) => setTimer({ label: e.target.value })} />
                      ) : (
                        <input className={`${field} h-10`} maxLength={45} aria-label={`Field ${r + 1} heading`} placeholder="Heading, like Server:" value={d.fields[r].name} onChange={(e) => setField(r, { name: e.target.value })} />
                      )}
                      <button type="button" aria-label="Move up" disabled={i === 0} className={iconBtn} onClick={() => move(i, i - 1)}>
                        ↑
                      </button>
                      <button type="button" aria-label="Move down" disabled={i === rows.length - 1} className={iconBtn} onClick={() => move(i, i + 1)}>
                        ↓
                      </button>
                      {r === "timer" ? (
                        <span className="h-10 w-10 shrink-0" aria-hidden="true" />
                      ) : (
                        <button type="button" aria-label={`Remove field ${r + 1}`} className={iconBtn} onClick={() => removeField(r)}>
                          ✕
                        </button>
                      )}
                    </div>
                    {r === "timer" && <p className="pl-7 text-xs text-slate-400">⏱️ Timer · {i === 0 ? "the big clock at the top of the post" : "sits between the fields"}. Its time and small line are set in the timer box above.</p>}
                    {r !== "timer" && (
                      <>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="mr-1 text-[11px] text-slate-500">Style:</span>
                          {INFO_FIELD_STYLES.map((st) => (
                            <button key={st.id} type="button" aria-pressed={(d.fields[r].style ?? "plain") === st.id} onClick={() => setField(r, { style: st.id })} className={`inline-flex h-7 items-center rounded-md border px-2.5 text-xs font-semibold ${(d.fields[r].style ?? "plain") === st.id ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300"}`}>
                              {st.label}
                            </button>
                          ))}
                          <span className="mx-1 h-5 w-px bg-white/10" aria-hidden="true" />
                          {FORMATS.map((x) => (
                            <button key={x.label} type="button" title={x.label} aria-label={x.label} onClick={() => format(r, x.before, x.after, x.sample)} className={`inline-flex h-7 min-w-7 items-center justify-center rounded-md border border-white/10 px-1.5 text-xs text-slate-200 hover:border-white/25 ${x.cls}`}>
                              {x.text}
                            </button>
                          ))}
                        </div>
                        <textarea id={`ip-val-${r}`} className={field} rows={Math.min(5, Math.max(1, d.fields[r].value.split("\n").length))} maxLength={1000} aria-label={`Field ${r + 1} words`} placeholder="The words under it" value={d.fields[r].value} onChange={(e) => setField(r, { value: e.target.value })} />
                      </>
                    )}
                  </div>
                ))}
              </div>
              {d.fields.length < INFO_FIELDS_MAX && (
                <button type="button" className="mt-2 w-full rounded-lg border border-dashed border-white/15 py-2 text-sm font-semibold text-neon-blue" onClick={() => set({ fields: [...d.fields, { name: "", value: "" }] })}>
                  + Add a field (up to {INFO_FIELDS_MAX})
                </button>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className={label}>Logo (top right)</span>
                <ImageUrlField guildId={guildId} value={d.logoUrl} onChange={(logoUrl) => set({ logoUrl })} placeholder="https://… or upload" />
              </div>
              <div>
                <span className={label}>Banner (bottom)</span>
                <ImageUrlField guildId={guildId} value={d.bannerUrl} onChange={(bannerUrl) => set({ bannerUrl })} placeholder="https://… or upload" />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className={label}>Channel</span>
                <ChannelSelect guildId={guildId} value={d.channelId} onChange={(id) => set({ channelId: id || null })} placeholder="Pick a channel" />
              </div>
              <div>
                <label className={label} htmlFor="ip-footer">Footer (small text at the bottom)</label>
                <input id="ip-footer" className={field} maxLength={200} placeholder="Like Clan FUBAR" value={d.footer} onChange={(e) => set({ footer: e.target.value })} />
              </div>
            </div>
            <div>
              <span className={label}>🔒 Who can tap Update</span>
              <RolesPicker guildId={guildId} value={d.editRoleIds} onChange={(editRoleIds) => set({ editRoleIds })} empty="No roles picked: only people with Manage Server can update it." add="Add a role that can update…" />
              <p className="text-xs text-slate-500 mt-1.5">Everyone else who taps Update gets a private &quot;only picked roles&quot; message. People with Manage Server can always update it.</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className={btn} disabled={busy || missing.length > 0} title={missing[0]} onClick={() => void save()}>
                {busy ? "Saving…" : editing === "new" ? "Post it" : "Save and update the post"}
              </button>
              <button type="button" className={btn2} disabled={busy} onClick={() => setEditing(null)}>
                Cancel
              </button>
              {missing.length > 0 && <p className="text-xs text-rose-400">{missing.join(", ")}.</p>}
              {msg && <p className={`text-xs ${msg.ok ? "text-emerald-400" : "text-rose-400"}`}>{msg.text}</p>}
            </div>
          </div>
          <div className="grid gap-2 min-w-0">
            <p className="text-sm font-medium">👁 Preview in Discord</p>
            <DiscordMessage content={d.title ? `# ${d.title}` : null} time="Today at 5:00 AM">
              <DiscordEmbed color={d.color} description={layout.description} fields={layout.fields} thumbnailUrl={d.logoUrl || null} imageUrl={d.bannerUrl || null} footer={d.footer ? `${d.footer} · Updated • Today at 5:00 AM` : "Updated • Today at 5:00 AM"} />
              <DiscordButtonRow>
                <DiscordButton label="Update" emoji="✏️" />
                {tt && <DiscordButton label="Set timer" emoji="⏱️" />}
                {tt && d.timer.mode === "up" && <DiscordButton label="Start at 0" emoji="🔄" />}
              </DiscordButtonRow>
            </DiscordMessage>
          </div>
        </div>
      )}
    </div>
  );
}

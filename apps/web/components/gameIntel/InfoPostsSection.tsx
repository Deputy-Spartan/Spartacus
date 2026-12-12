"use client";

import { useEffect, useState } from "react";
import { INFO_FIELDS_MAX, INFO_POST_DEFAULTS, infoFieldInline, infoFieldValue, type InfoPostInput } from "@spartacus/shared";
import { api, type InfoPostRow } from "../../lib/api";
import { ChannelSelect } from "../ui/ChannelSelect";
import { RolesPicker } from "../ui/RolesPicker";
import { ImageUrlField } from "../ui/ImageUrlField";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../ui/DiscordPreview";

// Game Intel › 📌 Server info posts. Make the post here once; after that,
// people with a picked role tap ✏️ Update in Discord to change the words
// under each heading.

const label = "text-xs font-semibold text-slate-400 block mb-1.5";
const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const btn = "rounded-lg bg-neon-blue px-4 py-2 text-sm font-semibold text-base-950 disabled:opacity-40";
const btn2 = "rounded-lg border border-white/10 px-3 py-2 text-sm font-semibold hover:border-white/25 disabled:opacity-40";

type Draft = Omit<InfoPostInput, "channelId"> & { channelId: string | null };
const fresh = (): Draft => ({ ...INFO_POST_DEFAULTS, fields: INFO_POST_DEFAULTS.fields.map((f) => ({ ...f })), channelId: null });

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
  const setField = (n: number, p: Partial<{ name: string; value: string }>) => set({ fields: d.fields.map((f, i) => (i === n ? { ...f, ...p } : f)) });

  function open(p: InfoPostRow | null) {
    setMsg(null);
    setEditing(p ? p.id : "new");
    setD(p ? { channelId: p.channelId, title: p.title, fields: p.fields.map((f) => ({ ...f })), color: p.color, logoUrl: p.logoUrl, bannerUrl: p.bannerUrl, footer: p.footer, editRoleIds: [...p.editRoleIds] } : fresh());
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
    if (!confirm("Delete this post? It's taken down from Discord too.")) return;
    setBusy(true);
    try {
      setPosts((await api.deleteInfoPost(guildId, id)).posts);
      if (editing === id) setEditing(null);
    } finally {
      setBusy(false);
    }
  }

  const named = d.fields.filter((f) => f.name.trim());
  const missing = [!d.channelId && "Pick a channel", !named.length && "Add a field with a heading"].filter(Boolean) as string[];

  return (
    <div className="grid gap-4">
      {posts === null ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <ul className="grid gap-2">
          {posts.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold truncate">{p.title || "Untitled post"}</p>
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
          {posts.length === 0 && editing === null && <p className="text-sm text-slate-500">No info posts yet.</p>}
        </ul>
      )}
      {editing === null && (
        <button type="button" className={`justify-self-start ${btn}`} onClick={() => open(null)}>
          + New info post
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
            <div>
              <span className={label}>Fields: the heading, then the words under it. Several lines become a list.</span>
              <div className="grid gap-2">
                {d.fields.map((f, n) => (
                  <div key={n} className="grid gap-2 sm:grid-cols-[180px_minmax(0,1fr)_auto] items-start">
                    <input className={field} maxLength={45} aria-label={`Field ${n + 1} heading`} placeholder="Heading, like Server:" value={f.name} onChange={(e) => setField(n, { name: e.target.value })} />
                    <textarea className={field} rows={Math.min(5, Math.max(1, f.value.split("\n").length))} maxLength={1000} aria-label={`Field ${n + 1} words`} placeholder="The words under it" value={f.value} onChange={(e) => setField(n, { value: e.target.value })} />
                    <button type="button" aria-label={`Remove field ${n + 1}`} className={`${btn2} text-slate-400`} onClick={() => set({ fields: d.fields.filter((_, i) => i !== n) })}>
                      ✕
                    </button>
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
              <DiscordEmbed color={d.color} fields={named.map((f) => ({ name: `__${f.name}__`, value: infoFieldValue(f.value), inline: infoFieldInline(f.value) }))} thumbnailUrl={d.logoUrl || null} imageUrl={d.bannerUrl || null} footer={d.footer ? `${d.footer} · Updated • Today at 5:00 AM` : "Updated • Today at 5:00 AM"} />
              <DiscordButtonRow>
                <DiscordButton label="Update" emoji="✏️" />
              </DiscordButtonRow>
            </DiscordMessage>
          </div>
        </div>
      )}
    </div>
  );
}

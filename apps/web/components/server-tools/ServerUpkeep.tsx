"use client";

import { useEffect, useState } from "react";
import { api, type EmojiReport, type InviteRow, type OnboardingView, type ServerBackupRow } from "../../lib/api";
import { combinedStatus, useTool } from "../../lib/useTool";
import { ChannelSelect } from "../ui/ChannelSelect";
import { RoleSelect } from "../ui/RoleSelect";
import { RolesPicker } from "../ui/RolesPicker";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { ServerSnapshot } from "./ServerSnapshot";
import { ServerCleanup } from "./ServerCleanup";
import { SaveStatus } from "../ui/SaveStatus";
import { useConfirm } from "../ui/ConfirmDialog";
import { NumberInput, SettingRow, SettingsSection } from "../ui/Settings";
import { btnBlue, btnGhost, card, ChannelsPicker, CommandList, input, Msg, RemoveButton, TimeInput, ToolHeader } from "../tools/ToolBits";

type Note = { ok: boolean; text: string } | undefined;
const errText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ago = (t: number | string | null) => {
  if (!t) return "never";
  const d = Math.floor((Date.now() - new Date(t).getTime()) / 86_400_000);
  return d <= 0 ? "today" : `${d} day${d === 1 ? "" : "s"} ago`;
};

function Health({ guildId }: { guildId: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getHealth>> | null>(null);
  const [note, setNote] = useState<Note>();
  const load = () => {
    setData(null);
    api.getHealth(guildId).then(setData).catch((e) => setNote({ ok: false, text: errText(e, "Couldn't check.") }));
  };
  useEffect(load, [guildId]);
  return (
    <div className="flex flex-col gap-2 py-3">
      {!data ? (
        <p className="text-sm text-slate-400">Checking…</p>
      ) : data.issues.length === 0 ? (
        <p className="text-sm text-emerald-400">✅ No problems found.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm text-slate-300">
          {data.issues.map((x, n) => (
            <li key={n}>
              {x.fixable ? "🔧" : "⚠️"} {x.text.replace(/\*\*/g, "").replace(/<#(\d+)>/g, "a channel").replace(/<@&(\d+)>/g, "a role")}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnGhost} onClick={load}>
          Check again
        </button>
        {!!data?.fixable && (
          <button
            type="button"
            className={btnBlue}
            onClick={async () => {
              try {
                const r = await api.fixHealth(guildId);
                setNote({ ok: true, text: `Fixed ${r.fixed} setting${r.fixed === 1 ? "" : "s"}.` });
                load();
              } catch (e) {
                setNote({ ok: false, text: errText(e, "Couldn't fix.") });
              }
            }}
          >
            Fix {data.fixable} setting{data.fixable === 1 ? "" : "s"}
          </button>
        )}
      </div>
      <Msg m={note} />
    </div>
  );
}

function Kits({ guildId }: { guildId: string }) {
  const kits = useTool(guildId, "categoryKits");
  const [names, setNames] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, Note>>({});
  if (!kits.value) return <p className="py-3 text-sm text-slate-400">{kits.error ?? "Loading…"}</p>;
  const list = kits.value.kits;
  const edit = (n: number, patch: Partial<(typeof list)[number]>) => kits.set({ kits: list.map((k, i) => (i === n ? { ...k, ...patch } : k)) });
  const lines = (v: string) => v.split("\n").map((x) => x.trim()).filter(Boolean);
  return (
    <div className="flex flex-col gap-3 py-3">
      {list.map((k, n) => (
        <div key={k.id} className={card}>
          <input className={input} maxLength={60} placeholder="Kit name, e.g. New game" value={k.name} onChange={(e) => edit(n, { name: e.target.value })} aria-label="Kit name" />
          <div className="grid gap-2 md:grid-cols-2">
            <label className="text-xs text-slate-400">
              Text channels (one per line, {"{name}"} = the name you type)
              <textarea className={`${input} mt-1 min-h-[80px] w-full`} defaultValue={k.textChannels.join("\n")} onBlur={(e) => edit(n, { textChannels: lines(e.target.value) })} placeholder={"{name}-chat\n{name}-lfg"} />
            </label>
            <label className="text-xs text-slate-400">
              Voice channels
              <textarea className={`${input} mt-1 min-h-[80px] w-full`} defaultValue={k.voiceChannels.join("\n")} onBlur={(e) => edit(n, { voiceChannels: lines(e.target.value) })} placeholder={"{name} 1\n{name} 2"} />
            </label>
          </div>
          <div className="flex flex-wrap gap-6 text-sm text-slate-300">
            <label className="flex items-center gap-2">
              <ToggleSwitch size="sm" enabled={k.makeRole} onChange={(on) => edit(n, { makeRole: on })} label="Make a role" />
              Make a role with the same name
            </label>
            <label className="flex items-center gap-2">
              <ToggleSwitch size="sm" enabled={k.privateToRole} onChange={(on) => edit(n, { privateToRole: on })} label="Only that role can see it" />
              Only that role can see it
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input className={input} placeholder="Name, e.g. Marvel Rivals" value={names[k.id] ?? ""} onChange={(e) => setNames({ ...names, [k.id]: e.target.value })} aria-label="Name for this set" />
            <button
              type="button"
              className={btnBlue}
              disabled={!names[k.id]?.trim()}
              onClick={async () => {
                setNotes({ ...notes, [k.id]: { ok: true, text: "Making…" } });
                try {
                  await kits.save();
                  const r = await api.makeKit(guildId, k.id, names[k.id]);
                  setNotes({ ...notes, [k.id]: { ok: true, text: r.made.replace(/\*\*/g, "").replace(/ and the <@&\d+> role/, " and a role") } });
                } catch (e) {
                  setNotes({ ...notes, [k.id]: { ok: false, text: errText(e, "Couldn't make it.") } });
                }
              }}
            >
              Make it
            </button>
            <RemoveButton onClick={() => kits.set({ kits: list.filter((_, i) => i !== n) })} label="Remove kit" />
          </div>
          <Msg m={notes[k.id]} />
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button type="button" className={btnGhost} disabled={list.length >= 15} onClick={() => kits.set({ kits: [...list, { id: Math.random().toString(36).slice(2, 10), name: "New game", textChannels: ["{name}-chat", "{name}-lfg"], voiceChannels: ["{name} 1", "{name} 2"], makeRole: true, privateToRole: false }] })}>
          + Add a kit
        </button>
        <SaveStatus status={kits.status} onSave={() => kits.save()} />
      </div>
    </div>
  );
}

function Emojis({ guildId }: { guildId: string }) {
  const confirm = useConfirm();
  const [data, setData] = useState<EmojiReport | null>(null);
  const [onlyUnused, setOnlyUnused] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<Note>();
  const [upName, setUpName] = useState("");
  const load = () => api.getEmojiReport(guildId).then(setData).catch((e) => setNote({ ok: false, text: errText(e, "Couldn't load emojis.") }));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);
  if (!data) return <p className="py-3 text-sm text-slate-400">Loading…</p>;
  const cutoff = Date.now() - 90 * 86_400_000;
  const emojis = data.emojis.filter((e) => !onlyUnused || (e.lastUsed ?? 0) < cutoff).sort((a, b) => a.uses - b.uses);
  const toggle = (id: string) => setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set([...p, id])));
  return (
    <div className="flex flex-col gap-3 py-3">
      <p className="text-xs text-slate-500">{data.since ? `Counting uses since ${new Date(data.since).toLocaleDateString()}.` : "Counting starts now: check back in a few weeks to see which ones nobody uses."}</p>
      <label className="flex items-center gap-2 text-sm text-slate-300">
        <ToggleSwitch size="sm" enabled={onlyUnused} onChange={setOnlyUnused} label="Only unused in 90 days" />
        Only show ones unused in 90 days
      </label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
        {emojis.map((e) => (
          <div key={e.id} className={`flex flex-col items-center gap-1 rounded-lg border p-2 ${picked.has(e.id) ? "border-rose-400/60 bg-rose-500/10" : "border-white/10"}`}>
            <button type="button" onClick={() => toggle(e.id)} aria-label={`Select ${e.name}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={e.url} alt={e.name} className="h-10 w-10 object-contain" />
            </button>
            <input
              className="w-full rounded bg-transparent text-center text-xs text-slate-300"
              defaultValue={e.name}
              onBlur={async (ev) => {
                if (ev.target.value === e.name) return;
                try {
                  await api.renameEmoji(guildId, e.id, ev.target.value);
                  setNote({ ok: true, text: `Renamed to :${ev.target.value}:` });
                } catch (err) {
                  setNote({ ok: false, text: errText(err, "Couldn't rename.") });
                }
              }}
              aria-label="Emoji name"
            />
            <span className="text-[10px] text-slate-500">
              {e.uses} use{e.uses === 1 ? "" : "s"} · {ago(e.lastUsed)}
            </span>
          </div>
        ))}
      </div>
      {data.stickers.length > 0 && (
        <>
          <p className="text-sm font-semibold text-slate-300">Stickers</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {data.stickers.map((s) => (
              <button key={s.id} type="button" onClick={() => toggle(`s:${s.id}`)} className={`flex flex-col items-center gap-1 rounded-lg border p-2 ${picked.has(`s:${s.id}`) ? "border-rose-400/60 bg-rose-500/10" : "border-white/10"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={s.url} alt={s.name} className="h-12 w-12 object-contain" />
                <span className="text-xs text-slate-300">{s.name}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className={btnGhost}
          disabled={!picked.size}
          onClick={async () => {
            if (!(await confirm(`Delete ${picked.size} emoji/sticker${picked.size === 1 ? "" : "s"}? This can't be undone.`, { title: "Delete?", confirmLabel: "Delete", danger: true }))) return;
            const ids = [...picked].filter((x) => !x.startsWith("s:"));
            const stickers = [...picked].filter((x) => x.startsWith("s:")).map((x) => x.slice(2));
            try {
              const r = await api.deleteEmojis(guildId, ids, stickers);
              setNote({ ok: true, text: `Deleted ${r.deleted}.` });
              setPicked(new Set());
              void load();
            } catch (e) {
              setNote({ ok: false, text: errText(e, "Couldn't delete.") });
            }
          }}
        >
          Delete selected ({picked.size})
        </button>
        <input className={input} placeholder="New emoji name" value={upName} onChange={(e) => setUpName(e.target.value)} aria-label="New emoji name" />
        <label className={`${btnGhost} cursor-pointer`}>
          ⬆️ Upload emoji
          <input
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="hidden"
            onChange={async (ev) => {
              const f = ev.target.files?.[0];
              if (!f) return;
              const b64 = await new Promise<string>((res) => {
                const r = new FileReader();
                r.onload = () => res(String(r.result).split(",")[1] ?? "");
                r.readAsDataURL(f);
              });
              try {
                await api.uploadEmoji(guildId, upName || f.name.replace(/\.\w+$/, ""), b64, f.type);
                setNote({ ok: true, text: "Uploaded." });
                setUpName("");
                void load();
              } catch (e) {
                setNote({ ok: false, text: errText(e, "Couldn't upload.") });
              }
            }}
          />
        </label>
      </div>
      <Msg m={note} />
    </div>
  );
}

function Invites({ guildId }: { guildId: string }) {
  const confirm = useConfirm();
  const [rows, setRows] = useState<InviteRow[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [note, setNote] = useState<Note>();
  const load = () => api.getInvitesList(guildId).then(setRows).catch((e) => setNote({ ok: false, text: errText(e, "Couldn't load invites.") }));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);
  if (!rows) return <div className="py-3"><Msg m={note} /><p className="text-sm text-slate-400">Loading…</p></div>;
  const unused = rows.filter((r) => r.uses === 0);
  return (
    <div className="flex flex-col gap-2 py-3">
      <div className="max-h-80 overflow-auto rounded-lg border border-white/10">
        <table className="w-full text-left text-xs text-slate-300">
          <thead className="text-slate-500">
            <tr>
              <th className="p-2"></th>
              <th className="p-2">Code</th>
              <th className="p-2">Made by</th>
              <th className="p-2">Channel</th>
              <th className="p-2">Joined</th>
              <th className="p-2">Made</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code} className="border-t border-white/5">
                <td className="p-2">
                  <ToggleSwitch size="sm" enabled={picked.has(r.code)} onChange={(on) => setPicked((p) => (on ? new Set([...p, r.code]) : new Set([...p].filter((x) => x !== r.code))))} label={`Select ${r.code}`} />
                </td>
                <td className="p-2 font-mono">{r.code}</td>
                <td className="p-2">{r.inviter ?? "—"}</td>
                <td className="p-2">#{r.channelName ?? "?"}</td>
                <td className="p-2">
                  {r.uses}
                  {r.maxUses ? ` / ${r.maxUses}` : ""}
                </td>
                <td className="p-2">{ago(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnGhost} disabled={!unused.length} onClick={() => setPicked(new Set(unused.map((r) => r.code)))}>
          Select the {unused.length} nobody used
        </button>
        <button
          type="button"
          className={btnBlue}
          disabled={!picked.size}
          onClick={async () => {
            if (!(await confirm(`Delete ${picked.size} invite${picked.size === 1 ? "" : "s"}? Links already shared will stop working.`, { title: "Delete invites?", confirmLabel: "Delete", danger: true }))) return;
            try {
              const r = await api.deleteInvites(guildId, [...picked]);
              setNote({ ok: true, text: `Deleted ${r.deleted}.` });
              setPicked(new Set());
              void load();
            } catch (e) {
              setNote({ ok: false, text: errText(e, "Couldn't delete.") });
            }
          }}
        >
          Delete selected ({picked.size})
        </button>
      </div>
      <Msg m={note} />
    </div>
  );
}

function Compare({ guildId }: { guildId: string }) {
  const [backups, setBackups] = useState<ServerBackupRow[]>([]);
  const [a, setA] = useState("");
  const [b, setB] = useState("now");
  const [out, setOut] = useState<Awaited<ReturnType<typeof api.compareBackups>> | null>(null);
  const [note, setNote] = useState<Note>();
  useEffect(() => {
    api.getServerBackups(guildId).then((l) => {
      setBackups(l);
      if (l[0]) setA(l[0].id);
    }).catch(() => null);
  }, [guildId]);
  const opt = (id: string) => (
    <>
      {backups.map((x) => (
        <option key={x.id} value={x.id}>
          {x.name} ({new Date(x.createdAt).toLocaleDateString()})
        </option>
      ))}
      {id !== "a" && <option value="now">Now (the server as it is)</option>}
    </>
  );
  const Block = ({ title, items, sign }: { title: string; items: string[]; sign: string }) =>
    items.length ? (
      <div>
        <p className="text-xs font-semibold text-slate-400">
          {title} ({items.length})
        </p>
        <ul className="text-sm text-slate-300">
          {items.slice(0, 50).map((x, n) => (
            <li key={n}>
              {sign} {x}
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  if (!backups.length) return <p className="py-3 text-sm text-slate-500">No backups yet. Make one on the Server Backup page first.</p>;
  return (
    <div className="flex flex-col gap-3 py-3">
      <div className="grid gap-2 md:grid-cols-[1fr_auto_1fr_auto] md:items-center">
        <select className={input} value={a} onChange={(e) => setA(e.target.value)} aria-label="Older backup">
          {opt("a")}
        </select>
        <span className="text-center text-slate-500">vs</span>
        <select className={input} value={b} onChange={(e) => setB(e.target.value)} aria-label="Newer backup">
          {opt("b")}
        </select>
        <button
          type="button"
          className={btnBlue}
          onClick={async () => {
            try {
              setOut(await api.compareBackups(guildId, a, b));
              setNote(undefined);
            } catch (e) {
              setNote({ ok: false, text: errText(e, "Couldn't compare.") });
            }
          }}
        >
          Compare
        </button>
      </div>
      <Msg m={note} />
      {out &&
        (Object.values(out).every((l) => !l.length) ? (
          <p className="text-sm text-emerald-400">No differences.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            <Block title="Roles added" items={out.rolesAdded} sign="+" />
            <Block title="Roles removed" items={out.rolesRemoved} sign="−" />
            <Block title="Role changes" items={out.rolesChanged} sign="~" />
            <Block title="Channels added" items={out.channelsAdded} sign="+" />
            <Block title="Channels removed" items={out.channelsRemoved} sign="−" />
            <Block title="Channel changes" items={out.channelsChanged} sign="~" />
          </div>
        ))}
    </div>
  );
}

function BulkRole({ guildId }: { guildId: string }) {
  const [text, setText] = useState("");
  const [roleId, setRoleId] = useState<string | null>(null);
  const [give, setGive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>();
  return (
    <div className="flex flex-col gap-2 py-3">
      <textarea className={`${input} min-h-[120px]`} placeholder={"Usernames, display names, IDs or @mentions\none per line or split with commas"} value={text} onChange={(e) => setText(e.target.value)} aria-label="Member list" />
      <div className="grid gap-2 md:grid-cols-[1fr_auto_auto] md:items-center">
        <RoleSelect guildId={guildId} value={roleId} onChange={(id) => setRoleId(id || null)} placeholder="Pick a role" />
        <label className="flex items-center gap-2 text-sm text-slate-300">
          <ToggleSwitch size="sm" enabled={give} onChange={setGive} label="Give (off = take away)" />
          {give ? "Give the role" : "Take the role away"}
        </label>
        <button
          type="button"
          className={btnBlue}
          disabled={busy || !roleId || !text.trim()}
          onClick={async () => {
            setBusy(true);
            setNote({ ok: true, text: "Working… (big lists take a minute)" });
            try {
              const r = await api.bulkRole(guildId, text, roleId!, give);
              setNote({ ok: !r.notFound.length, text: `${give ? "Gave" : "Took"} the role ${give ? "to" : "from"} ${r.done} of ${r.total}.${r.notFound.length ? ` Not found: ${r.notFound.slice(0, 20).join(", ")}${r.notFound.length > 20 ? "…" : ""}` : ""}` });
            } catch (e) {
              setNote({ ok: false, text: errText(e, "Couldn't do it.") });
            }
            setBusy(false);
          }}
        >
          Go
        </button>
      </div>
      <Msg m={note} />
    </div>
  );
}

function Onboarding({ guildId }: { guildId: string }) {
  const [o, setO] = useState<OnboardingView | null>(null);
  const [note, setNote] = useState<Note>();
  useEffect(() => {
    api.getOnboarding(guildId).then(setO).catch((e) => setNote({ ok: false, text: errText(e, "Couldn't load onboarding.") }));
  }, [guildId]);
  if (!o) return <div className="py-3">{note ? <Msg m={note} /> : <p className="text-sm text-slate-400">Loading…</p>}</div>;
  const setPrompt = (n: number, patch: Partial<OnboardingView["prompts"][number]>) => setO({ ...o, prompts: o.prompts.map((p, i) => (i === n ? { ...p, ...patch } : p)) });
  return (
    <div className="flex flex-col gap-3 py-3">
      <label className="flex items-center gap-2 text-sm text-slate-300">
        <ToggleSwitch enabled={o.enabled} onChange={(on) => setO({ ...o, enabled: on })} label="Onboarding on" />
        Onboarding on
      </label>
      <div>
        <p className="mb-1 text-xs text-slate-400">Default channels everyone gets (Discord needs at least 7 that @everyone can read)</p>
        <ChannelsPicker guildId={guildId} value={o.defaultChannelIds} onChange={(ids) => setO({ ...o, defaultChannelIds: ids })} />
      </div>
      {o.prompts.map((p, n) => (
        <div key={p.id || n} className={card}>
          <input className={input} maxLength={100} placeholder="Question, e.g. What do you play?" value={p.title} onChange={(e) => setPrompt(n, { title: e.target.value })} aria-label="Question" />
          <div className="flex flex-wrap gap-6 text-sm text-slate-300">
            <label className="flex items-center gap-2">
              <ToggleSwitch size="sm" enabled={p.singleSelect} onChange={(on) => setPrompt(n, { singleSelect: on })} label="Pick only one" />
              Pick only one
            </label>
            <label className="flex items-center gap-2">
              <ToggleSwitch size="sm" enabled={p.required} onChange={(on) => setPrompt(n, { required: on })} label="Required" />
              Required
            </label>
            <label className="flex items-center gap-2">
              <ToggleSwitch size="sm" enabled={p.inOnboarding} onChange={(on) => setPrompt(n, { inOnboarding: on })} label="Ask when joining" />
              Ask when joining
            </label>
          </div>
          {p.options.map((op, k) => {
            const setOp = (patch: Partial<typeof op>) => setPrompt(n, { options: p.options.map((x, i) => (i === k ? { ...x, ...patch } : x)) });
            return (
              <div key={op.id || k} className="flex flex-col gap-2 rounded-lg border border-white/5 p-2">
                <div className="grid gap-2 md:grid-cols-[80px_1fr_1fr_auto]">
                  <input className={input} maxLength={60} placeholder="🎮" value={op.emoji} onChange={(e) => setOp({ emoji: e.target.value })} aria-label="Emoji" />
                  <input className={input} maxLength={50} placeholder="Answer, e.g. Apex" value={op.title} onChange={(e) => setOp({ title: e.target.value })} aria-label="Answer" />
                  <input className={input} maxLength={100} placeholder="Description (optional)" value={op.description} onChange={(e) => setOp({ description: e.target.value })} aria-label="Description" />
                  <RemoveButton onClick={() => setPrompt(n, { options: p.options.filter((_, i) => i !== k) })} label="Remove answer" />
                </div>
                <div className="grid gap-2 md:grid-cols-2">
                  <RolesPicker guildId={guildId} value={op.roleIds} onChange={(ids) => setOp({ roleIds: ids })} />
                  <ChannelsPicker guildId={guildId} value={op.channelIds} onChange={(ids) => setOp({ channelIds: ids })} add="Add a channel they get" empty="No extra channels." />
                </div>
              </div>
            );
          })}
          <div className="flex gap-2">
            <button type="button" className={btnGhost} disabled={p.options.length >= 50} onClick={() => setPrompt(n, { options: [...p.options, { id: "", title: "", description: "", emoji: "", roleIds: [], channelIds: [] }] })}>
              + Add an answer
            </button>
            <RemoveButton onClick={() => setO({ ...o, prompts: o.prompts.filter((_, i) => i !== n) })} label="Remove question" />
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnGhost} disabled={o.prompts.length >= 15} onClick={() => setO({ ...o, prompts: [...o.prompts, { id: "", title: "", singleSelect: false, required: false, inOnboarding: true, options: [] }] })}>
          + Add a question
        </button>
        <button
          type="button"
          className={btnBlue}
          onClick={async () => {
            setNote({ ok: true, text: "Saving to Discord…" });
            try {
              setO(await api.saveOnboarding(guildId, o));
              setNote({ ok: true, text: "Saved. New members see it when they join." });
            } catch (e) {
              setNote({ ok: false, text: errText(e, "Discord didn't accept it.") });
            }
          }}
        >
          Save to Discord
        </button>
      </div>
      <Msg m={note} />
    </div>
  );
}

function Naming({ guildId }: { guildId: string }) {
  const rules = useTool(guildId, "namingRules");
  const [issues, setIssues] = useState<Awaited<ReturnType<typeof api.getNamingIssues>> | null>(null);
  const [note, setNote] = useState<Note>();
  if (!rules.value) return <p className="py-3 text-sm text-slate-400">{rules.error ?? "Loading…"}</p>;
  const r = rules.value;
  const check = async () => {
    await rules.save();
    setIssues(await api.getNamingIssues(guildId));
  };
  return (
    <div className="flex flex-col gap-3 py-3">
      <SettingRow label="Channels start with an emoji">
        <ToggleSwitch enabled={r.emojiFirst} onChange={(on) => rules.set({ emojiFirst: on })} label="Channels start with an emoji" />
      </SettingRow>
      <SettingRow label="Between emoji and name">
        <select className={input} value={r.separator} onChange={(e) => rules.set({ separator: e.target.value })} aria-label="Separator">
          {["│", "┃", "・", "|", "-", "»", " "].map((s) => (
            <option key={s} value={s}>
              🎮{s}general {s === " " ? "(space)" : ""}
            </option>
          ))}
        </select>
      </SettingRow>
      <SettingRow label="Categories">
        <select className={input} value={r.categoryCase} onChange={(e) => rules.set({ categoryCase: e.target.value as typeof r.categoryCase })} aria-label="Category case">
          <option value="upper">UPPERCASE</option>
          <option value="title">Title Case</option>
          <option value="keep">Leave as is</option>
        </select>
      </SettingRow>
      <SettingRow label="Voice channels">
        <select className={input} value={r.voiceCase} onChange={(e) => rules.set({ voiceCase: e.target.value as typeof r.voiceCase })} aria-label="Voice case">
          <option value="title">Title Case</option>
          <option value="lower">lowercase</option>
          <option value="keep">Leave as is</option>
        </select>
      </SettingRow>
      <SettingRow label="Roles">
        <select className={input} value={r.roleCase} onChange={(e) => rules.set({ roleCase: e.target.value as typeof r.roleCase })} aria-label="Role case">
          <option value="keep">Leave as is</option>
          <option value="title">Title Case</option>
        </select>
      </SettingRow>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnGhost} onClick={() => void check().catch((e) => setNote({ ok: false, text: errText(e, "Couldn't check.") }))}>
          Check names
        </button>
        {!!issues?.filter((x) => !x.needsEmoji).length && (
          <button
            type="button"
            className={btnBlue}
            onClick={async () => {
              try {
                const f = await api.fixNames(guildId);
                setNote({ ok: true, text: `Renamed ${f.fixed}.` });
                await check();
              } catch (e) {
                setNote({ ok: false, text: errText(e, "Couldn't fix.") });
              }
            }}
          >
            Fix {issues.filter((x) => !x.needsEmoji).length}
          </button>
        )}
      </div>
      {issues && (
        <ul className="max-h-72 overflow-auto text-sm text-slate-300">
          {issues.length === 0 && <li className="text-emerald-400">✅ Everything matches.</li>}
          {issues.map((x) => (
            <li key={x.id}>
              {x.kind === "role" ? "@" : "#"}
              {x.name} → {x.needsEmoji ? <span className="text-amber-300">needs an emoji (add it yourself)</span> : <b>{x.fixed}</b>}
            </li>
          ))}
        </ul>
      )}
      <Msg m={note} />
    </div>
  );
}

export default function UpkeepPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const nightly = useTool(guildId, "nightlyCleanup");
  const report = useTool(guildId, "ownerReport");
  const [notes, setNotes] = useState<Record<string, Note>>({});
  const all = [nightly, report];
  if (all.some((t) => t.error)) return <p className="text-rose-400">{all.find((t) => t.error)?.error}</p>;
  if (!nightly.value || !report.value) return <p className="text-slate-400">Loading…</p>;
  const run = async (k: string, fn: () => Promise<string>) => {
    setNotes((n) => ({ ...n, [k]: { ok: true, text: "Working…" } }));
    try {
      await Promise.all(all.map((t) => t.save()));
      const text = await fn();
      setNotes((n) => ({ ...n, [k]: { ok: true, text } }));
    } catch (e) {
      setNotes((n) => ({ ...n, [k]: { ok: false, text: errText(e, "That didn't work.") } }));
    }
  };

  return (
    <div>
      <ToolHeader icon="🧰" title="Server Upkeep" description="Health check, category kits, emoji and invite managers, backup compare, bulk roles from a list, nightly cleanup, onboarding builder, naming rules and a weekly report." />

      <SettingsSection title="📸 Server snapshot" description="Reads the whole server into plain text: every role (and how many have it), every category and channel, who can see or post where, when each was last used, and which Spartacus features use it. Ends with a list of things worth tidying. Changes nothing.">
        <ServerSnapshot guildId={guildId} />
      </SettingsSection>

      <ServerCleanup guildId={guildId} />

      <SettingsSection title="🩺 Server health check" description="Settings that point at deleted channels or roles, channels Spartacus can't use, roles above Spartacus, and missing permissions. Also /health in Discord.">
        <Health guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="🧱 Category kits" description="One tap makes a whole set: category, text and voice channels, and a role, like for a new game or squad.">
        <Kits guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="😀 Emoji and sticker manager" description="Upload, rename and remove emojis and stickers, and see which ones nobody uses. Tap a picture to select it.">
        <Emojis guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="🔗 Invite manager" description="Every invite, who made it and how many joined. Delete old ones in one go (or /upkeep invites).">
        <Invites guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="🔍 Compare backups" description="Pick two backups (or a backup and now) and see what changed.">
        <Compare guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="📋 Bulk role from a list" description="Paste names or IDs and give or take a role from all of them.">
        <BulkRole guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="🌙 Nightly cleanup" description="Every night: close quiet threads, remove empty voice channels in chosen categories, and clear old Spartacus messages from chosen channels.">
        <SettingRow label="Nightly cleanup">
          <ToggleSwitch enabled={nightly.value.enabled} onChange={(on) => nightly.set({ enabled: on })} label="Nightly cleanup" />
        </SettingRow>
        <SettingRow label="Runs at">
          <TimeInput label="Time" value={nightly.value.time} onChange={(t) => nightly.set({ time: t })} />
        </SettingRow>
        <SettingRow label="Close threads quiet for (days)" help="0 = don't close threads.">
          <NumberInput label="Days" value={nightly.value.archiveThreadsDays} min={0} max={90} onChange={(d) => nightly.set({ archiveThreadsDays: d })} />
        </SettingRow>
        <SettingRow label="Remove empty voice channels in" help="Only voice channels at least an hour old." wide>
          <ChannelsPicker guildId={guildId} kind="category" value={nightly.value.emptyVoiceCategoryIds} onChange={(ids) => nightly.set({ emptyVoiceCategoryIds: ids })} add="Add a category" empty="None." />
        </SettingRow>
        <SettingRow label="Clear old Spartacus messages in" wide>
          <ChannelsPicker guildId={guildId} value={nightly.value.botMessageChannelIds} onChange={(ids) => nightly.set({ botMessageChannelIds: ids })} empty="None." />
        </SettingRow>
        <SettingRow label="…older than (days)">
          <NumberInput label="Days" value={nightly.value.botMessageDays} min={1} max={13} onChange={(d) => nightly.set({ botMessageDays: d })} />
        </SettingRow>
        <SettingRow label="Post what it did in">
          <ChannelSelect guildId={guildId} value={nightly.value.reportChannelId} onChange={(id) => nightly.set({ reportChannelId: id || null })} placeholder="Nowhere" />
        </SettingRow>
        <div className="py-2">
          <button type="button" className={btnGhost} onClick={() => run("nightly", async () => { const r = await api.runNightlyCleanup(guildId); return r.done.length ? `Done: ${r.done.join(", ")}.` : "Nothing to tidy."; })}>
            Run it now
          </button>
          <Msg m={notes.nightly} />
        </div>
      </SettingsSection>

      <SettingsSection title="🚪 Onboarding builder" description="Discord's join questions (pick your games, region) with the roles and channels each answer gives. Needs a Community server.">
        <Onboarding guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="🏷️ Naming style rules" description="Keep channel and role names the same style. Check lists the ones that don't match; Fix renames them. Also /upkeep names.">
        <Naming guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="📬 Weekly owner report" description="A DM to the owner each week: member growth, most active channels, mod actions and anything that needs attention.">
        <SettingRow label="Weekly report">
          <ToggleSwitch enabled={report.value.enabled} onChange={(on) => report.set({ enabled: on })} label="Weekly report" />
        </SettingRow>
        <SettingRow label="Day">
          <select className={input} value={report.value.day} onChange={(e) => report.set({ day: Number(e.target.value) })} aria-label="Day">
            {DAYS.map((d, i) => (
              <option key={d} value={i}>
                {d}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow label="Time">
          <TimeInput label="Time" value={report.value.time} onChange={(t) => report.set({ time: t })} />
        </SettingRow>
        <SettingRow label="Also post in" help="Handy if the owner has DMs off.">
          <ChannelSelect guildId={guildId} value={report.value.channelId} onChange={(id) => report.set({ channelId: id || null })} placeholder="Owner DM only" />
        </SettingRow>
        <div className="py-2">
          <button type="button" className={btnGhost} onClick={() => run("report", async () => { await api.sendOwnerReport(guildId); return "Sent."; })}>
            Send one now
          </button>
          <Msg m={notes.report} />
        </div>
      </SettingsSection>

      <SettingsSection title="⌨️ Commands" description="These need Manage Server.">
        <CommandList
          items={[
            { cmd: "/health", what: "Find problems, with a Fix button" },
            { cmd: "/upkeep invites", what: "Delete invites nobody used" },
            { cmd: "/upkeep names", what: "Names that don't match your style, with a Fix button" },
          ]}
        />
      </SettingsSection>

      <SaveStatus status={combinedStatus(all.map((t) => t.status))} onSave={() => Promise.all(all.map((t) => t.save()))} />
    </div>
  );
}

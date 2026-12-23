"use client";

import { useEffect, useState } from "react";
import { NeonCard } from "../ui/NeonCard";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { ChannelSelect } from "../ui/ChannelSelect";
import { RoleSelect } from "../ui/RoleSelect";
import { DiscordAvatar } from "../ui/DiscordUser";
import { useConfirm } from "../ui/ConfirmDialog";
import { api, type CcHub, type CcHubDay, type CcHubSettings, type CcHubUser, type CcSharedItem } from "../../lib/api";

// Owner: the ROB RUN Tool control hub. Who has the app, who uses it,
// downloads, speed, problems, and controls for every copy of the app.
// Usage numbers come from the app itself (5-minute reports, version 1.1.4 and up).

function ago(iso: string | null | undefined) {
  if (!iso) return "never";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}
const hours = (min: number) => (min < 60 ? `${min} min` : `${(min / 60).toFixed(min < 600 ? 1 : 0)} h`);
const ms = (v: number | null | undefined) => (v == null ? "–" : `${Math.round(v)} ms`);
const nf = (n: number) => n.toLocaleString("en-US");
const ONLINE_MS = 12 * 60e3;
const cmp = (a: string, b: string) => {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0) ? -1 : 1;
  return 0;
};

type Tab = "overview" | "people" | "speed" | "items" | "controls";

// One-series bar chart: rounded tops on a baseline, 2px gaps, hover shows the day and value.
function Bars({ days, value, fmt, label }: { days: CcHubDay[]; value: (d: CcHubDay) => number | null; fmt: (v: number) => string; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const vals = days.map(value);
  const max = Math.max(1, ...vals.map((v) => v ?? 0));
  const W = 600, H = 120, gap = 2, bw = W / days.length - gap;
  const h = hover != null ? days[hover] : null;
  return (
    <div>
      <div className="flex items-baseline justify-between mb-1">
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-slate-400 h-4">{h ? `${h.day.slice(5)}: ${vals[hover!] == null ? "no data" : fmt(vals[hover!]!)}` : "last 30 days"}</p>
      </div>
      <svg viewBox={`0 0 ${W} ${H + 16}`} className="w-full h-auto" role="img" aria-label={`${label}, last 30 days`} onMouseLeave={() => setHover(null)}>
        <line x1="0" x2={W} y1={H} y2={H} stroke="rgba(255,255,255,.12)" />
        {days.map((d, i) => {
          const v = vals[i] ?? 0;
          const bh = v > 0 ? Math.max(3, (v / max) * (H - 6)) : 0;
          const x = i * (bw + gap);
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)}>
              <rect x={x} y={0} width={bw + gap} height={H} fill="transparent" />
              {bh > 0 && <path d={`M${x},${H} v${-(bh - 4)} q0,-4 4,-4 h${bw - 8} q4,0 4,4 v${bh - 4} z`} fill={hover === i ? "#7cc4ff" : "#3b9eff"} />}
            </g>
          );
        })}
        <text x="0" y={H + 13} fontSize="10" fill="#64748b">{days[0]?.day.slice(5)}</text>
        <text x={W} y={H + 13} fontSize="10" fill="#64748b" textAnchor="end">today</text>
      </svg>
    </div>
  );
}

function Stat({ big, label, sub }: { big: string | number; label: string; sub?: string }) {
  return (
    <NeonCard className="!p-4">
      <p className="text-2xl font-bold text-white">{big}</p>
      <p className="text-sm text-slate-300">{label}</p>
      {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
    </NeonCard>
  );
}

export function CollectionCheckPanel({ guildId }: { guildId: string }) {
  const confirm = useConfirm();
  const [hub, setHub] = useState<CcHub | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [form, setForm] = useState({ message: "", pauseText: "", minVersion: "" });
  const [open, setOpen] = useState<string | null>(null);
  const [showTable, setShowTable] = useState(false);
  const [items, setItems] = useState<CcSharedItem[] | null>(null);
  const loadItems = () => api.getCcItems().then(setItems).catch(() => setError("Could not load the shared items."));
  useEffect(() => {
    if (tab === "items" && !items) loadItems();
  }, [tab]);
  async function takeBack(it: CcSharedItem) {
    if (!(await confirm(`Take ${it.name} back from everyone? Every app drops this picture within 30 minutes.`))) return;
    setBusy(it.id);
    await api.removeCcItem(it.id).catch(() => setError(`Could not remove ${it.name}.`));
    setBusy(null);
    loadItems();
  }

  const load = () =>
    api
      .getCcHub()
      .then((h) => {
        setHub(h);
        setForm({ message: h.settings.message ?? "", pauseText: h.settings.pauseText ?? "", minVersion: h.settings.minVersion ?? "" });
      })
      .catch(() => setError("Could not load the hub. Try again in a moment."));
  useEffect(() => {
    load();
    const t = setInterval(load, 60e3); // keep "online now" fresh
    return () => clearInterval(t);
  }, []);

  async function flip(u: CcHubUser, approved: boolean) {
    setBusy(u.id);
    setError(null);
    try {
      await api.setCcUserApproved(u.id, approved);
      await load();
    } catch {
      setError(`Could not change ${u.username}. Try again.`);
    } finally {
      setBusy(null);
    }
  }
  async function remove(u: CcHubUser) {
    if (!(await confirm(`Remove ${u.username}? They'll be signed out of the app and must sign in again to ask. Their usage numbers are deleted too.`))) return;
    setBusy(u.id);
    await api.removeCcUser(u.id).catch(() => null);
    setBusy(null);
    load();
  }
  async function setPlan(u: CcHubUser, paid: boolean) {
    setBusy(u.id);
    setError(null);
    await api.setCcUserPlan(u.id, paid ? "PAID" : "FREE").then(load).catch(() => setError(`Could not change ${u.username}. Try again.`));
    setBusy(null);
  }
  async function saveNote(u: CcHubUser, note: string) {
    await api.setCcUserNote(u.id, note || null).catch(() => setError("Could not save the note."));
  }
  async function saveSettings(body: Parameters<typeof api.setCcSettings>[0], what: string) {
    setError(null);
    setSaved(null);
    try {
      await api.setCcSettings(body);
      setSaved(what);
      load();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Could not save. Try again.");
    }
  }

  if (!hub) return <p className="text-sm text-slate-500">{error ?? "Loading…"}</p>;
  const s = hub.summary;
  const latest = hub.latestVersion;
  const online = (u: CcHubUser) => !!u.lastSeenAt && Date.now() - new Date(u.lastSeenAt).getTime() < ONLINE_MS;
  const waiting = hub.users.filter((u) => !u.approved && !u.owner);
  const allowed = hub.users.filter((u) => u.approved || u.owner).sort((a, b) => (b.lastSeenAt ?? "").localeCompare(a.lastSeenAt ?? ""));
  const outdated = latest ? allowed.filter((u) => u.appVersion && cmp(u.appVersion, latest) < 0 && u.lastSeenAt && Date.now() - new Date(u.lastSeenAt).getTime() < 30 * 86400e3) : [];
  const today = hub.daily[hub.daily.length - 1];
  const week = hub.daily.slice(-7);
  const avg = (key: "readMs" | "openMs", days: CcHubDay[]) => {
    const v = days.map((d) => d[key]).filter((x): x is number => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const errors = hub.events.filter((e) => e.kind === "error");
  const updates = hub.events.filter((e) => e.kind === "update");

  const TABS: Array<[Tab, string]> = [
    ["overview", "Overview"],
    ["people", `People (${hub.users.length})`],
    ["speed", "Speed & problems"],
    ["items", `Shared items${items ? ` (${items.length})` : ""}`],
    ["controls", "Controls"],
  ];

  const Person = ({ u }: { u: CcHubUser }) => {
    const ls = u.lastStats;
    const isOpen = open === u.id;
    return (
      <div className="py-3 border-b border-white/5 last:border-0">
        <div className="flex items-center gap-3">
          <div className="relative">
            <DiscordAvatar userId={u.discordUserId} avatar={u.avatar} name={u.username} size="md" />
            {online(u) && <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 ring-2 ring-base-950" title="Using it now" />}
          </div>
          <button className="min-w-0 flex-1 text-left" onClick={() => setOpen(isOpen ? null : u.id)}>
            <p className="text-sm font-medium truncate">
              {u.username} {u.owner && <span className="text-[10.5px] text-purple-300 ml-1">(you)</span>}
              {u.plan === "PAID" && !u.owner && <span className="text-[10.5px] text-amber-300 ml-2">★ paid</span>}
              {online(u) && <span className="text-[10.5px] text-emerald-300 ml-2">● using it now</span>}
              {u.appVersion && latest && cmp(u.appVersion, latest) < 0 && <span className="text-[10.5px] text-amber-300 ml-2">▲ old version</span>}
            </p>
            <p className="text-xs text-slate-500 truncate">
              last used {ago(u.lastSeenAt)}
              {u.appVersion ? ` · v${u.appVersion}` : ""}
              {u.month ? ` · ${hours(u.month.minutes)} in 30 days` : ""}
              {u.note ? ` · ${u.note}` : ""}
            </p>
          </button>
          {!u.owner && (
            <button onClick={() => remove(u)} disabled={busy === u.id} className="text-xs text-slate-500 hover:text-red-400 px-2">
              Remove
            </button>
          )}
          <ToggleSwitch enabled={u.approved || u.owner} disabled={u.owner || busy === u.id} onChange={(v) => flip(u, v)} label={`Access for ${u.username}`} />
        </div>
        {isOpen && (
          <div className="mt-3 ml-12 grid gap-x-6 gap-y-1 text-xs text-slate-400 sm:grid-cols-2">
            <p>Discord ID: <span className="text-slate-300">{u.discordUserId}</span></p>
            <p>Signed in first: <span className="text-slate-300">{ago(u.requestedAt)}</span></p>
            <p>Time used (all time): <span className="text-slate-300">{hours(u.totalMinutes ?? 0)}</span></p>
            <p>Inventory reads (all time): <span className="text-slate-300">{nf(u.totalScans ?? 0)}</span></p>
            <p>Days used (30 days): <span className="text-slate-300">{u.month?.days ?? 0}</span></p>
            <p>Labels show after opening: <span className="text-slate-300">{ms(u.month?.openMs)}</span></p>
            <p>One read takes: <span className="text-slate-300">{ms(u.month?.readMs)}</span></p>
            <p>Memory / CPU (highest): <span className="text-slate-300">{u.month ? `${nf(u.month.ramMb)} MB · ${u.month.cpu.toFixed(1)}%` : "–"}</span></p>
            <p>App errors (30 days): <span className={u.month?.errors ? "text-red-300" : "text-slate-300"}>{u.month?.errors ?? 0}</span></p>
            <p>PC: <span className="text-slate-300">{ls ? `${ls.os ?? "?"} · ${ls.screen ?? "?"}` : "no report yet"}</span></p>
            <p>Last report: <span className="text-slate-300">{ls ? `${ago(ls.at)} · scanner ${ls.scanOn ? "on" : "off"} · game ${ls.game ? "open" : "closed"}` : "–"}</span></p>
            {!u.owner && (
              <div className="sm:col-span-2 mt-2 flex items-center justify-between gap-3">
                <span>Paid: opens the pages you marked Paid in the app (Settings › Owner)</span>
                <ToggleSwitch enabled={u.plan === "PAID"} disabled={busy === u.id} onChange={(v) => setPlan(u, v)} label={`Paid for ${u.username}`} />
              </div>
            )}
            <label className="sm:col-span-2 mt-2 flex items-center gap-2">
              Note:
              <input
                defaultValue={u.note ?? ""}
                maxLength={300}
                placeholder="Only you see this"
                onBlur={(e) => e.target.value !== (u.note ?? "") && saveNote(u, e.target.value)}
                className="flex-1 bg-white/5 border border-white/10 rounded-md px-2 py-1 text-slate-200"
              />
            </label>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap gap-1 border-b border-white/10">
        {TABS.map(([k, t]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`px-4 py-2 text-sm font-medium -mb-px border-b-2 ${tab === k ? "border-neon-blue text-white" : "border-transparent text-slate-400 hover:text-slate-200"}`}
          >
            {t}
            {k === "people" && waiting.length > 0 && <span className="ml-1.5 text-[10.5px] bg-amber-500/20 text-amber-300 px-1.5 rounded-full">{waiting.length} waiting</span>}
          </button>
        ))}
      </div>
      {error && <p className="text-sm text-red-400">{error}</p>}
      {hub.settings.paused && (
        <p className="text-sm text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2">⏸ ROB RUN Tool is paused for everyone (except you). Turn it back on in Controls.</p>
      )}

      {tab === "overview" && (
        <>
          <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
            <Stat big={s.onlineNow} label="Using it now" sub="app open in the last 12 min" />
            <Stat big={s.today} label="Used today" sub={`${s.week} this week · ${s.month} this month`} />
            <Stat big={s.approved} label="Have access" sub={`${s.signedIn} signed in · ${s.waiting} waiting`} />
            <Stat big={nf(s.downloadsTotal)} label="Downloads" sub={`${s.downloads30} in 30 days${hub.github ? ` · ${nf(hub.github.exe)} file downloads of v${latest ?? "?"}` : ""}`} />
            <Stat big={hours(s.minutes30)} label="Time used, 30 days" sub={today ? `${hours(today.minutes)} today` : undefined} />
            <Stat big={nf(s.scans30)} label="Inventory reads, 30 days" />
            <Stat big={ms(avg("openMs", week))} label="Labels show after opening" sub={`one read: ${ms(avg("readMs", week))} · last 7 days`} />
            <Stat big={s.errors30} label="App errors, 30 days" sub={s.errors30 ? "see Speed & problems" : "all clear"} />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <NeonCard>
              <Bars days={hub.daily} value={(d) => d.people} fmt={(v) => `${v} ${v === 1 ? "person" : "people"}`} label="People using it each day" />
            </NeonCard>
            <NeonCard>
              <Bars days={hub.daily} value={(d) => d.downloads} fmt={(v) => `${v} downloads`} label="Downloads each day" />
            </NeonCard>
          </div>
          <NeonCard>
            <p className="font-medium mb-2">Versions in use (last 30 days)</p>
            <p className="text-xs text-slate-500 mb-3">Newest on the download page: {latest ? `v${latest}` : "unknown"}{hub.github?.updatedAt ? `, uploaded ${ago(hub.github.updatedAt)}` : ""}.</p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(hub.versions)
                .sort((a, b) => cmp(b[0], a[0]))
                .map(([v, n]) => (
                  <span key={v} className={`text-xs px-2.5 py-1 rounded-full border ${latest && cmp(v, latest) < 0 ? "border-amber-500/40 text-amber-200" : "border-emerald-500/40 text-emerald-200"}`}>
                    {latest && cmp(v, latest) < 0 ? "▲ " : "✓ "}v{v}: {n} {n === 1 ? "person" : "people"}
                  </span>
                ))}
              {Object.keys(hub.versions).length === 0 && <span className="text-xs text-slate-500">No one yet.</span>}
            </div>
            {outdated.length > 0 && <p className="text-xs text-amber-300 mt-3">{outdated.length} on an old version: {outdated.map((u) => u.username).join(", ")}. Their app updates by itself on its next check, or set a minimum version in Controls.</p>}
          </NeonCard>
        </>
      )}

      {tab === "people" && (
        <>
          <NeonCard>
            <p className="font-medium mb-1">Waiting for access ({waiting.length})</p>
            {waiting.length === 0 ? <p className="text-xs text-slate-500">Nobody is waiting.</p> : waiting.map((u) => <Person key={u.id} u={u} />)}
          </NeonCard>
          <NeonCard>
            <p className="font-medium mb-1">Has access ({allowed.length})</p>
            <p className="text-xs text-slate-500 mb-1">Click a name for their numbers. Switch someone off and the app stops for them within 10 minutes.</p>
            {allowed.length === 0 ? <p className="text-xs text-slate-500">Nobody yet.</p> : allowed.map((u) => <Person key={u.id} u={u} />)}
          </NeonCard>
        </>
      )}

      {tab === "speed" && (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <NeonCard>
              <Bars days={hub.daily} value={(d) => d.openMs} fmt={(v) => `${Math.round(v)} ms`} label="Labels show after opening (average)" />
            </NeonCard>
            <NeonCard>
              <Bars days={hub.daily} value={(d) => d.readMs} fmt={(v) => `${Math.round(v)} ms`} label="One inventory read (average)" />
            </NeonCard>
            <NeonCard>
              <Bars days={hub.daily} value={(d) => d.minutes} fmt={(v) => hours(v)} label="Time used each day (everyone)" />
            </NeonCard>
            <NeonCard>
              <Bars days={hub.daily} value={(d) => d.errors} fmt={(v) => `${v} errors`} label="App errors each day" />
            </NeonCard>
          </div>
          <button className="text-xs text-neon-blue hover:underline" onClick={() => setShowTable(!showTable)}>
            {showTable ? "Hide" : "Show"} the numbers as a table
          </button>
          {showTable && (
            <NeonCard className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-slate-500 text-left">
                  <tr>
                    <th className="py-1 pr-3">Day</th><th className="pr-3">People</th><th className="pr-3">Time</th><th className="pr-3">Reads</th><th className="pr-3">Labels show</th><th className="pr-3">One read</th><th className="pr-3">Errors</th><th>Downloads</th>
                  </tr>
                </thead>
                <tbody className="text-slate-300">
                  {[...hub.daily].reverse().map((d) => (
                    <tr key={d.day} className="border-t border-white/5">
                      <td className="py-1 pr-3">{d.day}</td><td className="pr-3">{d.people}</td><td className="pr-3">{hours(d.minutes)}</td><td className="pr-3">{nf(d.scans)}</td><td className="pr-3">{ms(d.openMs)}</td><td className="pr-3">{ms(d.readMs)}</td><td className="pr-3">{d.errors}</td><td>{d.downloads}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </NeonCard>
          )}
          <NeonCard>
            <p className="font-medium mb-2">Problems the app reported ({errors.length})</p>
            {errors.length === 0 ? (
              <p className="text-xs text-slate-500">None. 🎉</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {errors.map((e) => (
                  <div key={e.id} className="text-xs border-l-2 border-red-500/50 pl-3">
                    <p className="text-slate-400">{e.username} · v{e.version ?? "?"} · {ago(e.at)}</p>
                    <p className="text-slate-300 font-mono break-all">{e.text}</p>
                  </div>
                ))}
              </div>
            )}
          </NeonCard>
          <NeonCard>
            <p className="font-medium mb-2">Recent updates ({updates.length})</p>
            {updates.length === 0 ? (
              <p className="text-xs text-slate-500">Nobody has updated since the hub started counting.</p>
            ) : (
              <div className="space-y-1 max-h-64 overflow-y-auto">
                {updates.map((e) => (
                  <p key={e.id} className="text-xs text-slate-400">
                    <span className="text-slate-300">{e.username}</span> · {e.text} · {ago(e.at)}
                  </p>
                ))}
              </div>
            )}
          </NeonCard>
        </>
      )}

      {tab === "items" && (
        <NeonCard>
          <p className="font-medium">Items shared with everyone</p>
          <p className="text-xs text-slate-500 mb-3">
            Teach an item in your own app (Collection Check › Add &amp; fix items), then switch on <b>Shared with everyone</b> next to it. Every app downloads it within 30 minutes, or right away with <b>Get the owner&apos;s items now</b>.
          </p>
          {!items ? (
            <p className="text-xs text-slate-500">Loading…</p>
          ) : items.length === 0 ? (
            <p className="text-xs text-slate-500">Nothing shared yet.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {items.map((it) => (
                <div key={it.id} className="flex items-center gap-3 rounded-lg border border-white/10 bg-white/[.03] p-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`data:image/png;base64,${it.png}`} alt="" className="h-14 w-24 object-contain rounded bg-black/30" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-white truncate">{it.name}</p>
                    <p className="text-xs text-slate-500">
                      {it.size} · ${nf(it.sell)} · {it.cat} · shared {ago(it.updatedAt)}
                    </p>
                  </div>
                  <button disabled={busy === it.id} onClick={() => takeBack(it)} className="text-xs px-2.5 py-1 rounded-md bg-white/10 hover:bg-red-500/20 hover:text-red-200 disabled:opacity-50">
                    Take back
                  </button>
                </div>
              ))}
            </div>
          )}
        </NeonCard>
      )}

      {tab === "controls" && (
        <>
          {saved && <p className="text-sm text-emerald-400">Saved: {saved}. Apps pick it up within 10 minutes.</p>}
          <NeonCard>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="font-medium">Pause the app for everyone</p>
                <p className="text-xs text-slate-500">Stops ROB RUN Tool for everyone but you, e.g. while a game update breaks it. People keep their access and it starts again by itself when you turn this off.</p>
              </div>
              <ToggleSwitch
                enabled={hub.settings.paused}
                onChange={async (v) => {
                  if (v && !(await confirm("Pause ROB RUN Tool for everyone (except you)?"))) return;
                  saveSettings({ paused: v }, v ? "paused for everyone" : "running again");
                }}
                label="Pause for everyone"
              />
            </div>
            <label className="block mt-3 text-xs text-slate-400">
              What people see while it's paused
              <input
                value={form.pauseText}
                maxLength={300}
                onChange={(e) => setForm({ ...form, pauseText: e.target.value })}
                placeholder="ROB RUN Tool is paused for everyone right now. It starts again by itself when it's back on."
                className="mt-1 w-full bg-white/5 border border-white/10 rounded-md px-3 py-2 text-sm text-slate-200"
              />
            </label>
            <button className="mt-2 text-xs px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15" onClick={() => saveSettings({ pauseText: form.pauseText }, "pause message")}>
              Save pause message
            </button>
          </NeonCard>
          <UpdatePostCard guildId={guildId} settings={hub.settings} latest={latest} save={saveSettings} reload={load} />
          <NeonCard>
            <p className="font-medium">Message to everyone</p>
            <p className="text-xs text-slate-500 mb-2">Shows at the top of everyone's ROB RUN Tool dashboard (Home page). Leave empty to show nothing.</p>
            <textarea
              value={form.message}
              maxLength={500}
              rows={3}
              onChange={(e) => setForm({ ...form, message: e.target.value })}
              placeholder="e.g. New version out: open App & updates and click Update now."
              className="w-full bg-white/5 border border-white/10 rounded-md px-3 py-2 text-sm text-slate-200"
            />
            <div className="flex gap-2 mt-2">
              <button className="text-xs px-3 py-1.5 rounded-md bg-neon-blue text-slate-950 font-semibold" onClick={() => saveSettings({ message: form.message }, "message")}>
                Save message
              </button>
              {hub.settings.message && (
                <button className="text-xs px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15" onClick={() => saveSettings({ message: "" }, "message removed")}>
                  Remove message
                </button>
              )}
            </div>
          </NeonCard>
          <NeonCard>
            <p className="font-medium">Oldest version allowed</p>
            <p className="text-xs text-slate-500 mb-2">
              Anyone on an older version can't load the item lists until they update; their app is told to update and shows how. Older apps (before 1.1.4) just stop loading lists. Leave empty to allow every version. Newest now: {latest ? `v${latest}` : "unknown"}.
            </p>
            <div className="flex gap-2 items-center">
              <input
                value={form.minVersion}
                maxLength={20}
                onChange={(e) => setForm({ ...form, minVersion: e.target.value })}
                placeholder="e.g. 1.1.4"
                className="w-40 bg-white/5 border border-white/10 rounded-md px-3 py-2 text-sm text-slate-200"
              />
              <button className="text-xs px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15" onClick={() => saveSettings({ minVersion: form.minVersion }, `oldest version ${form.minVersion || "cleared"}`)}>
                Save
              </button>
              {latest && (
                <button className="text-xs text-neon-blue hover:underline" onClick={() => setForm({ ...form, minVersion: latest })}>
                  Use newest (v{latest})
                </button>
              )}
            </div>
          </NeonCard>
          <NeonCard>
            <p className="font-medium mb-1">Links</p>
            <p className="text-xs text-slate-400">
              Download page to send people:{" "}
              <a className="text-neon-blue hover:underline" href="/rob-run-tool" target="_blank">
                spartc.us/rob-run-tool
              </a>{" "}
              (downloads from it are counted here).
            </p>
          </NeonCard>
        </>
      )}
    </div>
  );
}


// Discord update post: Spartacus posts each new version with Download + "Suggest an idea".
function UpdatePostCard({
  guildId,
  settings: s,
  latest,
  save,
  reload,
}: {
  guildId: string;
  settings: CcHubSettings;
  latest: string | null;
  save: (body: Partial<CcHubSettings>, what: string) => Promise<void>;
  reload: () => unknown;
}) {
  const confirm = useConfirm();
  // While a post is waiting, check every 10 s so it flips to "Last posted" quickly.
  useEffect(() => {
    if (!s.announceNow) return;
    const t = setInterval(reload, 10e3);
    return () => clearInterval(t);
  }, [s.announceNow]);
  const [notes, setNotes] = useState(s.whatsNew ?? "");
  const [postLink, setPostLink] = useState("");
  useEffect(() => setNotes(s.whatsNew ?? ""), [s.whatsNew]);
  const otherServer = !!s.announceGuildId && s.announceGuildId !== guildId;
  const here = otherServer ? null : s.announceChannelId;
  return (
    <NeonCard>
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="font-medium">Discord update post</p>
          <p className="text-xs text-slate-500">
            When a new version is uploaded, Spartacus posts it in your channel within a few minutes, with a <b>Download</b> button and a <b>💡 Suggest an idea</b> button that opens a form.
          </p>
        </div>
        <ToggleSwitch
          enabled={s.announceOn}
          disabled={!s.announceChannelId}
          onChange={(v) => save({ announceOn: v }, v ? "update posts on" : "update posts off")}
          label="Post new versions in Discord"
        />
      </div>
      {otherServer && <p className="mt-2 text-xs text-amber-400">Posts currently go to a channel in another server. Pick a channel here to move them to this server.</p>}
      <div className="grid sm:grid-cols-2 gap-3 mt-3">
        <label className="block text-xs text-slate-400">
          Post updates in
          {s.announcePostLink ? (
            <div className="mt-1 mb-4 rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm text-slate-200">
              📌 Inside your forum post{" "}
              <a className="text-neon-blue hover:underline" href={s.announcePostLink} target="_blank" rel="noreferrer">
                open it
              </a>
              <p className="text-xs text-slate-500 mt-1">Each update is added as a new message in that post. Pin the newest update pins it inside the post.</p>
              <button type="button" className="mt-1 text-xs text-neon-blue hover:underline" onClick={() => save({ announcePostLink: null, announceChannelId: null, announceOn: false }, "back to picking a channel")}>
                Use a channel instead
              </button>
            </div>
          ) : (
            <ChannelSelect guildId={guildId} value={here} onChange={(id) => save({ announceChannelId: id || null, announceGuildId: id ? guildId : null }, "update channel")} placeholder="Pick a channel" />
          )}
        </label>
        <label className="block text-xs text-slate-400">
          Ideas from the form go to
          <ChannelSelect guildId={guildId} value={otherServer ? null : s.suggestChannelId} onChange={(id) => save({ suggestChannelId: id || null }, "suggestions channel")} placeholder="Same as the update channel" />
        </label>
        <label className="block text-xs text-slate-400">
          Ping a role (optional)
          <RoleSelect guildId={guildId} value={otherServer ? null : s.announcePingRoleId} onChange={(id) => save({ announcePingRoleId: id || null }, "ping role")} placeholder="No ping" />
          {s.announcePingRoleId && !otherServer && (
            <button className="mt-1 text-xs text-neon-blue hover:underline" onClick={() => save({ announcePingRoleId: null }, "ping removed")}>
              Don't ping anyone
            </button>
          )}
        </label>
      </div>
      {!s.announcePostLink && (
        <div className="text-xs text-slate-400">
          Or put updates inside a forum post you already have (like your pinned suggestions post):
          <div className="flex gap-2 mt-1">
            <input
              value={postLink}
              onChange={(e) => setPostLink(e.target.value)}
              placeholder="Paste the post link (in Discord: ⋯ on the post › Copy Link)"
              className="flex-1 min-w-0 bg-white/5 border border-white/10 rounded-md px-3 py-2 text-sm text-slate-200"
            />
            <button
              className="text-xs px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15 disabled:opacity-40"
              disabled={!postLink.trim()}
              onClick={async () => {
                await save({ announcePostLink: postLink.trim() }, "updates go inside that post");
                setPostLink("");
              }}
            >
              Use this post
            </button>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between gap-4 mt-3">
        <div>
          <p className="text-sm text-slate-200">Pin the newest update</p>
          <p className="text-xs text-slate-500">
            Unpins the last update when a new one goes up. A forum can only have one pinned post, so if something else is pinned there (like a how-to post), the update isn't pinned. In a forum, Spartacus keeps one ROB RUN Tool post: each new version just updates it (no reply is sent). It's left unlocked, because Discord turns off buttons in locked posts for everyone but staff.
          </p>
        </div>
        <ToggleSwitch enabled={s.announcePin} onChange={(v) => save({ announcePin: v }, v ? "pin newest update on" : "pin off")} label="Pin the newest update" />
      </div>
      <div className="flex items-center justify-between gap-4 mt-3">
        <div>
          <p className="text-sm text-slate-200">Delete member replies in the update post</p>
          <p className="text-xs text-slate-500">
            Keeps the post clean while the buttons still work. Staff (anyone with Manage Messages) and bots can still reply. Spartacus needs Manage Messages there. Takes up to a minute to start.
          </p>
        </div>
        <ToggleSwitch enabled={s.announceNoReplies} onChange={(v) => save({ announceNoReplies: v }, v ? "member replies deleted" : "member replies allowed")} label="Delete member replies in the update post" />
      </div>
      {s.announceNoReplies && (
        <div className="flex items-center justify-between gap-4 mt-3 pl-4 border-l border-white/10">
          <div>
            <p className="text-sm text-slate-200">Tell them why in a DM</p>
            <p className="text-xs text-slate-500">Sends a short DM pointing them to Suggest an idea. At most once a day per person.</p>
          </div>
          <ToggleSwitch enabled={s.announceReplyDm} onChange={(v) => save({ announceReplyDm: v }, v ? "DM on" : "DM off")} label="Tell them why in a DM" />
        </div>
      )}
      <label className="block mt-3 text-xs text-slate-400">
        What's new in the next version (optional)
        <textarea
          value={notes}
          maxLength={1500}
          rows={4}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={"• Court Ruling page\n• Unlock names fixed\nLeave empty to use the GitHub release notes."}
          className="mt-1 w-full bg-white/5 border border-white/10 rounded-md px-3 py-2 text-sm text-slate-200"
        />
      </label>
      <div className="flex flex-wrap gap-2 mt-2 items-center">
        <button className="text-xs px-3 py-1.5 rounded-md bg-neon-blue text-slate-950 font-semibold" onClick={() => save({ whatsNew: notes }, "what's new")}>
          Save what's new
        </button>
        <button
          className="text-xs px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15 disabled:opacity-40"
          disabled={!s.announceChannelId || s.announceNow}
          onClick={async () => {
            if (!(await confirm(`Post v${latest ?? "latest"} in Discord now?`))) return;
            if (notes !== (s.whatsNew ?? "")) await save({ whatsNew: notes }, "what's new");
            save({ announceNow: true }, "posting within 2 minutes");
          }}
        >
          {s.announceNow ? "Posting…" : `Post v${latest ?? "latest"} now`}
        </button>
        {s.announceNow && (
          <button className="text-xs px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/15" onClick={() => save({ announceNow: false }, "post cancelled")}>
            Cancel
          </button>
        )}
        <span className="text-xs text-slate-500">
          {s.announceNow ? "Spartacus checks every 2 minutes. If this sits here longer than 5 minutes, the bot may be restarting: press Cancel and try again." : s.lastAnnounced ? `Last posted: v${s.lastAnnounced}${s.lastAnnouncedAt ? ` · ${ago(s.lastAnnouncedAt)}` : ""}` : "Nothing posted yet."}
        </span>
      </div>
      {s.announceError && !s.announceNow &&
        (s.announceError.startsWith("Posted") ? (
          <p className="mt-2 text-xs text-amber-400">⚠️ {s.announceError}</p>
        ) : (
          <p className="mt-2 text-xs text-red-400">⚠️ Last try didn't post: {s.announceError}</p>
        ))}
    </NeonCard>
  );
}
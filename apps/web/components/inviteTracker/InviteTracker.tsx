"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { INVITE_REPLY_DEFAULT, INVITE_REPLY_TOKENS, INVITE_SUBS, INVITE_SUB_INFO, daysText, fillInviteReply } from "@spartacus/shared";
import { api, type DiscordRoleOption, type InviteGoalRow, type InviteJoinsPage, type InviteTrackerData, type InviteTrackerSettings } from "../../lib/api";
import { ChannelSelect } from "../ui/ChannelSelect";
import { RoleSelect } from "../ui/RoleSelect";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { DiscordAvatar, DiscordUser } from "../ui/DiscordUser";
import { DiscordMarkdown } from "../ui/DiscordMarkdown";
import { DiscordTextarea } from "../ui/DiscordTextBox";

// Invite Tracker: leaderboard, goals and rewards, the /invites command,
// activity, and the rules for what counts. Settings save with the bar at the
// bottom; goals save on their own.

type Tab = "board" | "goals" | "cmd" | "log" | "rules";
const TABS: Array<[Tab, string]> = [
  ["board", "🏆 Leaderboard"],
  ["goals", "🎯 Goals & rewards"],
  ["cmd", "⌨️ Command"],
  ["log", "📜 Activity"],
  ["rules", "⚙️ Rules"],
];
const card = "rounded-xl border border-white/10 bg-base-900/60 p-4 grid gap-3 min-w-0";
const label = "text-[11px] uppercase tracking-wider text-slate-500 font-semibold block mb-1.5";
const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const hint = "text-xs text-slate-500";
const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm font-medium ${on ? "border-neon-blue bg-neon-blue/15 text-white" : "border-white/10 text-slate-300 hover:border-white/30"}`;
const what = "rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2.5 text-[13px] leading-relaxed text-sky-100";
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function Switch({ on, onChange, children, sub }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode; sub?: string }) {
  return (
    <label className="flex items-start gap-3 text-sm text-slate-300">
      <ToggleSwitch size="sm" enabled={on} onChange={onChange} />
      <span>
        {children}
        {sub && <span className="block text-xs text-slate-500">{sub}</span>}
      </span>
    </label>
  );
}

function RoleChips({ guildId, value, onChange, roles }: { guildId: string; value: string[]; onChange: (v: string[]) => void; roles: DiscordRoleOption[] }) {
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5">
        {value.map((id) => (
          <span key={id} className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-base-950 pl-3 pr-1 py-1 text-sm">
            @{roles.find((r) => r.id === id)?.name ?? "role"}
            <button type="button" aria-label="Remove role" onClick={() => onChange(value.filter((x) => x !== id))} className="w-5 h-5 rounded-full text-slate-500 hover:text-rose-300">
              ×
            </button>
          </span>
        ))}
        {!value.length && <span className={hint}>No roles picked.</span>}
      </div>
      <RoleSelect guildId={guildId} value={null} placeholder="＋ Add a role…" onChange={(id) => id && !value.includes(id) && onChange([...value, id])} />
    </div>
  );
}

const rewardList = (g: InviteGoalRow, roles: DiscordRoleOption[], giveaways: InviteTrackerData["giveaways"]) =>
  [
    g.roleId && `@${roles.find((r) => r.id === g.roleId)?.name ?? "role"} role`,
    g.coins > 0 && `🪙 ${g.coins.toLocaleString()} coins`,
    g.entries > 0 && `🎟️ ${g.entries} ${g.entries === 1 ? "entry" : "entries"}${g.giveawayId ? ` in ${giveaways.find((x) => x.id === g.giveawayId)?.prize ?? "a giveaway"}` : ""}`,
    g.dm && "DM",
  ].filter((x): x is string => !!x);

export function InviteTracker({ guildId }: { guildId: string }) {
  const [data, setData] = useState<InviteTrackerData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("board");
  const [d, setD] = useState<InviteTrackerSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [roles, setRoles] = useState<DiscordRoleOption[]>([]);
  const [editing, setEditing] = useState<(Omit<InviteGoalRow, "id"> & { id?: string }) | null>(null);

  const load = useCallback(
    () =>
      api
        .getInviteTracker(guildId)
        .then((r) => {
          setData(r);
          setD(r.config);
          if (r.commandNote) setMsg(r.commandNote);
        })
        .catch((e: Error) => setError(e.message)),
    [guildId]
  );
  useEffect(() => {
    load();
    api.getDiscordRoles(guildId).then(setRoles).catch(() => null);
  }, [guildId, load]);

  if (error) return <p className="text-sm text-rose-300">{error}</p>;
  if (!data || !d) return <p className={hint}>Loading…</p>;
  const dirty = !same(d, data.config);
  const set = (p: Partial<InviteTrackerSettings>) => setD({ ...d, ...p });

  async function save() {
    if (!d || !data) return;
    setBusy(true);
    setMsg(null);
    try {
      const changed = Object.fromEntries(Object.entries(d).filter(([k, v]) => !same(v, data.config[k as keyof InviteTrackerSettings])));
      const r = await api.saveInviteTracker(guildId, changed);
      await load();
      setMsg(r.commandNote ?? "Saved. Discord updates the command in a few seconds.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function saveGoal() {
    if (!editing) return;
    const { id, ...goal } = editing;
    if (!goal.name.trim()) return setMsg("Give the goal a name.");
    try {
      if (id) await api.updateInviteGoal(guildId, id, goal);
      else await api.addInviteGoal(guildId, goal);
      setEditing(null);
      await load();
      setMsg("Goal saved. Rewards are checked every 10 minutes.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Couldn't save the goal.");
    }
  }

  return (
    <div className="grid gap-4 pb-6">
      {!data.on && <p className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-200">Turn the module on at the top so Spartacus starts tracking joins and adds the /{d.commandName} command.</p>}
      <div className="flex gap-1 overflow-x-auto rounded-xl bg-base-950 p-1" role="group" aria-label="Sections">
        {TABS.map(([k, n]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold ${tab === k ? "bg-base-800 text-white" : "text-slate-500 hover:text-slate-300"}`}>
            {n}
          </button>
        ))}
      </div>

      {tab === "board" && <Board data={data} roles={roles} onGoals={() => setTab("goals")} />}
      {tab === "goals" && (
        <Goals
          guildId={guildId}
          data={data}
          roles={roles}
          onEdit={(g) => setEditing(g ? { ...g } : { name: "🎯 New goal", count: 5, stayDays: 7, repeat: false, roleId: null, coins: 0, entries: 1, giveawayId: null, dm: true, enabled: true })}
          reload={load}
          setMsg={setMsg}
        />
      )}
      {tab === "cmd" && <Command guildId={guildId} d={d} set={set} data={data} roles={roles} />}
      {tab === "log" && <Activity guildId={guildId} data={data} reload={load} />}
      {tab === "rules" && <Rules guildId={guildId} d={d} set={set} roles={roles} />}

      <div className="sticky z-20 flex items-center gap-2 rounded-xl border border-white/10 bg-base-950/95 backdrop-blur px-3 py-2.5 shadow-xl" style={{ bottom: "calc(var(--tabbar-h, 0px) + 8px)" }}>
        <span className={`flex-1 min-w-0 truncate text-sm ${dirty ? "text-amber-300" : "text-slate-500"}`}>{dirty ? "● Not saved yet" : msg || "✓ Everything is saved"}</span>
        <button type="button" disabled={!dirty || busy} onClick={() => setD(data.config)} className="rounded-lg border border-white/10 px-3 py-1.5 text-sm font-semibold disabled:opacity-40">
          Discard
        </button>
        <button type="button" disabled={!dirty || busy} onClick={save} className="rounded-lg bg-emerald-400 px-3.5 py-1.5 text-sm font-bold text-emerald-950 disabled:opacity-40">
          {busy ? "Saving…" : "Save"}
        </button>
      </div>

      {editing && <GoalEditor guildId={guildId} goal={editing} setGoal={setEditing} giveaways={data.giveaways} onSave={saveGoal} onClose={() => setEditing(null)} />}
    </div>
  );
}

function Board({ data, roles, onGoals }: { data: InviteTrackerData; roles: DiscordRoleOption[]; onGoals: () => void }) {
  const t = data.totals;
  const max = Math.max(1, ...data.leaderboard.map((r) => r.joins));
  const stats: Array<[number, string, string]> = [
    [t.joins, "joined from invites", ""],
    [t.counts, `stayed ${daysText(data.stayDays)}`, "text-emerald-300"],
    [t.waiting, "still waiting", "text-amber-300"],
    [t.left, "left", "text-rose-300"],
    [t.fake + t.rejoins, "too new or rejoined", ""],
  ];
  return (
    <>
      <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fit,minmax(8.5em,1fr))]">
        {stats.map(([n, l, c]) => (
          <div key={l} className="rounded-xl border border-white/10 bg-base-900/60 px-3 py-2.5">
            <b className={`block text-2xl leading-tight tabular-nums ${c}`}>{n}</b>
            <span className={hint}>{l}</span>
          </div>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] items-start">
        <section className={card}>
          <h2 className="font-bold">Top inviters</h2>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            <span><i className="inline-block w-2.5 h-2.5 rounded-sm bg-emerald-400 mr-1.5" />Stayed</span>
            <span><i className="inline-block w-2.5 h-2.5 rounded-sm bg-amber-300 mr-1.5" />Waiting to count</span>
            <span><i className="inline-block w-2.5 h-2.5 rounded-sm bg-rose-400 mr-1.5" />Left</span>
            <span><i className="inline-block w-2.5 h-2.5 rounded-sm bg-slate-500 mr-1.5" />Too new or rejoined</span>
          </div>
          {!data.leaderboard.length && <p className={hint}>No one has invited anyone yet. Joins show up here as soon as the module is on.</p>}
          <div className="grid gap-1">
            {data.leaderboard.map((r, i) => {
              const w = (v: number) => `${(v / max) * 100}%`;
              return (
                <div key={r.userId} className="grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-3 rounded-lg px-1.5 py-2 hover:bg-white/5">
                  <span className="text-right text-xs font-bold text-slate-500">{i + 1}</span>
                  <div className="min-w-0">
                    <DiscordUser userId={r.userId} size="md" nameClassName="font-semibold" />
                    <div className="mt-1.5 flex h-2 overflow-hidden rounded-full bg-base-950" aria-label={`${r.counts} stayed, ${r.waiting} waiting, ${r.left} left`}>
                      <i className="bg-emerald-400" style={{ width: w(r.counts) }} />
                      <i className="bg-amber-300" style={{ width: w(r.waiting) }} />
                      <i className="bg-rose-400" style={{ width: w(r.left) }} />
                      <i className="bg-slate-500" style={{ width: w(r.fake + r.rejoins) }} />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">{r.next ? <>{r.next.need - r.next.have} more to <b className="text-slate-300">{r.next.name}</b></> : data.goals.length ? "🏁 Every goal reached" : "No goals yet"}</p>
                  </div>
                  <span className="text-right tabular-nums">
                    <b className="text-lg text-emerald-300">{r.counts}</b>
                    <span className="block text-xs text-slate-500">of {r.joins}</span>
                  </span>
                </div>
              );
            })}
          </div>
          {data.unknownJoins > 0 && <p className={hint}>{data.unknownJoins} joined without a trackable invite (vanity link, bots, or before tracking was on).</p>}
        </section>
        <section className={card}>
          <h2 className="font-bold">🎯 Goal ladder</h2>
          {!data.goals.length && <p className={hint}>No goals yet.</p>}
          {data.goals
            .filter((g) => g.enabled)
            .sort((a, b) => a.count - b.count)
            .map((g) => (
              <div key={g.id} className="rounded-xl border border-white/10 bg-base-950/60 p-3 grid gap-1.5">
                <div className="flex items-center gap-2">
                  <b className="flex-1">{g.name}</b>
                  <span className="rounded-full border border-white/10 px-2 py-0.5 text-xs font-bold">{g.repeat ? "every " : ""}{g.count} stay {daysText(g.stayDays)}</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {rewardList(g, roles, data.giveaways).map((x) => (
                    <span key={x} className="rounded-full border border-white/10 bg-base-950 px-2 py-0.5 text-xs font-semibold">{x}</span>
                  ))}
                </div>
                <span className={hint}>{data.reached[g.id] ? `${data.reached[g.id]} member${data.reached[g.id] === 1 ? "" : "s"} reached it` : "No one yet"}</span>
              </div>
            ))}
          <button type="button" onClick={onGoals} className="justify-self-start text-sm font-bold text-neon-blue">
            Edit goals ›
          </button>
        </section>
      </div>
    </>
  );
}

function Goals({ guildId, data, roles, onEdit, reload, setMsg }: { guildId: string; data: InviteTrackerData; roles: DiscordRoleOption[]; onEdit: (g: InviteGoalRow | null) => void; reload: () => Promise<unknown>; setMsg: (m: string) => void }) {
  return (
    <div className="grid gap-3">
      <p className={what}>
        <b className="text-white">How goals work:</b> pick how many invited people must <b className="text-white">stay</b>, and for how long. When a member gets there, Spartacus gives the rewards by itself (checked every 10 minutes). A <b className="text-white">repeating</b> goal pays out again each time, which is great for giveaway entries.
      </p>
      {data.goals.map((g) => (
        <section key={g.id} className={card}>
          <div className="flex items-center gap-3">
            <b className="flex-1 text-base">{g.name}</b>
            <ToggleSwitch
              size="sm"
              enabled={g.enabled}
              onChange={async (enabled) => {
                const { id, ...rest } = g;
                await api.updateInviteGoal(guildId, id, { ...rest, enabled }).catch(() => null);
                await reload();
              }}
            />
          </div>
          <p className="text-sm">
            {g.repeat ? "Every" : "When"} <b>{g.count} {g.count === 1 ? "person" : "people"}</b> they invite stay <b>{daysText(g.stayDays)}</b>
          </p>
          <div className="flex flex-wrap gap-1">
            {rewardList(g, roles, data.giveaways).map((x) => (
              <span key={x} className="rounded-full border border-white/10 bg-base-950 px-2 py-0.5 text-xs font-semibold">{x}</span>
            ))}
            {!rewardList(g, roles, data.giveaways).length && <span className="text-xs text-amber-300">No reward picked yet.</span>}
          </div>
          <div className="flex gap-4">
            <button type="button" onClick={() => onEdit(g)} className="text-sm font-bold text-neon-blue">
              Edit
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!confirm(`Delete "${g.name}"? Rewards already given stay given.`)) return;
                await api.deleteInviteGoal(guildId, g.id).catch(() => null);
                await reload();
                setMsg("Goal deleted.");
              }}
              className="text-sm font-bold text-rose-300"
            >
              Delete
            </button>
          </div>
        </section>
      ))}
      <button type="button" onClick={() => onEdit(null)} className="justify-self-start rounded-lg bg-neon-blue px-3.5 py-2 text-sm font-bold text-slate-950">
        ＋ Add a goal
      </button>
    </div>
  );
}

function GoalEditor({
  guildId,
  goal,
  setGoal,
  giveaways,
  onSave,
  onClose,
}: {
  guildId: string;
  goal: Omit<InviteGoalRow, "id"> & { id?: string };
  setGoal: (g: Omit<InviteGoalRow, "id"> & { id?: string }) => void;
  giveaways: InviteTrackerData["giveaways"];
  onSave: () => void;
  onClose: () => void;
}) {
  const set = (p: Partial<InviteGoalRow>) => setGoal({ ...goal, ...p });
  const num = (v: string, max: number) => Math.max(0, Math.min(max, Math.round(Number(v) || 0)));
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-label={goal.id ? "Edit goal" : "New goal"}>
      <div className="w-full max-w-lg max-h-[90vh] overflow-auto rounded-xl border border-white/10 bg-base-900 p-4 grid gap-3">
        <h2 className="text-lg font-bold">{goal.id ? "Edit goal" : "New goal"}</h2>
        <div>
          <label className={label} htmlFor="ig-name">Name</label>
          <input id="ig-name" className={field} value={goal.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="ig-count">People who must stay</label>
            <input id="ig-count" type="number" min={1} max={1000} className={field} value={goal.count} onChange={(e) => set({ count: Math.max(1, num(e.target.value, 1000)) })} />
          </div>
          <div>
            <label className={label} htmlFor="ig-stay">For at least (days)</label>
            <input id="ig-stay" type="number" min={0} max={365} className={field} value={goal.stayDays} onChange={(e) => set({ stayDays: num(e.target.value, 365) })} />
          </div>
        </div>
        <Switch on={goal.repeat} onChange={(repeat) => set({ repeat })} sub="Pays out again every time they reach the number.">
          Repeat it
        </Switch>
        <h3 className="font-semibold">Rewards</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <span className={label}>Give a role</span>
            <RoleSelect guildId={guildId} value={goal.roleId} placeholder="No role" onChange={(id) => set({ roleId: id || null })} />
          </div>
          <div>
            <label className={label} htmlFor="ig-coins">Economy coins</label>
            <input id="ig-coins" type="number" min={0} className={field} value={goal.coins} onChange={(e) => set({ coins: num(e.target.value, 10_000_000) })} />
          </div>
          <div>
            <label className={label} htmlFor="ig-ent">Giveaway entries</label>
            <input id="ig-ent" type="number" min={0} max={100} className={field} value={goal.entries} onChange={(e) => set({ entries: num(e.target.value, 100) })} />
          </div>
          <div>
            <label className={label} htmlFor="ig-gw">Into giveaway</label>
            <select id="ig-gw" className={field} value={goal.giveawayId ?? ""} onChange={(e) => set({ giveawayId: e.target.value || null })}>
              <option value="">The running one that ends first</option>
              {giveaways
                .filter((g) => !g.ended)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.prize}
                  </option>
                ))}
            </select>
          </div>
        </div>
        {goal.entries > 0 && <p className={hint}>Entries go into your Giveaways module. Each entry is one more ticket in the draw. If no giveaway is running, they wait for the next one.</p>}
        <Switch on={goal.dm} onChange={(dm) => set({ dm })}>DM them when they reach it</Switch>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-white/10 px-3 py-1.5 text-sm font-semibold">
            Cancel
          </button>
          <button type="button" onClick={onSave} className="rounded-lg bg-neon-blue px-3.5 py-1.5 text-sm font-bold text-slate-950">
            Save goal
          </button>
        </div>
      </div>
    </div>
  );
}

function Command({ guildId, d, set, data, roles }: { guildId: string; d: InviteTrackerSettings; set: (p: Partial<InviteTrackerSettings>) => void; data: InviteTrackerData; roles: DiscordRoleOption[] }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [where, setWhere] = useState<"ok" | "wrong">("ok");
  const sample = data.leaderboard[0];
  const preview = useMemo(
    () =>
      fillInviteReply(d.replyText || INVITE_REPLY_DEFAULT, {
        "{user}": "You",
        "{stayed}": sample?.counts ?? 3,
        "{waiting}": sample?.waiting ?? 1,
        "{left}": sample?.left ?? 0,
        "{joins}": sample?.joins ?? 4,
        "{goal}": sample?.next?.name ?? data.goals[0]?.name ?? "🥉 Recruiter",
        "{progress}": sample?.next ? `${sample.next.have}/${sample.next.need}` : "2/3",
        "{staydays}": daysText(data.stayDays),
        "{rank}": "#1",
      }),
    [d.replyText, sample, data.goals, data.stayDays]
  );
  function insert(tok: string) {
    const el = ref.current;
    const v = d.replyText;
    const at = el?.selectionStart ?? v.length;
    set({ replyText: v.slice(0, at) + tok + v.slice(el?.selectionEnd ?? at) });
  }
  return (
    <div className="grid gap-3">
      <p className={what}>
        <b className="text-white">What this does:</b> members type <b className="text-white">/{d.commandName}</b> to see their invites. Every use is saved in Activity: who, what and where. Staff can use it anywhere and skip the cooldown.
      </p>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)] items-start">
        <section className={card}>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className={label} htmlFor="it-name">Command name</label>
              <input id="it-name" className={field} value={d.commandName} maxLength={32} onChange={(e) => set({ commandName: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "") })} />
              <p className={`${hint} mt-1`}>Lowercase, no spaces. Changing it updates Discord when you save.</p>
            </div>
            <div>
              <label className={label} htmlFor="it-desc">Description in Discord</label>
              <input id="it-desc" className={field} value={d.commandDesc} maxLength={100} onChange={(e) => set({ commandDesc: e.target.value })} />
            </div>
          </div>
          <div>
            <span className={label}>Parts of the command</span>
            {INVITE_SUBS.map((s) => (
              <div key={s} className="flex items-center gap-3 border-t border-white/5 py-2">
                <ToggleSwitch size="sm" enabled={d.subs[s]} onChange={(v) => set({ subs: { ...d.subs, [s]: v } })} />
                <span className="min-w-0 text-sm">
                  <code className="rounded bg-base-950 px-1.5 py-0.5 text-[13px] text-sky-200">/{d.commandName} {s}</code> <span className="text-slate-500">{INVITE_SUB_INFO[s].help}</span>
                </span>
              </div>
            ))}
          </div>
          <Switch on={!!d.lockChannelId} onChange={(v) => set({ lockChannelId: v ? d.lockChannelId ?? "" : null })} sub="Used anywhere else, it privately says where to go.">
            Only works in one channel
          </Switch>
          {d.lockChannelId !== null && (
            <div>
              <span className={label}>Channel</span>
              <ChannelSelect guildId={guildId} value={d.lockChannelId || null} onChange={(id) => set({ lockChannelId: id || "" })} kind="text" />
            </div>
          )}
          {d.subs.link && (
            <div>
              <span className={label}>Invite links from /{d.commandName} link go to</span>
              <ChannelSelect guildId={guildId} value={d.linkChannelId} onChange={(id) => set({ linkChannelId: id || null })} kind="text" placeholder="The locked channel (or where it's used)" />
              <p className={`${hint} mt-1`}>Spartacus makes each member their own link, so every join is counted for them. It needs the Create Invite permission there.</p>
            </div>
          )}
          <div>
            <span className={label}>Who can use it</span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["everyone", "Everyone"],
                  ["roles", "Certain roles"],
                  ["staff", "Staff only"],
                ] as const
              ).map(([v, n]) => (
                <button key={v} type="button" aria-pressed={d.whoCanUse === v} onClick={() => set({ whoCanUse: v })} className={chip(d.whoCanUse === v)}>
                  {n}
                </button>
              ))}
            </div>
          </div>
          {d.whoCanUse === "roles" && <RoleChips guildId={guildId} value={d.useRoleIds} onChange={(useRoleIds) => set({ useRoleIds })} roles={roles} />}
          <div>
            <span className={label}>Who sees the leaderboard</span>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["everyone", "Everyone"],
                  ["staff", "Staff only"],
                ] as const
              ).map(([v, n]) => (
                <button key={v} type="button" aria-pressed={d.leaderboardAccess === v} onClick={() => set({ leaderboardAccess: v })} className={chip(d.leaderboardAccess === v)}>
                  {n}
                </button>
              ))}
            </div>
            <p className={`${hint} mt-1`}>For /{d.commandName} leaderboard. Members can always see their own invites.</p>
          </div>
          <div>
            <span className={label}>Reply</span>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={d.replyPrivate} onClick={() => set({ replyPrivate: true })} className={chip(d.replyPrivate)}>
                Only they see it
              </button>
              <button type="button" aria-pressed={!d.replyPrivate} onClick={() => set({ replyPrivate: false })} className={chip(!d.replyPrivate)}>
                Everyone sees it
              </button>
            </div>
          </div>
          <div>
            <label className={label} htmlFor="it-cd">Cooldown per member (seconds)</label>
            <input id="it-cd" type="number" min={0} max={3600} className={`${field} max-w-[9em]`} value={d.cooldownSec} onChange={(e) => set({ cooldownSec: Math.max(0, Math.min(3600, Math.round(Number(e.target.value) || 0))) })} />
          </div>
          <div>
            <label className={label} htmlFor="it-text">Reply words</label>
            <DiscordTextarea
              guildId={guildId}
              kind="description"
              id="it-text"
              textareaRef={ref}
              className={`${field} min-h-32`}
              value={d.replyText}
              maxLength={2000}
              placeholders
              onChange={(replyText) => set({ replyText })}
              below={
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {INVITE_REPLY_TOKENS.map((t) => (
                    <button key={t.token} type="button" title={t.description} onClick={() => insert(t.token)} className="rounded-md border border-white/10 bg-base-950 px-2 py-0.5 font-mono text-xs text-slate-300 hover:border-white/30">
                      {t.token}
                    </button>
                  ))}
                </div>
              }
            />
          </div>
        </section>
        <section className={`${card} xl:sticky xl:top-4`}>
          <h2 className="font-bold">👁 Preview</h2>
          {d.lockChannelId && (
            <div className="flex flex-wrap gap-1.5">
              <button type="button" aria-pressed={where === "ok"} onClick={() => setWhere("ok")} className={chip(where === "ok")}>
                In the right channel
              </button>
              <button type="button" aria-pressed={where === "wrong"} onClick={() => setWhere("wrong")} className={chip(where === "wrong")}>
                Somewhere else
              </button>
            </div>
          )}
          <div className="rounded-xl bg-[#313338] p-3 text-[#dbdee1] text-sm">
            <p className="mb-1.5 text-xs text-[#949ba4]">
              Someone used <span className="rounded bg-[#5865f23d] px-1 text-[#c9cdfb]">/{d.commandName} me</span>
            </p>
            {d.lockChannelId && where === "wrong" ? (
              <div className="rounded border-l-4 border-[#ed4245] bg-[#2b2d31] p-3">Use this in the invites channel 👉</div>
            ) : (
              <div className="rounded border-l-4 border-[#4da3ff] bg-[#2b2d31] p-3 grid gap-1">
                <b className="text-white">📨 Your invites</b>
                <DiscordMarkdown text={preview} guildId={guildId} className="text-[14px] leading-snug" />
              </div>
            )}
            {(d.replyPrivate || (d.lockChannelId && where === "wrong")) && <p className="mt-1.5 text-xs text-[#949ba4]">👁 Only you can see this</p>}
          </div>
        </section>
      </div>
    </div>
  );
}

// Exact date and time, plus how long ago, e.g. "Dec 21, 8:14 PM (1 day ago)".
const when = (iso: string) => `${new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : "numeric", hour: "numeric", minute: "2-digit" })} (${ago(iso)})`;
const daysUntil = (iso: string) => {
  const d = Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
  return d <= 1 ? "within a day" : `in ${d} days`;
};

function Person({ id, who, size = "sm", bold }: { id: string; who: { name: string; avatar: string | null; inServer: boolean }; size?: "xs" | "sm"; bold?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 min-w-0 align-middle">
      <DiscordAvatar userId={who.avatar ? id : null} avatar={who.avatar} name={who.name} size={size} />
      <span className={`truncate ${bold ? "font-semibold text-white" : "text-slate-300"}`}>{who.name}</span>
      {!who.inServer && <span className="shrink-0 rounded bg-white/5 px-1.5 text-[10px] font-semibold text-slate-400">left server</span>}
    </span>
  );
}

function JoinsList({ guildId }: { guildId: string }) {
  const [q, setQ] = useState("");
  const [data, setData] = useState<InviteJoinsPage | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ask = useRef(0);
  const load = useCallback(
    async (search: string, offset: number) => {
      const n = ++ask.current;
      setBusy(true);
      setErr(null);
      try {
        const r = await api.getInviteJoins(guildId, search, offset);
        if (n !== ask.current) return;
        setData((old) => (offset && old ? { ...r, rows: [...old.rows, ...r.rows] } : r));
      } catch (e) {
        if (n === ask.current) setErr(e instanceof Error ? e.message : "Couldn't load the joins.");
      } finally {
        if (n === ask.current) setBusy(false);
      }
    },
    [guildId],
  );
  useEffect(() => {
    const t = setTimeout(() => void load(q.trim(), 0), q ? 350 : 0);
    return () => clearTimeout(t);
  }, [q, load]);
  const status = (r: InviteJoinsPage["rows"][number]): [string, string] => {
    if (r.status === "waiting" && r.countsAt) return [`⏳ Counts ${daysUntil(r.countsAt)}`, "text-amber-300"];
    return STATUS[r.status] ?? ["", ""];
  };
  return (
    <section className={card}>
      <div className="grid gap-1">
        <h2 className="font-bold">Who joined, and from whose invite</h2>
        <p className={hint}>Search a new member to see who invited them, or an inviter to see everyone they brought in. You can also search an invite code.</p>
      </div>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="🔍 Search a name or invite code"
        className="w-full rounded-lg border border-white/10 bg-base-950 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none"
      />
      {data && (
        <p className={hint}>
          {q.trim() ? `${data.found} of ${data.total} joins match.` : `${data.total} joins recorded.`} Joins only count toward invite rewards after {data.stayDays} {data.stayDays === 1 ? "day" : "days"} in the server.
        </p>
      )}
      {err && <p className="text-sm text-rose-300">{err}</p>}
      {data && !data.rows.length && !busy && <p className={hint}>{q.trim() ? "Nothing matches that." : "No joins yet."}</p>}
      {!data && busy && <p className={hint}>Loading…</p>}
      <div className="grid gap-2">
        {data?.rows.map((r) => {
          const [label, color] = status(r);
          return (
            <div key={r.id} className="grid gap-1 border-t border-white/5 pt-2 text-sm">
              <div className="flex items-center gap-2 min-w-0">
                <span className="min-w-0 flex-1"><Person id={r.memberId} who={r.member} bold /></span>
                <span className={`shrink-0 text-xs font-bold ${color}`}>{label}</span>
              </div>
              <div className="text-xs text-slate-400">📅 Joined {when(r.joinedAt)}{r.leftAt ? ` · left ${when(r.leftAt)}` : ""}</div>
              <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                {r.inviterId && r.inviter ? (
                  <>
                    <span>📨 Invited by</span>
                    <Person id={r.inviterId} who={r.inviter} size="xs" />
                  </>
                ) : (
                  <span>📨 Inviter unknown (vanity link, a bot, or joined while tracking was off)</span>
                )}
                {r.code && <code className="rounded bg-base-950 px-1.5 text-slate-400">{r.code}</code>}
              </div>
            </div>
          );
        })}
      </div>
      {data?.more && (
        <button type="button" disabled={busy} onClick={() => void load(q.trim(), data.rows.length)} className="rounded-lg border border-white/10 px-3 py-2 text-sm font-semibold text-slate-300 hover:bg-white/5 disabled:opacity-50">
          {busy ? "Loading…" : "Show more"}
        </button>
      )}
    </section>
  );
}

const STATUS: Record<string, [string, string]> = {
  counts: ["✅ Counts", "text-emerald-300"],
  waiting: ["⏳ Waiting", "text-amber-300"],
  left: ["❌ Left", "text-rose-300"],
  fake: ["⚪ Too-new account", "text-slate-400"],
  rejoin: ["🔁 Rejoined", "text-slate-400"],
};

function Activity({ guildId, data, reload }: { guildId: string; data: InviteTrackerData; reload: () => Promise<unknown> }) {
  const pending = data.rewards.filter((r) => r.status === "PENDING");
  const goalName = (id: string) => data.goals.find((g) => g.id === id)?.name ?? "A deleted goal";
  return (
    <div className="grid gap-4">
      {pending.length > 0 && (
        <section className={`${card} border-amber-400/40`}>
          <h2 className="font-bold">⏳ Waiting for staff ({pending.length})</h2>
          {pending.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 border-t border-white/5 pt-2">
              <span className="flex-1 min-w-0 text-sm">
                <DiscordUser userId={r.inviterId} size="sm" /> reached <b>{goalName(r.goalId)}</b>
                {r.round > 1 ? ` (round ${r.round})` : ""}
              </span>
              {(["approve", "deny"] as const).map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={async () => {
                    await api.reviewInviteReward(guildId, r.id, a).catch(() => null);
                    await reload();
                  }}
                  className={`rounded-lg px-3 py-1.5 text-sm font-bold ${a === "approve" ? "bg-emerald-400 text-emerald-950" : "border border-white/10 text-slate-300"}`}
                >
                  {a === "approve" ? "Approve" : "Deny"}
                </button>
              ))}
            </div>
          ))}
        </section>
      )}
      <div className="grid gap-4 xl:grid-cols-2 items-start">
        <JoinsList guildId={guildId} />
        <section className={card}>
          <h2 className="font-bold">Command uses</h2>
          <p className={hint}>Every use, by everyone.</p>
          {!data.uses.length && <p className={hint}>No one has used it yet.</p>}
          <div className="grid gap-2">
            {data.uses.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center gap-x-2 border-t border-white/5 pt-2 text-sm">
                <DiscordUser userId={u.userId} size="sm" />
                <code className="rounded bg-base-950 px-1.5 text-xs text-sky-200">{u.sub}</code>
                {u.target && <DiscordUser userId={u.target} size="xs" />}
                <span className={`ml-auto text-xs ${u.allowed ? "text-slate-500" : "text-rose-300"}`}>
                  {u.allowed ? "" : "Blocked · "}
                  {ago(u.createdAt)}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
      <section className={card}>
        <h2 className="font-bold">Rewards given</h2>
        {!data.rewards.filter((r) => r.status !== "PENDING").length && <p className={hint}>No rewards yet.</p>}
        {data.rewards
          .filter((r) => r.status !== "PENDING")
          .map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-x-2 border-t border-white/5 pt-2 text-sm">
              <DiscordUser userId={r.inviterId} size="sm" />
              <span>
                {r.status === "DENIED" ? "was denied" : "got"} <b>{goalName(r.goalId)}</b>
              </span>
              {r.entriesWaiting > 0 && <span className="text-xs text-amber-300">🎟️ {r.entriesWaiting} waiting for a giveaway</span>}
              <span className="ml-auto text-xs text-slate-500">{ago(r.createdAt)}</span>
            </div>
          ))}
      </section>
    </div>
  );
}

function Rules({ guildId, d, set, roles }: { guildId: string; d: InviteTrackerSettings; set: (p: Partial<InviteTrackerSettings>) => void; roles: DiscordRoleOption[] }) {
  return (
    <div className="grid gap-4">
      <section className={card}>
        <h2 className="font-bold">What counts as a real invite</h2>
        <div>
          <label className={label} htmlFor="it-age">Ignore Discord accounts newer than (days)</label>
          <input id="it-age" type="number" min={0} max={365} className={`${field} max-w-[9em]`} value={d.minAccountDays} onChange={(e) => set({ minAccountDays: Math.max(0, Math.min(365, Math.round(Number(e.target.value) || 0))) })} />
          <p className={`${hint} mt-1`}>Stops alt accounts from farming rewards. 7 is a good start.</p>
        </div>
        <Switch on={d.countLeft} onChange={(countLeft) => set({ countLeft })} sub="Off: if they leave, the inviter loses that one. On: they still count if they stayed long enough first.">
          Still count people who leave
        </Switch>
        <Switch on={d.countRejoins} onChange={(countRejoins) => set({ countRejoins })} sub="Off: someone who leaves and comes back never counts twice.">
          Count people who rejoin
        </Switch>
        <Switch on={d.staffReview} onChange={(staffReview) => set({ staffReview })} sub="Rewards wait in Activity until staff press Approve.">
          Staff approve rewards first
        </Switch>
        <p className={hint}>Rewards already given are never taken back.</p>
      </section>
      <section className={card}>
        <h2 className="font-bold">Staff</h2>
        <p className={hint}>Anyone with Manage Server is staff. Add more roles here: staff can use the command anywhere, skip the cooldown, and see a staff-only leaderboard.</p>
        <RoleChips guildId={guildId} value={d.staffRoleIds} onChange={(staffRoleIds) => set({ staffRoleIds })} roles={roles} />
      </section>
      <section className={card}>
        <h2 className="font-bold">Where things post</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <span className={label}>Join and leave log</span>
            <ChannelSelect guildId={guildId} value={d.logChannelId} onChange={(id) => set({ logChannelId: id || null })} kind="text" placeholder="Off" />
            <p className={`${hint} mt-1`}>&quot;@Kira joined using @NightOwl&apos;s invite.&quot;</p>
          </div>
          <div className="min-w-0">
            <span className={label}>Goal reached announcements</span>
            <ChannelSelect guildId={guildId} value={d.announceChannelId} onChange={(id) => set({ announceChannelId: id || null })} kind="text" placeholder="Off" />
            <p className={`${hint} mt-1`}>&quot;🎉 @NightOwl reached Recruiter by inviting people who stayed!&quot;</p>
          </div>
        </div>
      </section>
    </div>
  );
}

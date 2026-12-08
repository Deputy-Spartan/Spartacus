"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { COMMAND_LOCK_ROLES_MAX, MODULE_KEY_TO_HREF, MODULE_LABELS, lockMode, type CommandLock, type CommandLockMode, type ModuleKey } from "@spartacus/shared";
import { NeonCard } from "../ui/NeonCard";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { api, type CommandToggleRow, type DiscordRoleOption } from "../../lib/api";
import { useModules } from "../../lib/useModules";

const hint = "text-xs text-slate-500";
const select = "w-full bg-base-950 border border-white/10 rounded-lg p-2 text-sm";
const NO_LOCK: CommandLock = { minRoleId: null, roleIds: [] };
type Filter = "all" | "locked" | "off" | "staff";
const FILTERS: Array<[Filter, string]> = [
  ["all", "All"],
  ["locked", "🔒 Locked"],
  ["off", "Off"],
  ["staff", "Staff only"],
];

const lockOf = (c: CommandToggleRow): CommandLock => ({ minRoleId: c.minRoleId ?? null, roleIds: c.roleIds ?? [] });
const roleColor = (r?: DiscordRoleOption) => (r?.color ? `#${r.color.toString(16).padStart(6, "0")}` : "#99aab5");

// "Everyone", "@Mods, @Admins", "@Members and higher".
function lockText(l: CommandLock, roles: Map<string, DiscordRoleOption>, staff?: boolean) {
  const name = (id: string) => `@${roles.get(id)?.name ?? "deleted role"}`;
  if (l.roleIds.length) return `Only ${l.roleIds.map(name).join(", ")}`;
  if (l.minRoleId) return `${name(l.minRoleId)} and higher`;
  return staff ? "Staff (Discord permission)" : "Everyone";
}

// Who can use it: everyone, only some roles, or a role and higher. Calls
// onChange only with a complete choice (a role list needs at least one role).
function LockPicker({ value, roles, onChange, staff }: { value: CommandLock; roles: DiscordRoleOption[]; onChange: (l: CommandLock) => void; staff?: boolean }) {
  const [mode, setMode] = useState<CommandLockMode>(lockMode(value));
  // Follow saved changes (not every redraw, or picking "Only these roles" would snap back).
  const saved = `${value.minRoleId ?? ""}|${value.roleIds.join(",")}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setMode(lockMode(value)), [saved]);
  const byId = new Map(roles.map((r) => [r.id, r]));
  const pick = (m: CommandLockMode) => {
    setMode(m);
    if (m === "everyone") onChange(NO_LOCK);
    // Switching between the two keeps the role already picked.
    if (m === "roles" && value.minRoleId) onChange({ minRoleId: null, roleIds: [value.minRoleId] });
    if (m === "higher" && value.roleIds[0]) onChange({ minRoleId: value.roleIds[0], roleIds: [] });
  };
  const modes: Array<[CommandLockMode, string]> = [
    ["everyone", staff ? "Staff" : "Everyone"],
    ["roles", "Only these roles"],
    ["higher", "A role and higher"],
  ];
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Who can use it">
        {modes.map(([m, label]) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={mode === m}
            onClick={() => pick(m)}
            className={`rounded-lg border px-3 py-2 text-sm font-semibold ${mode === m ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300 hover:border-white/25"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "everyone" && <p className={hint}>{staff ? "Only members with the Discord permission this command needs can use it." : "Anyone in the server can use it."}</p>}
      {mode === "roles" && (
        <div className="grid gap-2">
          <p className={hint}>Only members with at least one of these roles. Good for one exact role, like @Raid Leads.</p>
          {value.roleIds.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {value.roleIds.map((id) => (
                <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-base-950 border border-white/10 pl-2.5 pr-1 py-1 text-sm">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: roleColor(byId.get(id)) }} />@{byId.get(id)?.name ?? "deleted role"}
                  <button type="button" aria-label={`Remove @${byId.get(id)?.name ?? "role"}`} onClick={() => onChange({ minRoleId: null, roleIds: value.roleIds.filter((x) => x !== id) })} className="px-1.5 text-slate-400 hover:text-rose-400">
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}
          {value.roleIds.length < COMMAND_LOCK_ROLES_MAX && (
            <select aria-label="Add a role" className={select} value="" onChange={(e) => e.target.value && onChange({ minRoleId: null, roleIds: [...value.roleIds, e.target.value] })}>
              <option value="">+ Add a role…</option>
              {roles.filter((r) => !value.roleIds.includes(r.id)).map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>
          )}
          {!value.roleIds.length && <p className="text-xs text-amber-300">Add at least one role. Until then, nothing changes.</p>}
        </div>
      )}
      {mode === "higher" && (
        <div className="grid gap-2">
          <p className={hint}>This role and every role above it in your server&apos;s role list.</p>
          <select aria-label="Lowest role that can use it" className={select} value={value.minRoleId ?? ""} onChange={(e) => onChange(e.target.value ? { minRoleId: e.target.value, roleIds: [] } : NO_LOCK)}>
            <option value="">Pick the lowest role…</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name} and higher
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

// Lock every command in a section the same way.
function SectionLock({ count, roles, onApply }: { count: number; roles: DiscordRoleOption[]; onApply: (l: CommandLock) => Promise<void> }) {
  const [draft, setDraft] = useState<CommandLock>(NO_LOCK);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const ready = lockMode(draft) !== "everyone";
  async function run(l: CommandLock) {
    setBusy(true);
    setDone(null);
    await onApply(l)
      .then(() => setDone(lockMode(l) === "everyone" ? `✅ Unlocked all ${count}.` : `✅ Locked all ${count}.`))
      .catch(() => setDone("Couldn't save that. Try again."))
      .finally(() => setBusy(false));
  }
  return (
    <details className="rounded-xl border border-white/10 px-3 py-2 mb-2">
      <summary className="cursor-pointer text-sm font-semibold text-slate-300">🔒 Lock this whole section</summary>
      <div className="grid gap-3 pt-3 pb-1">
        <LockPicker value={draft} roles={roles} onChange={setDraft} />
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || !ready} onClick={() => run(draft)} className="rounded-lg bg-neon-blue/20 border border-neon-blue/40 px-4 py-2 text-sm font-semibold text-neon-blue disabled:opacity-40">
            {busy ? "Saving…" : `Lock all ${count}`}
          </button>
          <button type="button" disabled={busy} onClick={() => run(NO_LOCK)} className="rounded-lg border border-white/10 px-4 py-2 text-sm disabled:opacity-40">
            Unlock all {count}
          </button>
        </div>
        {done && <p className={`text-xs ${done.startsWith("✅") ? "text-emerald-400" : "text-rose-400"}`}>{done}</p>}
      </div>
    </details>
  );
}

// Every slash command the server has (Spartacus's own, custom, LFG and the
// invite command), grouped by section. Each can be switched off, or locked to
// some roles. Admins and the server owner can always use everything.
export function AllCommands({ guildId }: { guildId: string }) {
  const [rows, setRows] = useState<CommandToggleRow[] | null>(null);
  const [roles, setRoles] = useState<DiscordRoleOption[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState<string | null>(null);
  const modules = useModules(guildId);

  const load = () => api.getCommandToggles(guildId).then(setRows).catch(() => setError("Couldn't load the commands."));
  useEffect(() => {
    load();
    api.getDiscordRoles(guildId).then((r) => setRoles(r.filter((x) => x.name !== "@everyone"))).catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);
  const roleMap = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);

  function patch(name: string, change: Partial<CommandToggleRow>, send: () => Promise<unknown>) {
    const prev = rows;
    setError(null);
    setRows((r) => r?.map((c) => (c.name === name ? { ...c, ...change } : c)) ?? r);
    send().catch(() => {
      setRows(prev);
      setError("Couldn't save that. Try again.");
    });
  }

  async function lockSection(names: string[], l: CommandLock) {
    await api.setCommandsBulk(guildId, names, l);
    setRows((r) => r?.map((c) => (names.includes(c.name) ? { ...c, ...l } : c)) ?? r);
  }

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^\//, "");
    const list = (rows ?? []).filter((c) => {
      if (q && !(c.name.includes(q) || c.description.toLowerCase().includes(q) || c.subs?.some((s) => s.includes(q)))) return false;
      if (filter === "locked") return lockMode(lockOf(c)) !== "everyone";
      if (filter === "off") return !c.enabled;
      if (filter === "staff") return !!c.staff;
      return true;
    });
    const out = new Map<string, { emoji: string; name: string; items: CommandToggleRow[] }>();
    for (const c of list) {
      const sec = c.section ?? { emoji: "🧰", name: "More" };
      const g = out.get(sec.name) ?? { ...sec, items: [] };
      g.items.push(c);
      out.set(sec.name, g);
    }
    return [...out.values()];
  }, [rows, query, filter]);

  const total = rows?.length ?? 0;
  const locked = rows?.filter((c) => lockMode(lockOf(c)) !== "everyone").length ?? 0;
  const off = rows?.filter((c) => !c.enabled).length ?? 0;
  const anchor = (name: string) => `cmds-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

  return (
    <div className="space-y-4 max-w-3xl">
      <NeonCard>
        <p className="font-medium mb-1">🗂️ All commands{total ? ` (${total})` : ""}</p>
        <p className={`${hint} mb-3`}>
          Every slash command in your server: Spartacus&apos;s own, your custom commands, your LFG commands and the invite command. Switch one off, or open 🔒 Who
          can use it to lock it to some roles. Everyone else gets a warning only they can see. Admins and the server owner can always use everything.
        </p>
        <input className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm" placeholder="Search commands…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search commands" />
        <div className="flex flex-wrap gap-1.5 mt-3">
          {FILTERS.map(([f, label]) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${filter === f ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-400 hover:border-white/25"}`}>
              {label}
              {f === "locked" && locked ? ` (${locked})` : f === "off" && off ? ` (${off})` : ""}
            </button>
          ))}
        </div>
        {groups.length > 1 && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-3 text-xs">
            {groups.map((g) => (
              <a key={g.name} href={`#${anchor(g.name)}`} className="text-neon-blue hover:underline">
                {g.emoji} {g.name} ({g.items.length})
              </a>
            ))}
          </div>
        )}
        {error && <p className="text-xs text-rose-400 mt-2">{error}</p>}
      </NeonCard>

      {!rows && !error && <p className="text-slate-400">Loading…</p>}
      {rows && !groups.length && <p className={hint}>No commands match.</p>}

      {groups.map((g) => (
        <NeonCard key={g.name}>
          <div id={anchor(g.name)} className="scroll-mt-24">
            <p className="font-medium mb-2">
              {g.emoji} {g.name} <span className={hint}>· {g.items.length}</span>
            </p>
            <SectionLock count={g.items.length} roles={roles} onApply={(l) => lockSection(g.items.map((c) => c.name), l)} />
            <div className="divide-y divide-white/5">
              {g.items.map((c) => {
                const lock = lockOf(c);
                const isLocked = lockMode(lock) !== "everyone";
                const key = c.moduleKey as ModuleKey | null;
                const moduleOff = !!key && !!modules && modules[key]?.enabled === false;
                const href = key ? MODULE_KEY_TO_HREF[key] : undefined;
                return (
                  <div key={c.name} className="py-3 grid gap-2">
                    <div className="flex items-start justify-between gap-3 min-w-0">
                      <div className="min-w-0">
                        <p className={`text-sm font-medium ${c.enabled ? "text-slate-200" : "text-slate-500 line-through"}`}>
                          /{c.name}
                          {c.staff && <span className="ml-2 text-[10px] font-semibold rounded px-1.5 py-0.5 bg-rose-500/15 text-rose-300">STAFF</span>}
                          {isLocked && <span className="ml-1 text-[10px] font-semibold rounded px-1.5 py-0.5 bg-amber-500/15 text-amber-300">🔒 LOCKED</span>}
                        </p>
                        <p className={hint}>{c.description}</p>
                        {!!c.subs?.length && <p className="text-[11px] text-slate-600 mt-0.5">{c.subs.map((s) => `/${c.name} ${s}`).join(" · ")}</p>}
                        {key && (
                          <p className="text-[11px] mt-0.5">
                            {moduleOff ? <span className="text-amber-300">⚠ {MODULE_LABELS[key] ?? key} is off, so this can&apos;t be used yet. </span> : <span className="text-slate-600">From {MODULE_LABELS[key] ?? key}. </span>}
                            {href && (
                              <Link href={`/dashboard/${guildId}${href}`} className="text-neon-blue hover:underline">
                                {moduleOff ? "Turn it on" : "Settings"}
                              </Link>
                            )}
                          </p>
                        )}
                      </div>
                      <ToggleSwitch enabled={c.enabled} onChange={(v) => patch(c.name, { enabled: v }, () => api.setCommandToggle(guildId, c.name, v))} label={`Turn /${c.name} on or off`} />
                    </div>
                    <details className={`rounded-lg bg-base-950/60 px-3 py-2 ${c.enabled ? "" : "opacity-40 pointer-events-none"}`}>
                      <summary className="cursor-pointer text-xs">
                        <span className="font-semibold text-slate-300">🔒 Who can use it:</span> <span className={isLocked ? "text-amber-300" : "text-slate-400"}>{lockText(lock, roleMap, c.staff)}</span>
                      </summary>
                      <div className="pt-3 pb-1">
                        <LockPicker value={lock} roles={roles} staff={c.staff} onChange={(l) => patch(c.name, l, () => api.setCommandRoleLock(guildId, c.name, l))} />
                      </div>
                    </details>
                  </div>
                );
              })}
            </div>
          </div>
        </NeonCard>
      ))}

      <p className={hint}>
        Want a locked command hidden from people who can&apos;t use it? Discord only lets the server do that: Server Settings › Integrations › Spartacus, then pick
        the command and the roles that can see it.
      </p>
    </div>
  );
}

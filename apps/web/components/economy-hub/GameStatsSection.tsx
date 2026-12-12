"use client";

import { useEffect, useState } from "react";
import {
  DEFAULT_GAME_STATS,
  GAME_NAME_MAX,
  GAME_STATS,
  GAME_STAT_KEYS,
  GAME_STAT_TYPES,
  GAME_TYPE_NAMES,
  MAX_GAME_STATS_SHOWN,
  type GameStatKey,
  type GameStatType,
} from "@spartacus/shared";
import { NeonCard } from "../ui/NeonCard";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { ChannelSelect } from "../ui/ChannelSelect";
import { useConfirm } from "../ui/ConfirmDialog";
import { useMemberNames } from "../../lib/useMemberNames";
import { api, type GameStatsView, type ProfileGameRow, type StatLogRow } from "../../lib/api";

// Economy Hub › Profile Cards › Game Stats: members log their own stats in
// Discord (Log stats under /profile, or /stats); staff set the games here,
// approve prison time and undo entries.

const label = "text-xs uppercase tracking-wide text-slate-500 block mb-2";
const TYPE_COLORS: Record<GameStatType, string> = { FPS: "bg-sky-500/15 text-sky-300", RP: "bg-amber-500/15 text-amber-300", SURVIVAL: "bg-emerald-500/15 text-emerald-300" };

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-3 py-2 cursor-pointer">
      <span>
        <span className="block text-sm text-slate-200">{title}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function GameEditor({ start, onSave, onCancel }: { start: Omit<ProfileGameRow, "id">; onSave: (g: Omit<ProfileGameRow, "id">) => Promise<void>; onCancel: () => void }) {
  const [name, setName] = useState(start.name);
  const [type, setType] = useState<GameStatType>(start.type);
  const [stats, setStats] = useState<GameStatKey[]>(start.stats);
  const [error, setError] = useState<string | null>(null);
  const toggle = (k: GameStatKey) => {
    if (stats.includes(k)) setStats(stats.filter((s) => s !== k));
    else if (stats.length < MAX_GAME_STATS_SHOWN) setStats([...stats, k]);
  };
  return (
    <div className="bg-base-950 border border-neon-blue/40 rounded-lg p-3 space-y-3">
      <div>
        <label className={label}>Game name</label>
        <input className="w-full bg-base-900 border border-white/10 rounded-lg p-2.5 text-sm" value={name} maxLength={GAME_NAME_MAX} placeholder="e.g. Rust, GTA RP, Warzone" onChange={(e) => setName(e.target.value)} />
      </div>
      <div>
        <label className={label}>Type</label>
        <div className="grid grid-cols-3 gap-2">
          {GAME_STAT_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={type === t}
              onClick={() => {
                setType(t);
                if (type !== t) setStats(DEFAULT_GAME_STATS[t]);
              }}
              className={`px-3 py-2 rounded-lg text-sm border ${type === t ? "bg-base-800 border-neon-blue/40 text-neon-blue" : "border-white/10 text-slate-400 hover:text-slate-200"}`}
            >
              {GAME_TYPE_NAMES[t]}
            </button>
          ))}
        </div>
      </div>
      <div>
        <label className={label}>
          Stats on the card ({stats.length}/{MAX_GAME_STATS_SHOWN}, in the order you tap them)
        </label>
        <div className="flex flex-wrap gap-2">
          {GAME_STAT_KEYS.map((k) => {
            const on = stats.includes(k);
            const full = !on && stats.length >= MAX_GAME_STATS_SHOWN;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                disabled={full}
                onClick={() => toggle(k)}
                className={`px-3 py-1.5 rounded-full text-xs border ${on ? "bg-neon-blue/15 border-neon-blue/40 text-neon-blue" : "border-white/10 text-slate-400 hover:text-slate-200"} disabled:opacity-40`}
              >
                {on ? `${stats.indexOf(k) + 1}. ` : ""}
                {GAME_STATS[k].name}
              </button>
            );
          })}
        </div>
      </div>
      {error && <p className="text-xs text-rose-400">{error}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          className="neon-button-sm"
          onClick={async () => {
            if (!name.trim()) return setError("Give the game a name.");
            if (!stats.length) return setError("Pick at least one stat.");
            try {
              await onSave({ name: name.trim(), type, stats });
            } catch (e) {
              setError(e instanceof Error ? e.message : "Couldn't save.");
            }
          }}
        >
          Save game
        </button>
        <button type="button" onClick={onCancel} className="px-3 text-sm text-slate-400 hover:text-slate-200">
          Cancel
        </button>
      </div>
    </div>
  );
}

export function GameStatsSection({ guildId }: { guildId: string }) {
  const confirm = useConfirm();
  const [view, setView] = useState<GameStatsView | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [member, setMember] = useState<string | null>(null);
  const [logs, setLogs] = useState<StatLogRow[] | null>(null);
  const [threshold, setThreshold] = useState("30");
  const ids = [...new Set([...(view?.pending.map((p) => p.userId) ?? []), ...(view?.players.map((p) => p.userId) ?? [])])];
  const { displayName } = useMemberNames(guildId, ids);

  const load = () =>
    api.getGameStats(guildId).then((v) => {
      setView(v);
      setThreshold(String(v.settings.proofKillThreshold));
    });
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);
  useEffect(() => {
    if (!member) return setLogs(null);
    api.getStatLogs(guildId, member).then(setLogs);
  }, [guildId, member]);

  if (!view) return <NeonCard><p className="text-sm text-slate-500">Loading Game Stats…</p></NeonCard>;
  const s = view.settings;
  const gameName = (id: string) => view.games.find((g) => g.id === id)?.name ?? "Removed game";

  async function saveSettings(next: typeof s) {
    setView((v) => (v ? { ...v, settings: next } : v));
    const saved = await api.setGameStatsSettings(guildId, next);
    setView((v) => (v ? { ...v, settings: saved } : v));
  }

  async function review(id: string, decision: "approve" | "deny") {
    await api.reviewStatLog(guildId, id, decision).catch(() => null);
    await load();
    if (member) api.getStatLogs(guildId, member).then(setLogs);
  }

  async function undo(log: StatLogRow) {
    if (!(await confirm(`Undo "${log.text}"? It comes off ${displayName(log.userId)}'s card.`))) return;
    await api.undoStatLog(guildId, log.id);
    setLogs((l) => l?.filter((x) => x.id !== log.id) ?? null);
    load();
  }

  return (
    <NeonCard>
      <div className="flex items-center justify-between gap-3 mb-1">
        <p className="font-medium">Game Stats</p>
        <span className={`text-xs ${s.enabled ? "text-emerald-400" : "text-slate-500"}`}>{s.enabled ? "● On" : "Off"}</span>
      </div>
      <p className="text-xs text-slate-500 mb-3">
        Members log their own stats in Discord: the green <b>📊 Log stats</b> button under their /profile card, or <b>/stats</b>. Their card shows a GAME STATS row for each game.
      </p>

      <div className="divide-y divide-white/5 mb-4">
        <Row title="Members can log stats in Discord" hint="Adds the Log stats button and /stats">
          <ToggleSwitch enabled={s.enabled} onChange={(v) => saveSettings({ ...s, enabled: v })} label="Members can log stats in Discord" />
        </Row>
        <Row title="Staff approve prison time" hint="Prison time counts only after staff approve it">
          <ToggleSwitch enabled={s.approvePrison} onChange={(v) => saveSettings({ ...s, approvePrison: v })} label="Staff approve prison time" />
        </Row>
      </div>

      {s.approvePrison && (
        <div className="mb-4">
          <label className={label}>Approval channel</label>
          <ChannelSelect guildId={guildId} value={s.approvalChannelId} onChange={(id) => saveSettings({ ...s, approvalChannelId: id || null })} placeholder="No channel (approve here on the dashboard)" />
        </div>
      )}

      <label className={label}>Need a screenshot for matches with this many kills (0 = off)</label>
      <input
        type="number"
        min={0}
        max={999}
        inputMode="numeric"
        className="w-28 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-5"
        value={threshold}
        onChange={(e) => setThreshold(e.target.value)}
        onBlur={() => saveSettings({ ...s, proofKillThreshold: Math.max(0, Math.min(999, Number(threshold) || 0)) })}
      />

      <div className="flex items-center justify-between mb-2">
        <p className="text-sm font-medium">Games members can log</p>
        {editing !== "new" && (
          <button type="button" className="text-xs text-neon-blue hover:underline" onClick={() => setEditing("new")}>
            + Add game
          </button>
        )}
      </div>
      <div className="space-y-2 mb-5">
        {editing === "new" && (
          <GameEditor
            start={{ name: "", type: "FPS", stats: DEFAULT_GAME_STATS.FPS }}
            onCancel={() => setEditing(null)}
            onSave={async (g) => {
              await api.addProfileGame(guildId, g);
              setEditing(null);
              load();
            }}
          />
        )}
        {view.games.map((g) =>
          editing === g.id ? (
            <GameEditor
              key={g.id}
              start={g}
              onCancel={() => setEditing(null)}
              onSave={async (next) => {
                await api.updateProfileGame(guildId, g.id, next);
                setEditing(null);
                load();
              }}
            />
          ) : (
            <div key={g.id} className="bg-base-950 border border-white/10 rounded-lg p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium flex items-center gap-2 min-w-0">
                  <span className="truncate">{g.name}</span>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full ${TYPE_COLORS[g.type]}`}>{GAME_TYPE_NAMES[g.type]}</span>
                </p>
                <div className="flex gap-3 shrink-0">
                  <button type="button" className="text-xs text-slate-500 hover:text-neon-blue" onClick={() => setEditing(g.id)}>
                    Edit
                  </button>
                  <button
                    type="button"
                    className="text-xs text-slate-500 hover:text-rose-400"
                    onClick={async () => {
                      if (!(await confirm(`Remove ${g.name}? Everything members logged for it is removed too.`))) return;
                      await api.deleteProfileGame(guildId, g.id);
                      load();
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {g.stats.map((k) => (
                  <span key={k} className="text-[11px] px-2 py-0.5 rounded-full bg-white/5 text-slate-300">
                    {GAME_STATS[k].name}
                  </span>
                ))}
              </div>
            </div>
          )
        )}
        {!view.games.length && editing !== "new" && <p className="text-xs text-slate-500">No games yet. Add one so members have something to log.</p>}
      </div>

      <p className="text-sm font-medium mb-2">Waiting for approval {view.pending.length ? `(${view.pending.length})` : ""}</p>
      <div className="space-y-2 mb-5">
        {view.pending.map((p) => (
          <div key={p.id} className="bg-base-950 border border-amber-400/30 rounded-lg p-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <p className="text-sm">{p.text}</p>
              <p className="text-xs text-slate-500">
                {displayName(p.userId)} · {gameName(p.gameId)} · {new Date(p.createdAt).toLocaleString()}
              </p>
            </div>
            <div className="flex gap-2">
              <button type="button" className="px-3 py-1.5 rounded-md text-xs font-medium bg-emerald-600 text-white" onClick={() => review(p.id, "approve")}>
                Approve
              </button>
              <button type="button" className="px-3 py-1.5 rounded-md text-xs font-medium bg-rose-600 text-white" onClick={() => review(p.id, "deny")}>
                Deny
              </button>
            </div>
          </div>
        ))}
        {!view.pending.length && <p className="text-xs text-slate-500">Nothing waiting.</p>}
      </div>

      <p className="text-sm font-medium mb-2">Member logs</p>
      {view.players.length ? (
        <div className="flex flex-wrap gap-2 mb-3">
          {view.players.map((p) => (
            <button
              key={p.userId}
              type="button"
              aria-pressed={member === p.userId}
              onClick={() => setMember(member === p.userId ? null : p.userId)}
              className={`px-3 py-1.5 rounded-full text-xs border ${member === p.userId ? "bg-base-800 border-neon-blue/40 text-neon-blue" : "border-white/10 text-slate-400 hover:text-slate-200"}`}
            >
              {displayName(p.userId)} · {p.entries}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-xs text-slate-500">No one has logged stats yet.</p>
      )}
      {member && logs && (
        <div className="divide-y divide-white/5 border border-white/10 rounded-lg px-3">
          {logs.map((l) => (
            <div key={l.id} className="py-2.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm truncate">
                  {l.text}
                  {l.status !== "APPROVED" && <span className={`ml-2 text-[11px] ${l.status === "PENDING" ? "text-amber-300" : "text-rose-400"}`}>{l.status === "PENDING" ? "waiting" : "denied"}</span>}
                </p>
                <p className="text-xs text-slate-500">
                  {gameName(l.gameId)} · {new Date(l.createdAt).toLocaleString()}
                  {l.imageUrl && (
                    <>
                      {" · "}
                      <a href={l.imageUrl} target="_blank" rel="noreferrer" className="text-neon-blue hover:underline">
                        picture
                      </a>
                    </>
                  )}
                </p>
              </div>
              <button type="button" className="text-xs text-slate-500 hover:text-rose-400 shrink-0" onClick={() => undo(l)}>
                Undo
              </button>
            </div>
          ))}
          {!logs.length && <p className="py-3 text-xs text-slate-500">Nothing logged.</p>}
        </div>
      )}
    </NeonCard>
  );
}

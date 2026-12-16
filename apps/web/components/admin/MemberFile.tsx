"use client";

import { Fragment, useEffect, useState } from "react";
import { api, type MemberFileData } from "../../lib/api";
import { MemberPicker } from "../ui/MemberPicker";
import { SettingsSection } from "../ui/Settings";
import { useConfirm, usePrompt } from "../ui/ConfirmDialog";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const stamp = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
function ago(iso: string) {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  if (d < 1) return "today";
  if (d < 60) return `${d} day${d === 1 ? "" : "s"} ago`;
  if (d < 730) return `${Math.floor(d / 30)} months ago`;
  return `${Math.floor(d / 365)} years ago`;
}
const ACTION: Record<string, [string, string]> = {
  WARN: ["Warning", "text-amber-300"],
  MUTE: ["Timeout", "text-rose-300"],
  UNMUTE: ["Timeout removed", "text-emerald-300"],
  KICK: ["Kick", "text-rose-300"],
  BAN: ["Ban", "text-rose-400"],
  UNBAN: ["Unban", "text-emerald-300"],
};

// Log text uses Discord's <@id>, <#id> and **bold**; this shows names instead.
function LogLine({ text, f }: { text: string; f: MemberFileData }) {
  const plain = text
    .replace(/<@!?(\d+)>/g, (_, id) => `@${f.names[id] ?? "someone"}`)
    .replace(/<#(\d+)>/g, (_, id) => `#${f.channels[id] ?? "channel"}`)
    .replace(/<@&(\d+)>/g, (_, id) => `@${f.roleNames[id] ?? "role"}`)
    .replace(/<t:(\d+)(:\w)?>/g, (_, s) => new Date(Number(s) * 1000).toLocaleString())
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  const lines = plain.split("\n").filter((l) => l.trim()).slice(0, 6);
  return (
    <>
      {lines.map((l, i) => (
        <span key={i} className="block break-words">
          {l.split(/\*\*(.+?)\*\*/g).map((part, j) => (j % 2 ? <b key={j} className="text-white">{part}</b> : <Fragment key={j}>{part}</Fragment>))}
        </span>
      ))}
    </>
  );
}

type Tab = "overview" | "cases" | "notes" | "history";

export function MemberFile({ guildId }: { guildId: string }) {
  const confirm = useConfirm();
  const prompt = usePrompt();
  const [userId, setUserId] = useState<string | null>(null);
  const [f, setF] = useState<MemberFileData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function load(id: string) {
    setErr(null);
    try {
      setF(await api.getMemberFile(guildId, id));
    } catch (e) {
      setF(null);
      setErr((e as Error).message || "Couldn't load their file.");
    }
  }

  useEffect(() => {
    setF(null);
    setMsg(null);
    setTab("overview");
    if (userId) void load(userId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, guildId]);

  async function act(action: "warn" | "timeout" | "untimeout" | "kick" | "ban") {
    if (!f) return;
    const who = f.user.displayName;
    let minutes: number | undefined;
    if (action === "timeout") {
      const m = await prompt(`How many minutes should ${who} be timed out for?`, "60", { title: "Timeout", confirmLabel: "Next" });
      if (m === null) return;
      minutes = Math.max(1, Math.min(40320, Number(m) || 60));
    }
    if (action === "kick" || action === "ban") {
      if (!(await confirm(`${action === "ban" ? "Ban" : "Kick"} ${who}?`, { title: action === "ban" ? "Ban member" : "Kick member", confirmLabel: action === "ban" ? "Ban" : "Kick", danger: true }))) return;
    }
    const reason = action === "untimeout" ? "" : await prompt(action === "warn" ? `Why are you warning ${who}? They get this in a DM.` : "Reason (saved on their record)", "", { title: "Reason", confirmLabel: "Done" });
    if (reason === null) return;
    if (action === "warn" && !reason.trim()) return setMsg({ ok: false, text: "A warning needs a reason." });
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.memberAction(guildId, f.user.id, action, reason, minutes);
      setMsg({ ok: r.ok, text: r.message });
      if (r.ok) await load(f.user.id);
    } catch {
      setMsg({ ok: false, text: "Couldn't reach the bot. Try again in a minute." });
    } finally {
      setBusy(false);
    }
  }

  async function addNote() {
    if (!f) return;
    const text = await prompt(`Note about ${f.user.displayName}. Only staff can see notes.`, "", { title: "Add a staff note", confirmLabel: "Save note" });
    if (!text?.trim()) return;
    await api.addMemberNote(guildId, f.user.id, text);
    await load(f.user.id);
    setTab("notes");
  }

  const tabs: [Tab, string][] = f
    ? [
        ["overview", "Overview"],
        ["cases", `Warnings & cases (${f.cases.length})`],
        ["notes", `Notes (${f.notes.length})`],
        ["history", `Log history (${f.history.length})`],
      ]
    : [];
  const name = (id: string) => f?.names[id] ?? id;
  const btn = "rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-40";

  return (
    <SettingsSection title="🗂️ Member file" description="Pick anyone to see everything about them on one page: when they joined, who invited them, past names, possible alt accounts, warnings, notes and their log history. Same as /lookup in Discord, with more.">
      <div className="py-3 max-w-md">
        <MemberPicker guildId={guildId} value={userId} onChange={setUserId} placeholder="Type a member's name…" />
      </div>
      {err && <p className="pb-3 text-sm text-rose-400">{err}</p>}
      {userId && !f && !err && <p className="pb-3 text-sm text-slate-400">Loading their file…</p>}
      {f && (
        <div className="mb-3 rounded-xl border border-white/10 bg-base-950 overflow-hidden">
          <div className="flex flex-wrap items-center gap-4 p-4 border-b border-white/10">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f.user.avatar} alt="" className="h-16 w-16 rounded-full" />
            <div className="flex-1 min-w-[180px]">
              <p className="text-lg font-bold break-words">{f.user.displayName}</p>
              <p className="text-sm text-slate-400 break-all">
                @{f.user.username} · {f.user.id}
              </p>
              <p className="text-xs mt-1">
                {f.banned ? <span className="text-rose-400">Banned</span> : !f.inServer ? <span className="text-slate-400">Not in the server</span> : f.timeoutUntil ? <span className="text-amber-300">Timed out until {stamp(f.timeoutUntil)}</span> : <span className="text-emerald-400">In the server</span>}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={addNote} className={`${btn} border-white/15 bg-white/5`}>
                Add note
              </button>
              <button type="button" disabled={busy || !f.inServer} onClick={() => act("warn")} className={`${btn} border-white/15 bg-white/5`}>
                Warn
              </button>
              {f.timeoutUntil ? (
                <button type="button" disabled={busy} onClick={() => act("untimeout")} className={`${btn} border-white/15 bg-white/5`}>
                  End timeout
                </button>
              ) : (
                <button type="button" disabled={busy || !f.inServer} onClick={() => act("timeout")} className={`${btn} border-white/15 bg-white/5`}>
                  Timeout
                </button>
              )}
              <button type="button" disabled={busy || !f.inServer} onClick={() => act("kick")} className={`${btn} border-rose-500/40 bg-rose-500/10 text-rose-300`}>
                Kick
              </button>
              <button type="button" disabled={busy || f.banned} onClick={() => act("ban")} className={`${btn} border-rose-500/50 bg-rose-500/20 text-rose-200`}>
                Ban
              </button>
            </div>
          </div>
          {msg && <p className={`px-4 pt-3 text-sm ${msg.ok ? "text-emerald-400" : "text-rose-400"}`}>{msg.text}</p>}
          <div className="flex flex-wrap gap-1 px-3 border-b border-white/10" role="tablist">
            {tabs.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`px-3 py-3 text-sm font-semibold border-b-2 ${tab === id ? "border-neon-blue text-white" : "border-transparent text-slate-400 hover:text-slate-200"}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="p-4">
            {tab === "overview" && (
              <div className="grid gap-3">
                {f.flags.length > 0 && (
                  <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3">
                    <p className="font-semibold text-amber-300 mb-1">⚠️ Possible alt account</p>
                    {f.flags.map((x, i) => (
                      <p key={i} className="text-sm text-amber-100">
                        <LogLine text={x} f={f} />
                      </p>
                    ))}
                  </div>
                )}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Fact label="Joined server" value={f.joinedAt ? `${day(f.joinedAt)} · ${ago(f.joinedAt)}${f.joinCount > 1 ? ` · joined ${f.joinCount} times` : ""}` : "Unknown"} />
                  <Fact label="Account made" value={`${day(f.user.createdAt)} · ${ago(f.user.createdAt)}`} />
                  <Fact label="Invited by" value={f.invitedBy ? `@${name(f.invitedBy)}${f.inviteCode ? ` · code ${f.inviteCode}` : ""}` : f.inviteCode ? `Invite code ${f.inviteCode}` : "Unknown"} />
                  <Fact label="Level / voice" value={`${f.level ? `Level ${f.level.level}${f.level.prestige ? ` · Prestige ${f.level.prestige}` : ""}` : "No XP yet"} · ${Math.floor(f.voiceMinutes / 60)}h ${f.voiceMinutes % 60}m in voice`} />
                  <Fact
                    label="Support"
                    value={
                      [
                        f.counts.tickets ? `${f.counts.tickets} ticket${f.counts.tickets === 1 ? "" : "s"}${f.counts.openTickets ? ` (${f.counts.openTickets} open)` : ""}` : "",
                        f.counts.reportsOn ? `reported ${f.counts.reportsOn}×` : "",
                        f.counts.reportsBy ? `filed ${f.counts.reportsBy} report${f.counts.reportsBy === 1 ? "" : "s"}` : "",
                        f.counts.appeals ? `${f.counts.appeals} appeal${f.counts.appeals === 1 ? "" : "s"}` : "",
                        f.counts.applications ? `${f.counts.applications} application${f.counts.applications === 1 ? "" : "s"}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ") || "Nothing"
                    }
                  />
                  <Fact label="Past names" value={f.pastNames.length ? f.pastNames.join(", ") : "None seen yet"} />
                </div>
                <div className="rounded-lg bg-white/5 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-400 mb-2">Roles ({f.roles.length})</p>
                  {f.roles.length ? (
                    <div className="flex flex-wrap gap-1.5">
                      {f.roles.map((r) => (
                        <span key={r.id} className="inline-flex items-center gap-1.5 rounded bg-white/10 px-2 py-1 text-xs">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ background: r.color ?? "#99aab5" }} />
                          {r.name}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-slate-400">{f.inServer ? "No roles" : "Not in the server"}</p>
                  )}
                </div>
              </div>
            )}
            {tab === "cases" &&
              (f.cases.length ? (
                <ul className="grid gap-2">
                  {f.cases.map((c) => (
                    <li key={c.id} className="rounded-lg bg-white/5 px-4 py-3 flex flex-wrap gap-x-4 gap-y-1 items-baseline">
                      <span className={`font-semibold ${ACTION[c.action]?.[1] ?? ""}`}>
                        {ACTION[c.action]?.[0] ?? c.action} #{c.number}
                      </span>
                      <span className="flex-1 min-w-[200px] text-sm break-words">{c.reason || "No reason"}</span>
                      <span className="text-xs text-slate-400">
                        by @{name(c.moderatorId)} · {stamp(c.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-400">Clean record: no warnings or cases.</p>
              ))}
            {tab === "notes" &&
              (f.notes.length ? (
                <ul className="grid gap-2">
                  {f.notes.map((n) => (
                    <li key={n.id} className="rounded-lg bg-white/5 px-4 py-3">
                      <p className="text-sm whitespace-pre-wrap break-words">{n.text}</p>
                      <p className="text-xs text-slate-400 mt-1">
                        by @{name(n.authorId)} · {stamp(n.createdAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-400">No notes yet. Tap Add note. Only staff can see them.</p>
              ))}
            {tab === "history" &&
              (f.history.length ? (
                <ul className="grid gap-2">
                  {f.history.map((h) => (
                    <li key={h.id} className="grid sm:grid-cols-[130px_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-lg bg-white/5 px-4 py-3 text-sm">
                      <span className="text-xs text-slate-400">{stamp(h.createdAt)}</span>
                      <span className="text-slate-300">
                        <LogLine text={h.text} f={f} />
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-400">No logs about them in the last 90 days.</p>
              ))}
          </div>
        </div>
      )}
    </SettingsSection>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-white/5 px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="text-sm mt-1 break-words">{value}</p>
    </div>
  );
}

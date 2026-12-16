"use client";

import { useEffect, useState } from "react";
import { api, type LockdownView } from "../../lib/api";
import { ChannelSelect } from "../ui/ChannelSelect";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { SettingRow, SettingsSection } from "../ui/Settings";
import { useConfirm } from "../ui/ConfirmDialog";

// Lock the server (or picked channels) from the dashboard, and Unlock.
// Same lockdown as /lockdown, the Stream Deck's Raid key and auto-lockdown.
export function LockdownCard({ guildId }: { guildId: string }) {
  const confirm = useConfirm();
  const [view, setView] = useState<LockdownView | null>(null);
  const [reason, setReason] = useState("");
  const [whole, setWhole] = useState(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [pauseInvites, setPauseInvites] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.getLockdown(guildId).then(setView).catch(() => setView({ locked: false }));
  }, [guildId]);

  async function lock() {
    const what = whole ? "every channel in the server" : `${picked.length} channel${picked.length === 1 ? "" : "s"}`;
    if (!(await confirm(`Members won't be able to post in ${what} until you unlock. Staff can still talk.`, { title: "Lock it down?", confirmLabel: "Lock", danger: true }))) return;
    setBusy(true);
    setResult(null);
    try {
      const r = await api.startLockdown(guildId, { reason, channelIds: whole ? [] : picked, pauseInvites, noticeChannelId: whole ? notice : null });
      setView(r.view);
      setResult({ ok: r.ok, text: r.message.replace(/\*\*/g, "") });
    } catch {
      setResult({ ok: false, text: "Couldn't reach the bot. Try again, or use /lockdown start in Discord." });
    } finally {
      setBusy(false);
    }
  }

  async function unlock() {
    setBusy(true);
    setResult(null);
    try {
      const r = await api.endLockdown(guildId);
      setView(r.view);
      setResult({ ok: r.ok, text: r.message.replace(/\*\*/g, "") });
    } catch {
      setResult({ ok: false, text: "Couldn't reach the bot. Try again, or use /lockdown end in Discord." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection
      title="🔒 Lockdown"
      description="For raids or spam waves. Members can't post while staff still can, and Unlock puts every channel back exactly how it was. Also in Discord: /lockdown start and /lockdown end."
    >
      {!view ? (
        <p className="py-3 text-sm text-slate-400">Loading…</p>
      ) : view.locked ? (
        <div className="py-3 grid gap-3">
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3">
            <p className="font-semibold text-rose-300">
              Locked {view.scope === "server" ? "server-wide" : `in ${view.channelCount} channel${view.channelCount === 1 ? "" : "s"}`}
            </p>
            <p className="text-sm text-slate-300 mt-1">
              By {view.by} · {new Date(view.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              {view.pausedInvites ? " · invites paused" : ""}
            </p>
            {view.reason && <p className="text-sm text-slate-300 mt-1">Reason: {view.reason}</p>}
          </div>
          <button type="button" disabled={busy} onClick={unlock} className="justify-self-start rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-4 py-2.5 text-sm font-semibold text-emerald-300 disabled:opacity-40">
            {busy ? "Unlocking…" : "🔓 Unlock"}
          </button>
        </div>
      ) : (
        <>
          <SettingRow label="Lock the whole server" help="Off: pick just the channels to lock.">
            <ToggleSwitch enabled={whole} onChange={setWhole} label="Lock the whole server" />
          </SettingRow>
          {!whole && (
            <SettingRow label="Channels to lock" help="Each one gets a notice saying it's locked." wide>
              <div className="grid gap-2">
                {picked.map((id, k) => (
                  <div key={id} className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <ChannelSelect guildId={guildId} value={id} onChange={(next) => setPicked(picked.map((x, j) => (j === k ? next : x)).filter(Boolean))} />
                    </div>
                    <button type="button" onClick={() => setPicked(picked.filter((_, j) => j !== k))} className="text-xs text-slate-400 hover:text-rose-400">
                      Remove
                    </button>
                  </div>
                ))}
                <ChannelSelect guildId={guildId} value={null} onChange={(id) => id && !picked.includes(id) && setPicked([...picked, id])} placeholder="Add a channel…" showCurrent={false} />
              </div>
            </SettingRow>
          )}
          {whole && (
            <SettingRow label="Where to tell members" help="Spartacus posts why chat is locked, with an Unlock button for staff. Empty: your server's system channel.">
              <ChannelSelect guildId={guildId} value={notice} onChange={(id) => setNotice(id || null)} placeholder="System channel" />
            </SettingRow>
          )}
          <SettingRow label="Reason" help="Shown to members in the notice.">
            <input className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm" maxLength={300} placeholder="We're dealing with a raid. Hang tight." value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" />
          </SettingRow>
          <SettingRow label="Pause invites" help="Stops anyone new joining until you unlock.">
            <ToggleSwitch enabled={pauseInvites} onChange={setPauseInvites} label="Pause invites" />
          </SettingRow>
          <div className="py-3">
            <button type="button" disabled={busy || (!whole && !picked.length)} onClick={lock} className="rounded-lg bg-rose-500/20 border border-rose-500/40 px-4 py-2.5 text-sm font-semibold text-rose-300 disabled:opacity-40">
              {busy ? "Locking… (big servers take a minute)" : whole ? "🔒 Lock the server" : "🔒 Lock these channels"}
            </button>
          </div>
        </>
      )}
      {result && <p className={`pb-3 text-sm whitespace-pre-line ${result.ok ? "text-emerald-400" : "text-rose-400"}`}>{result.text}</p>}
    </SettingsSection>
  );
}

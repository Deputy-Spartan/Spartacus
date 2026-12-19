"use client";

import { useEffect, useState } from "react";
import { NeonCard } from "../ui/NeonCard";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { DiscordAvatar } from "../ui/DiscordUser";
import { useConfirm } from "../ui/ConfirmDialog";
import { api, type CcUserRow } from "../../lib/api";

// Owner tab: everyone who signed in to the Collection Check desktop app.
// Nobody can use the app until they're switched on here.

function ago(iso: string | null) {
  if (!iso) return "never";
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

export function CollectionCheckPanel() {
  const confirm = useConfirm();
  const [users, setUsers] = useState<CcUserRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    api
      .getCcUsers()
      .then(setUsers)
      .catch(() => setError("Could not load the list. Try again in a moment."));
  useEffect(() => {
    load();
  }, []);

  async function flip(u: CcUserRow, approved: boolean) {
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
  async function remove(u: CcUserRow) {
    if (!(await confirm(`Remove ${u.username} from the list? They'll be signed out of the app and must sign in again to ask.`))) return;
    setBusy(u.id);
    await api.removeCcUser(u.id).catch(() => null);
    setBusy(null);
    load();
  }

  const waiting = users?.filter((u) => !u.approved && !u.owner) ?? [];
  const allowed = users?.filter((u) => u.approved || u.owner) ?? [];

  const Row = ({ u }: { u: CcUserRow }) => (
    <div className="flex items-center gap-3 py-3 border-b border-white/5 last:border-0">
      <DiscordAvatar userId={u.discordUserId} avatar={u.avatar} name={u.username} size="md" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium truncate">
          {u.username} {u.owner && <span className="text-[10.5px] text-purple-300 ml-1">(you)</span>}
        </p>
        <p className="text-xs text-slate-500 truncate">
          {u.discordUserId} · signed in {ago(u.requestedAt)} · last used {ago(u.lastSeenAt)}
          {u.appVersion ? ` · v${u.appVersion}` : ""}
        </p>
      </div>
      {!u.owner && (
        <button onClick={() => remove(u)} disabled={busy === u.id} className="text-xs text-slate-500 hover:text-red-400 px-2">
          Remove
        </button>
      )}
      <ToggleSwitch enabled={u.approved || u.owner} disabled={u.owner || busy === u.id} onChange={(v) => flip(u, v)} label={`Access for ${u.username}`} />
    </div>
  );

  return (
    <div className="max-w-2xl space-y-4">
      <p className="text-sm text-slate-400">
        People who signed in to the Collection Check app with Discord. Switch someone on to let them use it; switch them off and the app stops
        working for them within a few minutes. You get a Discord DM when someone new signs in, and they get one when you switch them on.
      </p>
      {error && <p className="text-sm text-red-400">{error}</p>}
      {users === null ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <>
          <NeonCard>
            <p className="font-medium mb-1">Waiting for access ({waiting.length})</p>
            {waiting.length === 0 ? <p className="text-xs text-slate-500">Nobody is waiting.</p> : waiting.map((u) => <Row key={u.id} u={u} />)}
          </NeonCard>
          <NeonCard>
            <p className="font-medium mb-1">Has access ({allowed.length})</p>
            {allowed.length === 0 ? <p className="text-xs text-slate-500">Nobody yet.</p> : allowed.map((u) => <Row key={u.id} u={u} />)}
          </NeonCard>
        </>
      )}
      <p className="text-xs text-slate-500">
        Download page to send people: <a className="text-neon-blue hover:underline" href="/collection-check" target="_blank">spartc.us/collection-check</a>
      </p>
    </div>
  );
}

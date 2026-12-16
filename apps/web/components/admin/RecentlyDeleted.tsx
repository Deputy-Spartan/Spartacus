"use client";

import { useEffect, useState } from "react";
import { api, type DeletedThingRow } from "../../lib/api";
import { SettingsSection } from "../ui/Settings";

const KIND: Record<number, string> = { 0: "#", 2: "🔊", 4: "📁", 5: "📢", 13: "🎙️", 15: "💬", 16: "🖼️" };
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// Deleted roles and channels from the last 30 days, each with Restore.
// The same Restore button is on their delete log in Discord.
export function RecentlyDeleted({ guildId }: { guildId: string }) {
  const [rows, setRows] = useState<DeletedThingRow[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.getDeletedThings(guildId).then(setRows).catch(() => setRows([]));
  }, [guildId]);

  async function restore(id: string) {
    setBusy(id);
    setResult(null);
    try {
      const r = await api.restoreThing(guildId, id);
      setRows(r.list);
      setResult({ id, ok: r.ok, text: r.message.replace(/\*\*/g, "").replace(/<[@#]&?\d+>/g, "it") });
    } catch {
      setResult({ id, ok: false, text: "Couldn't reach the bot. Try again in a minute." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <SettingsSection
      title="♻️ Recently deleted"
      description="Roles and channels deleted in the last 30 days. Restore brings one back with the same settings, place in the list and permissions. A role also goes back to the members who had it. Messages in a deleted channel can't come back."
    >
      {!rows ? (
        <p className="py-3 text-sm text-slate-400">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="py-3 text-sm text-slate-400">Nothing deleted lately. When a role or channel is deleted, it shows up here and its log in Discord gets a Restore button.</p>
      ) : (
        <ul className="grid gap-2 py-3">
          {rows.map((r) => (
            <li key={r.id} className="rounded-lg bg-base-950 px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-lg w-6 text-center" aria-hidden>
                  {r.kind === "role" ? <span className="inline-block h-3 w-3 rounded-full" style={{ background: r.color ?? "#99aab5" }} /> : KIND[r.channelType ?? 0] ?? "#"}
                </span>
                <div className="flex-1 min-w-[200px]">
                  <p className="text-sm font-semibold break-words">
                    {r.kind === "role" ? `@${r.name}` : r.name} <span className="font-normal text-slate-500">· {r.kind === "role" ? "role" : "channel"}</span>
                  </p>
                  <p className="text-xs text-slate-500">
                    Deleted {when(r.deletedAt)}
                    {r.kind === "role" && r.holders ? ` · ${r.holders} member${r.holders === 1 ? "" : "s"} had it` : ""}
                  </p>
                </div>
                {r.restoredAt ? (
                  <span className="text-xs text-emerald-400">Restored by {r.restoredBy} · {when(r.restoredAt)}</span>
                ) : (
                  <button type="button" disabled={!!busy} onClick={() => restore(r.id)} className="rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-3 py-2 text-sm font-semibold text-emerald-300 disabled:opacity-40">
                    {busy === r.id ? "Restoring…" : "Restore"}
                  </button>
                )}
              </div>
              {result?.id === r.id && <p className={`mt-2 text-xs whitespace-pre-line ${result.ok ? "text-emerald-400" : "text-rose-400"}`}>{result.text}</p>}
            </li>
          ))}
        </ul>
      )}
    </SettingsSection>
  );
}

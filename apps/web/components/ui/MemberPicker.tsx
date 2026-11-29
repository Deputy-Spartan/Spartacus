"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api, type DiscordMemberOption } from "../../lib/api";
import { DiscordAvatar, DiscordUser } from "./DiscordUser";
import { memberLabel } from "../../lib/discordMembers";

// Pick a Discord member by typing part of their name. Shows their avatar.
export function MemberPicker({
  value,
  onChange,
  guildId: gid,
  placeholder = "Type their Discord name…",
  suggest,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  guildId?: string;
  placeholder?: string;
  suggest?: string; // searched first, e.g. the streamer's name
}) {
  const params = useParams<{ guildId?: string }>();
  const guildId = gid ?? params?.guildId ?? "";
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(!value);
  const [rows, setRows] = useState<DiscordMemberOption[]>([]);
  const [busy, setBusy] = useState(false);
  const query = q.trim() || (open ? (suggest ?? "").trim() : "");

  useEffect(() => {
    if (!open || !query || !guildId) return setRows([]);
    let live = true;
    setBusy(true);
    const t = setTimeout(() => {
      api
        .searchDiscordMembers(guildId, query)
        .then((r) => live && setRows(r))
        .catch(() => live && setRows([]))
        .finally(() => live && setBusy(false));
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [guildId, query, open]);

  if (value && !open) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-base-950 px-2.5 py-2">
        <DiscordUser userId={value} guildId={guildId} size="md" className="flex-1" nameClassName="text-sm font-semibold" />
        <button type="button" onClick={() => setOpen(true)} className="text-xs font-semibold text-neon-blue">
          Change
        </button>
        <button type="button" onClick={() => onChange(null)} className="text-xs text-slate-500 hover:text-rose-300">
          Remove
        </button>
      </div>
    );
  }

  return (
    <div className="grid gap-1.5">
      <input className="w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm" value={q} placeholder={placeholder} onChange={(e) => setQ(e.target.value)} aria-label="Search members" />
      {query && (
        <div className="rounded-lg border border-white/10 bg-base-950 max-h-56 overflow-y-auto">
          {rows.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onChange(m.id);
                setOpen(false);
                setQ("");
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 text-left hover:bg-white/5"
            >
              <DiscordAvatar userId={m.id} avatar={m.avatar} name={m.username} size="md" />
              <span className="min-w-0">
                <b className="block truncate text-sm">{memberLabel(m, m.username)}</b>
                <span className="block truncate text-xs text-slate-500">@{m.username}</span>
              </span>
            </button>
          ))}
          {!rows.length && <p className="px-3 py-2 text-xs text-slate-500">{busy ? "Searching…" : `No one in the server matches "${query}".`}</p>}
        </div>
      )}
      {value && (
        <button type="button" onClick={() => setOpen(false)} className="justify-self-start text-xs text-slate-500">
          Cancel
        </button>
      )}
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { api, type DiscordRoleOption } from "../../lib/api";

// Pick several roles: each picked role is a chip with ×, and a drop-down adds more.
export function RolesPicker({ guildId, value, onChange, empty = "None picked.", add = "Add a role…" }: { guildId: string; value: string[]; onChange: (ids: string[]) => void; empty?: string; add?: string }) {
  const [roles, setRoles] = useState<DiscordRoleOption[]>([]);
  useEffect(() => {
    api.getDiscordRoles(guildId).then(setRoles).catch(() => setRoles([]));
  }, [guildId]);
  const available = roles.filter((r) => !value.includes(r.id));
  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-2">
        {value.map((id) => (
          <span key={id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-base-800 border border-white/10 text-slate-300">
            @{roles.find((r) => r.id === id)?.name ?? id}
            <button type="button" aria-label="Remove role" onClick={() => onChange(value.filter((v) => v !== id))} className="text-slate-500 hover:text-neon-blue">
              ×
            </button>
          </span>
        ))}
        {value.length === 0 && <span className="text-xs text-slate-500">{empty}</span>}
      </div>
      <select
        className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
        value=""
        aria-label={add}
        onChange={(e) => {
          if (e.target.value) onChange([...value, e.target.value]);
        }}
      >
        <option value="">{add}</option>
        {available.map((r) => (
          <option key={r.id} value={r.id}>
            @{r.name}
          </option>
        ))}
      </select>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { ChannelSelect } from "../ui/ChannelSelect";
import { useEmbedded } from "../ui/EmbeddedPage";

// Small shared pieces for the server tools pages.

export const ZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Phoenix",
  "America/Los_Angeles",
  "America/Anchorage",
  "Pacific/Honolulu",
  "America/Toronto",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "Europe/Helsinki",
  "Europe/Moscow",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Pacific/Auckland",
  "UTC",
];

export const input = "bg-base-950 border border-white/10 rounded-lg px-2.5 py-2 text-sm";
export const btn = "rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-40";
export const btnBlue = `${btn} border-neon-blue/40 bg-neon-blue/20 text-neon-blue`;
export const btnGhost = `${btn} border-white/10 bg-white/5 text-slate-200`;
export const card = "rounded-xl border border-white/10 bg-white/[0.03] p-4 flex flex-col gap-3";

export function ZoneSelect({ value, onChange }: { value: string; onChange: (tz: string) => void }) {
  const list = ZONES.includes(value) ? ZONES : [value, ...ZONES];
  return (
    <select className={input} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Time zone">
      {list.map((z) => (
        <option key={z} value={z}>
          {z.replace(/_/g, " ")}
        </option>
      ))}
    </select>
  );
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function DaysPicker({ value, onChange }: { value: number[]; onChange: (d: number[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days">
      {DAY_NAMES.map((name, d) => {
        const on = value.includes(d);
        return (
          <button
            key={name}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d].sort())}
            className={`h-9 min-w-[44px] rounded-lg border text-sm font-semibold ${on ? "border-neon-blue/50 bg-neon-blue/20 text-neon-blue" : "border-white/10 bg-white/5 text-slate-400"}`}
          >
            {name}
          </button>
        );
      })}
    </div>
  );
}

export function TimeInput({ value, onChange, label }: { value: string; onChange: (t: string) => void; label: string }) {
  return <input type="time" className={input} value={value} onChange={(e) => e.target.value && onChange(e.target.value)} aria-label={label} />;
}

export function RemoveButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="rounded-lg border border-rose-400/30 bg-rose-500/10 text-rose-300 px-3 py-2 text-sm font-semibold">
      Remove
    </button>
  );
}

export function Msg({ m }: { m?: { ok: boolean; text: string } }) {
  return m ? <p className={`text-sm ${m.ok ? "text-emerald-400" : "text-rose-400"}`}>{m.text}</p> : null;
}

export function CommandList({ items }: { items: { cmd: string; what: string }[] }) {
  return (
    <ul className="flex flex-col gap-2 py-2">
      {items.map((x) => (
        <li key={x.cmd} className="text-sm text-slate-300">
          <code className="rounded bg-white/10 px-1.5 py-0.5 text-slate-100">{x.cmd}</code> <span className="text-slate-400">{x.what}</span>
        </li>
      ))}
    </ul>
  );
}

export function ToolHeader({ icon, title, description }: { icon: string; title: string; description: string }) {
  // On a Server Tools tab the tab already names it: just say what's in it.
  if (useEmbedded()) return <p className="text-slate-400 mb-5">{description}</p>;
  return (
    <div className="flex items-start gap-3.5 mb-6">
      <span className="text-4xl leading-none mt-0.5" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0">
        <h1 className="text-2xl font-bold mb-1">{title}</h1>
        <p className="text-slate-400">{description}</p>
      </div>
    </div>
  );
}

// Channel and category names by id, for lists of picked channels.
export function useChannelNames(guildId: string) {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    api
      .getDiscordChannels(guildId)
      .then((r) => {
        const out: Record<string, string> = {};
        for (const c of r.categories) out[c.id] = `📁 ${c.name}`;
        for (const c of r.textChannels) out[c.id] = `#${c.name}`;
        for (const c of r.voiceChannels) out[c.id] = `🔊 ${c.name}`;
        setNames(out);
      })
      .catch(() => null);
  }, [guildId]);
  return names;
}

// A list of picked channels (or categories) with an "add" picker.
export function ChannelsPicker({ guildId, value, onChange, kind = "text", add = "Add a channel", empty = "None picked." }: { guildId: string; value: string[]; onChange: (ids: string[]) => void; kind?: "text" | "voice" | "category"; add?: string; empty?: string }) {
  const names = useChannelNames(guildId);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {value.length === 0 && <span className="text-sm text-slate-500">{empty}</span>}
        {value.map((id) => (
          <button key={id} type="button" className="rounded-full bg-white/10 px-3 py-1 text-sm" onClick={() => onChange(value.filter((x) => x !== id))} aria-label={`Remove ${names[id] ?? "channel"}`}>
            {names[id] ?? "deleted channel"} ✕
          </button>
        ))}
      </div>
      <ChannelSelect guildId={guildId} kind={kind} value={null} showCurrent={false} placeholder={add} onChange={(id) => id && onChange([...new Set([...value, id])])} />
    </div>
  );
}

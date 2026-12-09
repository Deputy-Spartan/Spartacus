"use client";

import type { ModuleButton } from "../embedCreator/ModuleMessage";
import { EmojiPicker } from "./EmojiPicker";
import { ToggleSwitch } from "./ToggleSwitch";
import { MAX_RSVP_OPTIONS, type RsvpOption, type RsvpOptionColor } from "@spartacus/shared";

// The sign-up button list editor, shared by Events and Announcements.

// Same colors as Discord's button styles.
export const OPTION_COLORS: Array<{ value: RsvpOptionColor; label: string; swatch: string; style: ModuleButton["style"] }> = [
  { value: "blue", label: "Blue", swatch: "#5865f2", style: "primary" },
  { value: "grey", label: "Grey", swatch: "#4e5058", style: "secondary" },
  { value: "green", label: "Green", swatch: "#248046", style: "success" },
  { value: "red", label: "Red", swatch: "#da373c", style: "danger" },
];

export const STARTER_OPTIONS: RsvpOption[] = [
  { key: "going", emoji: "✅", label: "Going", color: "green", going: true },
  { key: "maybe", emoji: "❔", label: "Maybe", color: "grey", going: true },
  { key: "out", emoji: "❌", label: "Out", color: "grey", going: false },
];

function newOptionKey(existing: RsvpOption[]) {
  let key = "";
  do key = `o${Math.random().toString(36).slice(2, 8)}`;
  while (existing.some((o) => o.key === key));
  return key;
}

export function RsvpOptionsEditor({
  guildId,
  options,
  onChange,
  goingLabel = "Counts as coming (gets the reminder)",
}: {
  guildId: string;
  options: RsvpOption[];
  onChange: (next: RsvpOption[]) => void;
  // What the on/off under each button means here.
  goingLabel?: string;
}) {
  const set = (i: number, patch: Partial<RsvpOption>) => onChange(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const move = (i: number, by: number) => {
    const next = [...options];
    const [item] = next.splice(i, 1);
    next.splice(i + by, 0, item);
    onChange(next);
  };
  return (
    <div className="space-y-2">
      {options.map((o, i) => (
        <div key={o.key} className="rounded-lg bg-base-950 border border-white/10 p-2.5">
          <div className="flex items-center gap-2">
            <div className="w-24 shrink-0">
              <EmojiPicker guildId={guildId} popover value={o.emoji} onChange={(emoji) => set(i, { emoji })} placeholder="Emoji" />
            </div>
            <input
              className="flex-1 min-w-0 bg-base-900 border border-white/10 rounded-lg p-2 text-sm"
              value={o.label}
              maxLength={60}
              placeholder="Button name"
              onChange={(e) => set(i, { label: e.target.value })}
            />
            <button type="button" onClick={() => onChange(options.filter((_, j) => j !== i))} className="text-slate-500 hover:text-rose-400 text-sm px-1" aria-label="Remove button">
              ✕
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-2">
            <div className="flex items-center gap-1.5">
              {OPTION_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  title={c.label}
                  aria-label={`${c.label} button`}
                  aria-pressed={o.color === c.value}
                  onClick={() => set(i, { color: c.value })}
                  className={`w-6 h-6 rounded-md border-2 ${o.color === c.value ? "border-white" : "border-transparent opacity-60 hover:opacity-100"}`}
                  style={{ background: c.swatch }}
                />
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-400">
              <ToggleSwitch size="sm" enabled={o.going} onChange={(going) => set(i, { going })} label={goingLabel} />
              {goingLabel}
            </label>
            <div className="flex items-center gap-1 ml-auto">
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="text-slate-500 hover:text-neon-blue disabled:opacity-30 text-xs px-1" aria-label="Move up">
                ↑
              </button>
              <button type="button" disabled={i === options.length - 1} onClick={() => move(i, 1)} className="text-slate-500 hover:text-neon-blue disabled:opacity-30 text-xs px-1" aria-label="Move down">
                ↓
              </button>
            </div>
          </div>
        </div>
      ))}
      {options.length < MAX_RSVP_OPTIONS ? (
        <button
          type="button"
          onClick={() => onChange([...options, { key: newOptionKey(options), emoji: "", label: "", color: "grey", going: true }])}
          className="neon-button-sm"
        >
          + Add button
        </button>
      ) : (
        <p className="text-xs text-slate-500">That's the most Discord allows here ({MAX_RSVP_OPTIONS}).</p>
      )}
    </div>
  );
}

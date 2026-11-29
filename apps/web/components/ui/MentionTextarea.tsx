"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type DiscordEmojiOption, type DiscordRoleOption } from "../../lib/api";
import type { DiscordTextKind } from "@spartacus/shared";
import { MarkdownToolbar } from "./MarkdownToolbar";
import { DiscordTextCheck } from "./DiscordTextCheck";

// The textarea shows friendly ":champ:" and "@Champ" while the stored value
// keeps Discord's real "<:champ:123>" / "<@&456>" codes, converting both ways
// as you type so nobody has to read or edit an ID.
export function useMentionAliases(guildId: string) {
  const [emojis, setEmojis] = useState<DiscordEmojiOption[]>([]);
  const [roles, setRoles] = useState<DiscordRoleOption[]>([]);

  useEffect(() => {
    api.getDiscordEmojis(guildId).then(setEmojis).catch(() => null);
    api.getDiscordRoles(guildId).then(setRoles).catch(() => null);
  }, [guildId]);

  const toDisplay = useCallback(
    (s: string) =>
      s
        .replace(/<a?:(\w+):(\d+)>/g, (m, name, id) => (emojis.some((e) => e.id === id) ? `:${name}:` : m))
        .replace(/<@&(\d+)>/g, (m, id) => {
          const r = roles.find((x) => x.id === id);
          return r ? `@${r.name}` : m;
        }),
    [emojis, roles]
  );

  const fromDisplay = useCallback(
    (s: string) => {
      let out = s.replace(/(?<![<\w]):(\w+):/g, (m, name) => emojis.find((e) => e.name.toLowerCase() === String(name).toLowerCase())?.token ?? m);
      // longest names first so "@Gold Plus" is not swallowed by "@Gold"
      for (const r of [...roles].sort((a, b) => b.name.length - a.name.length)) out = out.split(`@${r.name}`).join(`<@&${r.id}>`);
      return out;
    },
    [emojis, roles]
  );

  return { toDisplay, fromDisplay };
}

interface MentionTextareaProps {
  guildId: string;
  value: string;
  onChange: (raw: string) => void;
  maxLength?: number;
  placeholder?: string;
  className?: string;
  // Narrow usages (the embed field-value box, squeezed into half a grid
  // row) want the typing area visible first, with the toolbar — which
  // wraps onto 2-3 rows at that width — tucked below it instead of pushing
  // the box itself down. Defaults to "top" everywhere else.
  toolbarPosition?: "top" | "bottom";
  // Which Discord spot this text goes in, for the ✓ / ⚠ / ✕ line under it.
  // Picked from the length limit when not given (2000 message, 1024 field, else embed text).
  kind?: DiscordTextKind;
  placeholders?: boolean;
}

export function MentionTextarea({ guildId, value, onChange, maxLength, placeholder, className, toolbarPosition = "top", kind, placeholders }: MentionTextareaProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const { toDisplay, fromDisplay } = useMentionAliases(guildId);
  const spot: DiscordTextKind = kind ?? (maxLength === 2000 ? "message" : maxLength === 1024 ? "fieldValue" : "description");
  const check = <DiscordTextCheck kind={spot} value={value} max={maxLength} placeholders={placeholders} />;

  const toolbar = <MarkdownToolbar guildId={guildId} textareaRef={ref} value={toDisplay(value)} onChange={(d) => onChange(fromDisplay(d))} aliased />;
  const textarea = (
    <textarea
      ref={ref}
      className={className}
      value={toDisplay(value)}
      maxLength={maxLength}
      onChange={(e) => onChange(fromDisplay(e.target.value))}
      placeholder={placeholder}
    />
  );

  return toolbarPosition === "bottom" ? (
    <>
      {textarea}
      {check}
      <div className="mt-1.5">{toolbar}</div>
    </>
  ) : (
    <>
      {toolbar}
      {textarea}
      {check}
    </>
  );
}

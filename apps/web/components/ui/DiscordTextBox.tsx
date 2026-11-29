"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { DISCORD_TEXT_RULES, type DiscordTextKind } from "@spartacus/shared";
import { MarkdownToolbar } from "./MarkdownToolbar";
import { DiscordTextCheck } from "./DiscordTextCheck";

// A text box for words that post to Discord: the formatting buttons Discord
// allows in that spot, the box, and the ✓ / ⚠ / ✕ line under it.

interface Common {
  guildId: string;
  kind: DiscordTextKind;
  value: string | null | undefined;
  onChange: (next: string) => void;
  className?: string;
  placeholder?: string;
  maxLength?: number;
  id?: string;
  required?: boolean;
  // Tokens like {user} are filled in when it posts.
  placeholders?: boolean;
  // Something between the box and the check line (e.g. token buttons).
  below?: ReactNode;
  textareaRef?: React.RefObject<HTMLTextAreaElement>;
  "aria-label"?: string;
}

function NoFormatting({ kind }: { kind: DiscordTextKind }) {
  if (kind === "url") return null;
  return <p className="mb-1 text-[11px] text-slate-500">Plain text only. Discord doesn&apos;t show formatting in a {DISCORD_TEXT_RULES[kind].name}.</p>;
}

export function DiscordTextarea({ guildId, kind, value, onChange, className, placeholder, maxLength, id, required, placeholders, below, textareaRef, ...rest }: Common & { rows?: number }) {
  const own = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? own;
  const v = value ?? "";
  const formatting = DISCORD_TEXT_RULES[kind].formatting;
  return (
    <>
      {formatting === "none" ? <NoFormatting kind={kind} /> : <MarkdownToolbar guildId={guildId} textareaRef={ref} value={v} onChange={onChange} formatting={formatting} />}
      <textarea ref={ref} id={id} className={className} value={v} placeholder={placeholder} maxLength={maxLength} rows={rest.rows} aria-label={rest["aria-label"]} onChange={(e) => onChange(e.target.value)} />
      {below}
      <DiscordTextCheck kind={kind} value={v} max={maxLength} required={required} placeholders={placeholders} />
    </>
  );
}

// Wrap an existing text box (textarea or input) to give it the formatting
// buttons and the ✓ / ⚠ / ✕ line, without changing how the page stores it:
// the buttons type into the box just like a person would.
export function DiscordEnhance({
  kind,
  guildId: gid,
  max,
  required,
  placeholders,
  toolbar = true,
  children,
}: {
  kind: DiscordTextKind;
  guildId?: string;
  max?: number;
  required?: boolean;
  placeholders?: boolean;
  toolbar?: boolean;
  children: ReactNode;
}) {
  const params = useParams<{ guildId?: string }>();
  const guildId = gid ?? params?.guildId ?? "";
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null);
  const [value, setValue] = useState("");
  const [found, setFound] = useState(false);
  const [boxMax, setBoxMax] = useState<number | undefined>(undefined);

  // Find the box inside, and follow what's typed in it.
  useEffect(() => {
    const el = wrap.current?.querySelector<HTMLTextAreaElement | HTMLInputElement>("textarea, input:not([type]), input[type=text]") ?? null;
    box.current = el;
    setFound(!!el);
    if (!el) return;
    setValue(el.value);
    setBoxMax(el.maxLength > 0 ? el.maxLength : undefined);
    const on = () => setValue(el.value);
    el.addEventListener("input", on);
    return () => el.removeEventListener("input", on);
  }, []);
  // The page can change the text too (reset, load), so keep up after each render.
  useEffect(() => {
    const el = box.current;
    if (el && el.value !== value) setValue(el.value);
  });

  // Puts the new text in the box the way typing does, so the page's own onChange runs.
  function type(next: string) {
    const el = box.current;
    if (!el) return;
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    setValue(next);
  }

  const formatting = DISCORD_TEXT_RULES[kind].formatting;
  return (
    <div className="min-w-0">
      {toolbar && found && formatting !== "none" && <MarkdownToolbar guildId={guildId} textareaRef={box as React.RefObject<HTMLTextAreaElement>} value={value} onChange={type} formatting={formatting} />}
      <div ref={wrap} className="contents">
        {children}
      </div>
      {found && <DiscordTextCheck kind={kind} value={value} max={max ?? boxMax} required={required} placeholders={placeholders} />}
    </div>
  );
}

export function DiscordInput({ guildId, kind, value, onChange, className, placeholder, maxLength, id, required, placeholders, below, ...rest }: Common) {
  const ref = useRef<HTMLInputElement>(null);
  const v = value ?? "";
  const formatting = DISCORD_TEXT_RULES[kind].formatting;
  return (
    <>
      {formatting === "inline" ? <MarkdownToolbar guildId={guildId} textareaRef={ref} value={v} onChange={onChange} formatting="inline" /> : formatting === "none" ? <NoFormatting kind={kind} /> : null}
      <input ref={ref} id={id} className={className} value={v} placeholder={placeholder} maxLength={maxLength} aria-label={rest["aria-label"]} onChange={(e) => onChange(e.target.value)} />
      {below}
      <DiscordTextCheck kind={kind} value={v} max={maxLength} required={required} placeholders={placeholders} />
    </>
  );
}

// Will this text post to Discord the way it looks? Used under every dashboard
// text box: green = fine, yellow = posts but something will look off,
// red = Discord would refuse it.

export type DiscordTextKind =
  | "message" // normal message text (mentions ping here)
  | "description" // embed text
  | "fieldValue"
  | "title" // embed title
  | "fieldName"
  | "author"
  | "footer"
  | "button" // button label
  | "url"
  | "plain"; // other plain-text spots (select menu labels, modal questions…)

export type DiscordFormatting = "full" | "inline" | "none";

export interface DiscordTextRule {
  max: number;
  formatting: DiscordFormatting;
  name: string;
  required?: boolean;
  embed?: boolean; // inside an embed, so mentions don't ping
}

export const DISCORD_TEXT_RULES: Record<DiscordTextKind, DiscordTextRule> = {
  message: { max: 2000, formatting: "full", name: "message" },
  description: { max: 4096, formatting: "full", name: "embed text", embed: true },
  fieldValue: { max: 1024, formatting: "full", name: "field value", required: true, embed: true },
  title: { max: 256, formatting: "inline", name: "title", embed: true },
  fieldName: { max: 256, formatting: "inline", name: "field name", required: true, embed: true },
  author: { max: 256, formatting: "none", name: "author line", embed: true },
  footer: { max: 2048, formatting: "none", name: "footer", embed: true },
  button: { max: 80, formatting: "none", name: "button text", required: true },
  url: { max: 512, formatting: "none", name: "link", required: true },
  plain: { max: 2000, formatting: "none", name: "text" },
};

// Discord's limit for all the words in one embed together.
export const DISCORD_EMBED_TOTAL_MAX = 6000;

export type DiscordCheckLevel = "ok" | "warn" | "bad";
export interface DiscordTextCheck {
  level: DiscordCheckLevel;
  head: string;
  notes: string[];
  length: number;
  max: number;
}

const unclosed = (text: string, token: string) => text.split(token).length % 2 === 0;

export interface DiscordCheckOptions {
  max?: number; // a lower limit the dashboard uses
  required?: boolean;
  // Tokens like {user} are swapped for real words when it posts.
  placeholders?: boolean;
}

export function checkDiscordText(kind: DiscordTextKind, raw: string | null | undefined, opts: DiscordCheckOptions = {}): DiscordTextCheck {
  const rule = DISCORD_TEXT_RULES[kind];
  const text = raw ?? "";
  const max = Math.min(rule.max, opts.max ?? rule.max);
  const length = [...text].length; // Discord counts characters, not UTF-16 units
  const out = (level: DiscordCheckLevel, head: string, notes: string[] = []): DiscordTextCheck => ({ level, head, notes, length, max });
  const required = opts.required ?? rule.required;

  if (!text.trim()) return required ? out("bad", "Won't post. Discord needs this filled in.") : out("ok", "Empty. That's fine, it's optional.");
  if (length > rule.max) return out("bad", "Won't post. Too long for Discord.", [`Cut ${length - rule.max} characters (a ${rule.name} can be ${rule.max} at most).`]);
  if (length > max) return out("bad", "Too long to save.", [`Cut ${length - max} characters (this box allows ${max}).`]);

  if (kind === "url") {
    const ok = /^https?:\/\/[^\s/.]+\.[^\s]+$/i.test(text.trim()) || (opts.placeholders && /^\{[\w.]+\}$/.test(text.trim()));
    return ok ? out("ok", "Link looks good.") : out("bad", "Won't post. Not a full link.", ["Links need to start with https://"]);
  }

  const notes: string[] = [];
  const noBlocks = text.replace(/```[\s\S]*?```/g, "");
  const noCode = noBlocks.replace(/`[^`\n]*`/g, "");

  if (rule.formatting === "none") {
    if (/\*\*|__|~~|\|\||`|^#{1,3} |^-# |^>{1,3} /m.test(text)) notes.push(`Discord doesn't show formatting in a ${rule.name}, so the symbols show exactly as typed.`);
  } else {
    if (unclosed(text, "```")) notes.push("A ``` code block isn't closed, so everything after it shows as code.");
    if (unclosed(noCode, "**")) notes.push("A ** isn't closed, so it shows as stars instead of bold.");
    if (unclosed(noCode, "~~")) notes.push("A ~~ isn't closed, so it shows as squiggles.");
    if (unclosed(noCode, "||")) notes.push("A || isn't closed, so the spoiler won't hide.");
    if (unclosed(noCode.replace(/<[^>\s]*>/g, ""), "__")) notes.push("A __ isn't closed, so it shows as underscores.");
    if (unclosed(noBlocks.replace(/```/g, ""), "`")) notes.push("A ` isn't closed, so it shows as a plain backtick.");
    for (const m of noCode.matchAll(/\[[^\]\n]*\]\(([^)\n]*)\)/g)) {
      const url = m[1].trim().replace(/^<|>$/g, "");
      if (!/^https?:\/\//i.test(url) && !(opts.placeholders && /^\{[\w.]+\}/.test(url))) {
        notes.push("A link is missing https://, so it shows as plain text.");
        break;
      }
    }
    if (/<t:(?!-?\d{1,13}(:[tTdDfFR])?>)/.test(noCode)) notes.push("A time code looks wrong, so it shows as plain text.");
    if (rule.formatting === "inline") {
      if (/^(#{1,3} |-# |>{1,3} |[-*] |\d+\. )/m.test(text)) notes.push(`Headings, small text, quotes and lists don't work in a ${rule.name}.`);
      if (/\[[^\]]*\]\([^)]*\)|<t:|<@|<#|\|\|/.test(noCode)) notes.push(`Links, times, mentions and spoilers don't work in a ${rule.name}.`);
    } else if (rule.embed && /<@[!&]?\d+>|@everyone|@here/.test(noCode)) {
      notes.push("Mentions show inside an embed but don't ping anyone. Put them in the message text to ping.");
    }
  }
  if (length > max * 0.9) notes.push(`Almost at the limit (${max}).`);
  return notes.length ? out("warn", "Will post, but check this:", notes) : out("ok", "Will post to Discord correctly.");
}

export interface DiscordEmbedLike {
  title?: string | null;
  description?: string | null;
  author?: string | null;
  footer?: string | null;
  fields?: Array<{ name?: string | null; value?: string | null }> | null;
  image?: string | null;
  thumbnail?: string | null;
}

// Problems with a whole embed, beyond one box: empty, or too many words in total.
export function discordEmbedProblems(e: DiscordEmbedLike): string[] {
  const problems: string[] = [];
  const fields = e.fields ?? [];
  const has = (s?: string | null) => !!s?.trim();
  if (!has(e.title) && !has(e.description) && !fields.length && !has(e.image) && !has(e.thumbnail) && !has(e.author) && !has(e.footer)) {
    problems.push("The embed is empty. Add a title or some text.");
  }
  const total = [e.title, e.description, e.author, e.footer, ...fields.flatMap((f) => [f.name, f.value])].reduce((n, s) => n + [...(s ?? "")].length, 0);
  if (total > DISCORD_EMBED_TOTAL_MAX) problems.push(`All the words together are ${total} characters. One embed can have ${DISCORD_EMBED_TOTAL_MAX} at most.`);
  if (fields.length > 25) problems.push("An embed can have 25 fields at most.");
  return problems;
}

// A button's emoji: one normal emoji (🎮) or a server emoji (<:name:id>).
// Anything else is left off, since Discord rejects the whole message for a
// bad emoji. Returns the clean value, or undefined.
export function cleanButtonEmoji(raw: string | null | undefined): string | undefined {
  const v = (raw ?? "").trim();
  if (!v) return undefined;
  if (/^<a?:\w{2,32}:\d{17,20}>$/.test(v)) return v;
  // Emoji only: no letters, numbers or spaces mixed in.
  if (v.length <= 16 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(v) && !/[\p{L}\p{N}\s]/u.test(v)) return v;
  return undefined;
}

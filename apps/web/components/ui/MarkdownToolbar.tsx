"use client";

import { useEffect, useState, type RefObject } from "react";
import { api, type DiscordChannelOption, type DiscordRoleOption } from "../../lib/api";
import { ServerEmojiGrid, StandardEmojiGrid } from "./EmojiPicker";
import { usePrompt } from "./ConfirmDialog";

interface MarkdownToolbarProps {
  guildId: string;
  textareaRef: RefObject<HTMLTextAreaElement | HTMLInputElement>;
  value: string;
  onChange: (next: string) => void;
  // when true, emojis/roles are inserted as friendly ":name:" / "@name" (the
  // caller converts them back to Discord codes) instead of raw codes
  aliased?: boolean;
  // "inline" is for titles and field names: only the styles Discord shows there.
  formatting?: "full" | "inline";
}

// `tip` is shown after a tap, so people learn what each symbol does.
const WRAP_BUTTONS = [
  { label: "B", title: "Bold", before: "**", after: "**", className: "font-bold", inline: true, tip: "**words** → bold" },
  { label: "I", title: "Italic", before: "*", after: "*", className: "italic", inline: true, tip: "*words* → italic" },
  { label: "U", title: "Underline", before: "__", after: "__", className: "underline", inline: true, tip: "__words__ → underline" },
  { label: "S", title: "Strikethrough", before: "~~", after: "~~", className: "line-through", inline: true, tip: "~~words~~ → crossed out" },
  { label: "<>", title: "Inline code", before: "`", after: "`", className: "font-mono text-xs", inline: true, tip: "`words` → code style, symbols show as typed" },
  { label: "◇", title: "Spoiler", before: "||", after: "||", className: "", inline: false, tip: "||words|| → hidden until someone taps it" },
  { label: "{ }", title: "Code block", before: "```\n", after: "\n```", className: "font-mono text-xs", inline: false, tip: "``` on the lines above and below → a code box" },
];

// Block-level markdown — these go at the start of a line rather than
// wrapping a selection, so they get their own insertion logic below.
const LINE_BUTTONS = [
  { label: "H1", title: "Big heading", prefix: "# ", className: "font-bold", tip: "# at the start of a line → big heading" },
  { label: "H2", title: "Medium heading", prefix: "## ", className: "font-bold text-[11px]", tip: "## at the start of a line → medium heading" },
  { label: "H3", title: "Small heading", prefix: "### ", className: "font-bold text-[10px]", tip: "### at the start of a line → small heading" },
  { label: "-#", title: "Small grey text", prefix: "-# ", className: "text-[10px]", tip: "-# at the start of a line → small grey text" },
  { label: "❝", title: "Quote this line", prefix: "> ", className: "", tip: "> → quotes that one line" },
  { label: "❝❝", title: "Quote the rest of the message", prefix: ">>> ", className: "", tip: ">>> → quotes everything after it" },
  { label: "•", title: "Bulleted list item", prefix: "- ", className: "", tip: "- at the start of a line → bullet point" },
  { label: "1.", title: "Numbered list item", prefix: "1. ", className: "", tip: "1. at the start of a line → numbered list" },
];

const TIME_STYLES = [
  ["t", "Short time"],
  ["T", "Long time"],
  ["d", "Short date"],
  ["D", "Long date"],
  ["f", "Date and time"],
  ["F", "Day, date and time"],
  ["R", "Countdown (in 2 hours)"],
] as const;

// Everything Discord's own message composer supports formatting-wise —
// wraps the current selection, or inserts at the cursor if nothing's
// selected. Also inserts real channel mentions (<#id>), roles and times.
export function MarkdownToolbar({ guildId, textareaRef, value, onChange, aliased, formatting = "full" }: MarkdownToolbarProps) {
  const [channels, setChannels] = useState<DiscordChannelOption[]>([]);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiTab, setEmojiTab] = useState<"standard" | "server">("standard");
  const [roles, setRoles] = useState<DiscordRoleOption[]>([]);
  const [timeOpen, setTimeOpen] = useState(false);
  const [when, setWhen] = useState("");
  const [tip, setTip] = useState("");
  const prompt = usePrompt();
  const full = formatting === "full";

  useEffect(() => {
    if (!full) return;
    api.getDiscordChannels(guildId).then((result) => setChannels([...result.textChannels, ...result.voiceChannels]));
    api.getDiscordRoles(guildId).then(setRoles);
  }, [guildId, full]);

  function edit(next: string, selStart: number, selEnd: number, refocus = true) {
    const el = textareaRef.current;
    onChange(next);
    requestAnimationFrame(() => {
      if (!el) return;
      if (refocus) el.focus(); // skipped for emoji taps so a phone keyboard does not pop up each time
      el.setSelectionRange(selStart, selEnd);
    });
  }

  function applyWrap(before: string, after: string, tipText: string) {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end);
    edit(value.slice(0, start) + before + selected + after + value.slice(end), start + before.length, start + before.length + selected.length);
    setTip(tipText);
  }

  function insertAtCursor(text: string, refocus = true) {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    edit(value.slice(0, start) + text + value.slice(end), start + text.length, start + text.length, refocus);
  }

  // Headers/quotes/lists are "start of this line" markdown, not a wrap
  // around a selection — find the current line's start and insert there.
  function insertLinePrefix(prefix: string, tipText: string) {
    const el = textareaRef.current;
    if (!el) return;
    const pos = el.selectionStart ?? value.length;
    const lineStart = value.lastIndexOf("\n", pos - 1) + 1;
    edit(value.slice(0, lineStart) + prefix + value.slice(lineStart), pos + prefix.length, pos + prefix.length);
    setTip(tipText);
  }

  async function insertLink() {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const linkText = value.slice(start, end) || "link text";
    const url = await prompt("Link URL:", "https://");
    if (!url) return;
    const text = `[${linkText}](${url})`;
    edit(value.slice(0, start) + text + value.slice(end), start + text.length, start + text.length);
    setTip("[words](https://…) → clickable blue words");
  }

  function insertTime(style: string) {
    const unix = Math.floor((when ? new Date(when) : new Date()).getTime() / 1000);
    insertAtCursor(`<t:${unix}:${style}>`);
    setTimeOpen(false);
    setTip("Time code: everyone sees it in their own time zone and clock style.");
  }

  const btn = "w-7 h-7 shrink-0 flex items-center justify-center rounded bg-base-800 border border-white/10 text-slate-300 hover:text-neon-blue hover:border-neon-blue/40 text-xs transition-colors";
  const select = "h-7 flex-1 min-w-0 bg-base-800 border border-white/10 rounded text-xs text-slate-300 px-1.5";
  const sample = (style: string) => {
    const d = when ? new Date(when) : new Date();
    const t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    const D = d.toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" });
    return { t, T: d.toLocaleTimeString(), d: d.toLocaleDateString(), D, f: `${D} at ${t}`, F: `${d.toLocaleDateString([], { weekday: "long" })}, ${D} at ${t}`, R: "in 2 hours" }[style];
  };

  // Rows: styling, structure, then mentions/times/emoji. Every icon button
  // is the same fixed square, so wrapped rows stay aligned.
  return (
    <div className="mb-1.5 relative space-y-1">
      <div className="flex flex-wrap items-center gap-1">
        {WRAP_BUTTONS.filter((b) => full || b.inline).map((b) => (
          <button key={b.title} type="button" title={b.title} aria-label={b.title} onMouseDown={(e) => e.preventDefault()} onClick={() => applyWrap(b.before, b.after, b.tip)} className={`${btn} ${b.className}`}>
            {b.label}
          </button>
        ))}
        {!full && (
          <button type="button" title="Insert an emoji" aria-label="Insert an emoji" onClick={() => setEmojiOpen(!emojiOpen)} className={`${btn} text-sm`}>
            😀
          </button>
        )}
      </div>

      {full && (
        <>
          <div className="flex flex-wrap items-center gap-1">
            {LINE_BUTTONS.map((b) => (
              <button key={b.title} type="button" title={b.title} aria-label={b.title} onMouseDown={(e) => e.preventDefault()} onClick={() => insertLinePrefix(b.prefix, b.tip)} className={`${btn} ${b.className}`}>
                {b.label}
              </button>
            ))}
            <button type="button" title="Insert a link" aria-label="Insert a link" onClick={() => void insertLink()} className={btn}>
              🔗
            </button>
          </div>

          <div className="flex items-center gap-1">
            <select
              title="Insert channel mention"
              aria-label="Insert channel mention"
              value=""
              onChange={(e) => {
                if (e.target.value) {
                  insertAtCursor(`<#${e.target.value}>`);
                  setTip("Channel link: members tap it to jump there.");
                }
              }}
              className={select}
            >
              <option value="">#channel…</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>

            <select
              title="Insert role mention"
              aria-label="Insert role mention"
              value=""
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                if (v === "@everyone" || v === "@here") insertAtCursor(v);
                else {
                  const role = roles.find((r) => r.id === v);
                  insertAtCursor(aliased && role ? `@${role.name}` : `<@&${v}>`);
                }
                setTip("Mentions ping in the message text. Inside an embed they show but don't ping.");
              }}
              className={select}
            >
              <option value="">@mention…</option>
              <option value="@everyone">@everyone</option>
              <option value="@here">@here</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                </option>
              ))}
            </select>

            <button type="button" title="Insert a time" aria-label="Insert a time" aria-expanded={timeOpen} onClick={() => setTimeOpen(!timeOpen)} className={`${btn} text-sm`}>
              ⏰
            </button>
            <button type="button" title="Insert an emoji" aria-label="Insert an emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen(!emojiOpen)} className={`${btn} text-sm`}>
              😀
            </button>
          </div>
        </>
      )}

      {timeOpen && (
        <div className="rounded-lg border border-white/10 bg-base-900 p-3 space-y-2">
          <label className="block text-[11px] text-slate-500">
            When (your time)
            <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className="mt-1 block w-full bg-base-950 border border-white/10 rounded p-1.5 text-xs text-slate-200" />
          </label>
          <p className="text-[11px] text-slate-500">Pick how it shows. Everyone sees it in their own time zone.</p>
          <div className="grid gap-1">
            {TIME_STYLES.map(([s, name]) => (
              <button key={s} type="button" onClick={() => insertTime(s)} className="flex justify-between gap-2 rounded px-2 py-1 text-left text-xs text-slate-300 hover:bg-base-800">
                <span>{name}</span>
                <span className="text-slate-500">{sample(s)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {emojiOpen && (
        <div className="rounded-lg border border-white/10 bg-base-900 p-3">
          <div className="flex gap-1 mb-2">
            {(
              [
                ["standard", "Any emoji"],
                ["server", "Server emojis"],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => setEmojiTab(k)}
                className={`flex-1 text-xs px-2 py-1 rounded ${emojiTab === k ? "bg-neon-blue/15 text-neon-blue" : "text-slate-500 hover:text-slate-300"}`}
              >
                {l}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 mb-1.5">Tap as many as you like — each is added at your cursor.</p>
          {emojiTab === "standard" ? (
            <StandardEmojiGrid onPick={(e) => insertAtCursor(e, false)} />
          ) : (
            <div className="max-h-48 overflow-y-auto">
              <ServerEmojiGrid
                guildId={guildId}
                onPick={(e) => {
                  insertAtCursor(aliased ? `:${e.name}:` : e.token, false);
                }}
              />
            </div>
          )}
        </div>
      )}

      {tip && (
        <p className="text-[11px] text-slate-400" aria-live="polite">
          Added: <span className="font-mono text-slate-300">{tip}</span>
        </p>
      )}
    </div>
  );
}

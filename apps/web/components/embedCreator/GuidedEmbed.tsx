"use client";

import { useEffect, useState } from "react";
import { checkDiscordText, cleanButtonEmoji, type DiscordTextCheck } from "@spartacus/shared";
import { api, type EmbedActionConfig, type EmbedCreatorButtonItem, type EmbedCreatorComponentRow, type EmbedCreatorEmbed, type EmbedCreatorPresetRow, type EmbedCreatorState } from "../../lib/api";
import { RoleSelect } from "../ui/RoleSelect";
import { EmojiPicker } from "../ui/EmojiPicker";
import type { LimitReport } from "../../lib/discordLimits";
import { ChannelSelect } from "../ui/ChannelSelect";
import { MentionTextarea } from "../ui/MentionTextarea";
import { DiscordInput } from "../ui/DiscordTextBox";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { PickPictureButton, UploadPictureButton } from "../ui/ImageUrlField";
import { StepFlow, type FlowStep, type StepTone } from "../ui/StepFlow";

// Embed Creator › Step by step: one small step at a time, for the first embed
// of the message. "All options" has everything else (more embeds, menus, webhooks).

const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const label = "text-[11px] uppercase tracking-wider text-slate-500 font-semibold block mb-1.5";
const COLORS = ["#5865F2", "#FF7A1A", "#36D399", "#E1306C", "#FFB547", "#9146FF", "#7B99BC", "#F2F3F5"];

const TEMPLATES: Array<{ key: string; name: string; about: string; embed: Partial<EmbedCreatorEmbed> }> = [
  { key: "announce", name: "📢 Announcement", about: "News for everyone", embed: { title: "📢 Big news!", description: "Share your news here.\n\n## What's happening\nAdd the details.\n-# Thanks for being here", color: "#FF7A1A" } },
  {
    key: "rules",
    name: "📜 Rules",
    about: "Server rules list",
    embed: {
      title: "📜 Server Rules",
      description: "Welcome in! Read these before you jump into chat. Being here means you agree to follow them.",
      color: "#5865F2",
      fields: [
        { name: "🤝 1. Be respectful", value: "No hate, harassment, slurs or personal attacks. Treat everyone like a teammate." },
        { name: "🚫 2. No spam or self-promo", value: "No message spam, mass pings, or ads for your server, stream or socials unless staff say it's okay." },
        { name: "🔞 3. Keep it safe for everyone", value: "No NSFW, gore or shock content. That includes names and profile pictures." },
        { name: "📂 4. Use the right channels", value: "Post where it fits. Not sure? Check the channel topic or ask a mod." },
        { name: "🎮 5. Play fair", value: "No cheats, exploits or account selling. No backseating unless someone asks for tips." },
        { name: "🔒 6. Protect privacy", value: "Never share anyone's personal info, including your own. No scam or suspicious links." },
        { name: "🗣️ 7. Listen to staff", value: "Follow staff instructions. Disagree? Open a ticket instead of arguing in chat." },
        { name: "⚖️ If a rule is broken", value: "**1st:** a warning\n**2nd:** a timeout\n**3rd:** a kick or ban\nThreats, scams or NSFW can mean an instant ban." },
      ],
      footerText: "Staff have the final say · Rules can change, so check back now and then",
    },
  },
  { key: "welcome", name: "👋 Welcome", about: "Greet new members", embed: { title: "👋 Welcome!", description: "Glad you're here. Grab your roles and say hi.\n\nNeed help? Open a **ticket** anytime.", color: "#36D399" } },
  { key: "event", name: "🎉 Event", about: "Game night, giveaway…", embed: { title: "🎉 Game night", description: "Join us for a night of games!", color: "#9146FF" } },
  { key: "blank", name: "⬜ Blank", about: "Start from nothing", embed: { title: "", description: "", color: "#5865F2" } },
];

type Problem = { step: string; level: "warn" | "bad"; text: string };

// A module's own message (Sticky, Welcome, Tickets…): there's no channel to
// pick or Post button, since the module posts it. The last step is "Done".
export interface GuidedModule {
  // Puts the module's default design back.
  onDefault: () => void;
  // Panels that only post the embed, with the module's own buttons under it.
  embedsOnly?: boolean;
  // Shown on the last step, e.g. "Save this to my library" and the save status.
  doneBody?: React.ReactNode;
  doneText: string;
  onDone: () => void;
  previewClass?: string;
}

const BLANK_EMBED: EmbedCreatorEmbed = { id: "e0", color: "#5865F2", fields: [] };

export function GuidedEmbed({
  guildId,
  state,
  setState,
  limits,
  onSend,
  onSaveNew,
  sending,
  sendLabel,
  saveLabel,
  onPreview,
  module,
}: {
  guildId: string;
  state: EmbedCreatorState;
  setState: (fn: (s: EmbedCreatorState) => EmbedCreatorState) => void;
  limits: LimitReport;
  onSend?: () => void;
  onSaveNew?: () => void;
  sending?: boolean;
  sendLabel?: string;
  saveLabel?: string;
  onPreview: () => void;
  module?: GuidedModule;
}) {
  const [step, setStep] = useState(0);
  const [tpl, setTpl] = useState<string | null>(null);
  // A module message can start with no embed at all (text only).
  const e = state.embeds[0] ?? BLANK_EMBED;
  const setE = (p: Partial<EmbedCreatorEmbed>) =>
    setState((s) =>
      s.embeds.length
        ? { ...s, embeds: s.embeds.map((x, i) => (i === 0 ? { ...x, ...p } : x)) }
        : { ...s, embeds: [{ ...BLANK_EMBED, id: `e${Math.random().toString(36).slice(2, 9)}`, ...p }] }
    );

  // The buttons step edits the first row of buttons: links and action buttons.
  const rowIndex = state.components.findIndex((r) => r.type === "buttons");
  const btns: EmbedCreatorButtonItem[] = rowIndex >= 0 ? state.components[rowIndex].items : [];
  function setBtns(next: EmbedCreatorButtonItem[]) {
    setState((s) => {
      const comps = [...s.components];
      const i = comps.findIndex((r) => r.type === "buttons");
      if (i < 0) {
        if (!next.length) return s;
        const row: EmbedCreatorComponentRow = { id: `r${Math.random().toString(36).slice(2, 9)}`, type: "buttons", items: next };
        return { ...s, components: [...comps, row] };
      }
      if (!next.length) comps.splice(i, 1);
      else comps[i] = { ...comps[i], items: next };
      return { ...s, components: comps };
    });
  }

  // Every box is checked the way Discord would; the steps light up yellow/red.
  const problems: Problem[] = [];
  const add = (stepId: string, name: string, c: DiscordTextCheck) => {
    if (c.level !== "ok") problems.push({ step: stepId, level: c.level, text: `${name}: ${c.notes[0] ?? c.head}` });
  };
  add("words", "Message text", checkDiscordText("message", state.content));
  add("words", "Title", checkDiscordText("title", e.title));
  add("words", "Text", checkDiscordText("description", e.description));
  if (e.thumbnailUrl) add("look", "Small picture", checkDiscordText("url", e.thumbnailUrl));
  if (e.imageUrl) add("look", "Big picture", checkDiscordText("url", e.imageUrl));
  e.fields.forEach((f, i) => {
    if (f.name === "​" && f.value === "​") return;
    add("fields", `Field ${i + 1} name`, checkDiscordText("fieldName", f.name));
    add("fields", `Field ${i + 1} value`, checkDiscordText("fieldValue", f.value));
  });
  if (e.authorName) add("footer", "Author", checkDiscordText("author", e.authorName));
  if (e.footerText) add("footer", "Footer", checkDiscordText("footer", e.footerText));
  btns.forEach((b, i) => {
    const n = `Button ${i + 1}`;
    if (!(cleanButtonEmoji(b.emoji) && !b.label.trim())) add("buttons", `${n} text`, checkDiscordText("button", b.label));
    if (b.emoji?.trim() && !cleanButtonEmoji(b.emoji)) problems.push({ step: "buttons", level: "warn", text: `${n}: that emoji won't show. Use one emoji like 🎮.` });
    if (b.kind === "link") {
      add("buttons", `${n} link`, checkDiscordText("url", b.url));
      return;
    }
    const a = b.action;
    const need = (text: string) => problems.push({ step: "buttons", level: "bad", text: `${n}: ${text}` });
    if (!a || a.type === "none") need("pick what happens when someone clicks it.");
    else if ((a.type === "give_role" || a.type === "remove_role" || a.type === "toggle_role") && !a.roleId) need("pick a role.");
    else if (a.type === "send_message" && !a.messageText?.trim()) need("write what the bot says back.");
    else if (a.type === "post_embed" && !a.embedPresetId) need("pick a saved embed.");
    else if (a.type === "add_currency" && !(Number(a.currencyAmount) > 0)) need("set how many coins.");
  });
  const seen = new Set(problems.map((p) => p.text));
  for (const issue of limits.issues) {
    const text = issue.message;
    if (!seen.has(text)) problems.push({ step: "post", level: issue.level === "error" ? "bad" : "warn", text });
  }
  if (!module && state.deliveryMode === "bot" && !state.channelId) problems.push({ step: "post", level: "bad", text: "Pick a channel to post in." });
  const bad = problems.filter((p) => p.level === "bad").length;
  const tone = (id: string): StepTone | undefined => (problems.some((p) => p.step === id && p.level === "bad") ? "bad" : problems.some((p) => p.step === id) ? "warn" : undefined);

  const steps: Omit<FlowStep, "tone">[] = [
    {
      id: "start",
      icon: "🧩",
      name: "Start",
      what: (
        <span>
          <b>What this does:</b> pick a starting point so you&apos;re not facing an empty box. You can change everything in the next steps.
        </span>
      ),
      body: (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {TEMPLATES.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={tpl === t.key}
              onClick={() => {
                setTpl(t.key);
                // A fresh start: fields and footer from another template don't carry over.
                setE({ fields: [], footerText: "", ...t.embed });
              }}
              className={`rounded-xl border p-3 text-left grid gap-0.5 ${tpl === t.key ? "border-neon-blue bg-neon-blue/10" : "border-white/10 bg-base-950 hover:border-white/25"}`}
            >
              <b className="text-sm">{t.name}</b>
              <span className="text-xs text-slate-500">{t.about}</span>
            </button>
          ))}
          {module && (
            <button
              type="button"
              aria-pressed={tpl === "default"}
              onClick={() => {
                setTpl("default");
                module.onDefault();
              }}
              className={`rounded-xl border p-3 text-left grid gap-0.5 ${tpl === "default" ? "border-neon-blue bg-neon-blue/10" : "border-white/10 bg-base-950 hover:border-white/25"}`}
            >
              <b className="text-sm">↩ Default</b>
              <span className="text-xs text-slate-500">This module&apos;s own design</span>
            </button>
          )}
          <p className="col-span-full text-xs text-slate-500">Already have words in? Skip this step to keep them.</p>
        </div>
      ),
    },
    {
      id: "words",
      icon: "✏️",
      name: "Title & text",
      what: (
        <>
          <span>
            <b>What this does:</b> the main words. The <b>title</b> is big and bold, the <b>text</b> goes under it.
          </span>
          <span>Tap a button above a box to add bold, headings, links, times and more where your cursor is. Select words first to wrap them.</span>
        </>
      ),
      body: (
        <>
          <div>
            <label className={label}>Title</label>
            <DiscordInput guildId={guildId} kind="title" className={field} value={e.title} placeholder="e.g. 📢 Big news!" maxLength={256} onChange={(v) => setE({ title: v })} />
          </div>
          <div>
            <label className={label}>Text</label>
            <MentionTextarea guildId={guildId} kind="description" className={`${field} min-h-36`} value={e.description ?? ""} maxLength={4096} placeholder="Write your message…" onChange={(v) => setE({ description: v })} />
          </div>
          {!module?.embedsOnly && <details className="rounded-lg border border-white/10 bg-base-950/60 px-3 py-2" open={!!state.content}>
            <summary className="cursor-pointer text-sm font-semibold">💬 Message above the embed (optional)</summary>
            <p className="mt-2 mb-2 text-xs text-slate-500">Plain message text shown above the box. Put @mentions here: they only ping from here, not from inside the embed.</p>
            <MentionTextarea guildId={guildId} kind="message" className={`${field} min-h-20`} value={state.content} maxLength={2000} placeholder="e.g. @everyone check this out!" onChange={(v) => setState((s) => ({ ...s, content: v }))} />
          </details>}
        </>
      ),
    },
    {
      id: "look",
      icon: "🎨",
      name: "Color & pictures",
      optional: true,
      what: (
        <>
          <span>
            <b>What this does:</b> the colored stripe down the left side, plus optional pictures.
          </span>
          <span>
            <b>Small picture</b> sits in the top-right corner, like a logo. <b>Big picture</b> goes across the bottom, like a banner. Paste a link to the picture.
          </span>
        </>
      ),
      body: (
        <>
          <div>
            <span className={label}>Side color</span>
            <div className="flex flex-wrap items-center gap-2">
              {COLORS.map((c) => (
                <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={(e.color ?? "").toUpperCase() === c} onClick={() => setE({ color: c })} className={`w-8 h-8 rounded-full border-2 ${(e.color ?? "").toUpperCase() === c ? "border-white" : "border-transparent"} ring-1 ring-black/30`} style={{ background: c }} />
              ))}
              <input type="color" aria-label="Pick any color" value={(e.color || "#5865F2").slice(0, 7)} onChange={(ev) => setE({ color: ev.target.value.toUpperCase() })} className="w-9 h-9 rounded-md bg-transparent border border-white/10 cursor-pointer" />
            </div>
          </div>
          <div>
            <label className={label}>Small picture link (top right)</label>
            <div className="flex flex-wrap items-start gap-1.5">
              <div className="flex-1 min-w-0">
                <DiscordInput guildId={guildId} kind="url" required={false} className={field} value={e.thumbnailUrl} placeholder="https://… or tap Upload" onChange={(v) => setE({ thumbnailUrl: v })} />
              </div>
              <PickPictureButton guildId={guildId} className="h-[42px]" onPick={(url) => setE({ thumbnailUrl: url })} />
              <UploadPictureButton guildId={guildId} className="h-[42px]" onUploaded={(url) => setE({ thumbnailUrl: url })} />
            </div>
          </div>
          <div>
            <label className={label}>Big picture link (bottom)</label>
            <div className="flex flex-wrap items-start gap-1.5">
              <div className="flex-1 min-w-0">
                <DiscordInput guildId={guildId} kind="url" required={false} className={field} value={e.imageUrl} placeholder="https://… or tap Upload" onChange={(v) => setE({ imageUrl: v })} />
              </div>
              <PickPictureButton guildId={guildId} className="h-[42px]" onPick={(url) => setE({ imageUrl: url })} />
              <UploadPictureButton guildId={guildId} className="h-[42px]" onUploaded={(url) => setE({ imageUrl: url })} />
            </div>
          </div>
          <p className="text-[11px] text-slate-500 -mt-1">🖼️ Pick uses a picture you already have: your server icon or banner, past uploads, emojis or stickers. 📤 Upload takes a new one from your phone or computer. Its link never expires.</p>
        </>
      ),
    },
    {
      id: "fields",
      icon: "📋",
      name: "Fields",
      optional: true,
      what: (
        <>
          <span>
            <b>What this does:</b> little name + value boxes, great for info like <b>When / Where / Prize</b>.
          </span>
          <span>Turn on &quot;Side by side&quot; to put up to 3 in a row on a computer. Discord needs both a name and a value in each one.</span>
        </>
      ),
      body: (
        <>
          {e.fields.map((f, i) => (
            <div key={i} className="rounded-xl border border-white/10 bg-base-950/60 p-3 grid gap-3">
              <div className="flex items-center gap-2">
                <b className="flex-1 text-sm">Field {i + 1}</b>
                <label className="flex items-center gap-1.5 text-xs text-slate-400">
                  <ToggleSwitch size="sm" enabled={!!f.inline} onChange={(v) => setE({ fields: e.fields.map((x, j) => (j === i ? { ...x, inline: v } : x)) })} />
                  Side by side
                </label>
                <button type="button" aria-label={`Remove field ${i + 1}`} onClick={() => setE({ fields: e.fields.filter((_, j) => j !== i) })} className="w-8 h-8 rounded-lg text-slate-500 hover:text-rose-300">
                  ✕
                </button>
              </div>
              <div>
                <label className={label}>Name</label>
                <DiscordInput guildId={guildId} kind="fieldName" className={field} value={f.name} maxLength={256} placeholder="e.g. 📅 When" onChange={(v) => setE({ fields: e.fields.map((x, j) => (j === i ? { ...x, name: v } : x)) })} />
              </div>
              <div>
                <label className={label}>Value</label>
                <MentionTextarea guildId={guildId} kind="fieldValue" className={`${field} min-h-16`} value={f.value} maxLength={1024} placeholder="e.g. Friday at 8 PM" onChange={(v) => setE({ fields: e.fields.map((x, j) => (j === i ? { ...x, value: v } : x)) })} />
              </div>
            </div>
          ))}
          {e.fields.length < 25 && (
            <button type="button" onClick={() => setE({ fields: [...e.fields, { name: "", value: "", inline: false }] })} className="justify-self-start text-sm font-bold text-neon-blue">
              ＋ Add a field
            </button>
          )}
          {!e.fields.length && <p className="text-xs text-slate-500">No fields. That&apos;s fine, this step is optional.</p>}
        </>
      ),
    },
    {
      id: "footer",
      icon: "🔖",
      name: "Footer & author",
      optional: true,
      what: (
        <span>
          <b>What this does:</b> small text at the very top (<b>author</b>) and very bottom (<b>footer</b>). Nice for &quot;Posted by the Staff Team&quot; or a date. Discord shows these as plain text.
        </span>
      ),
      body: (
        <>
          <div>
            <label className={label}>Author line (top)</label>
            <DiscordInput guildId={guildId} kind="author" required={false} className={field} value={e.authorName} maxLength={256} placeholder="e.g. Outpost Gaming Staff" onChange={(v) => setE({ authorName: v })} />
          </div>
          <div>
            <label className={label}>Footer (bottom)</label>
            <DiscordInput guildId={guildId} kind="footer" required={false} className={field} value={e.footerText} maxLength={2048} placeholder="e.g. Thanks for being here!" onChange={(v) => setE({ footerText: v })} />
          </div>
          <label className="flex items-center gap-3 text-sm text-slate-300">
            <ToggleSwitch size="sm" enabled={!!e.timestamp} onChange={(v) => setE({ timestamp: v })} />
            Show the date and time it was posted in the footer
          </label>
        </>
      ),
    },
    {
      id: "buttons",
      icon: "🔘",
      name: "Buttons",
      optional: true,
      what: (
        <>
          <span>
            <b>What this does:</b> buttons under the embed. A button can <b>open a website</b>, or <b>do something</b> when someone clicks it: give or take a role, reply to them privately, show a saved embed or give coins.
          </span>
          <span>Drop-down menus are in <b>All options</b>.</span>
        </>
      ),
      body: <GuidedButtons guildId={guildId} btns={btns} setBtns={setBtns} />,
    },
    module ? {
      id: "post",
      icon: "✅",
      name: "Check & finish",
      what: (
        <span>
          <b>Last step:</b> check the preview. This module posts the message by itself, so there&apos;s no channel to pick here. Tap a problem to jump to it.
        </span>
      ),
      body: (
        <>
          {bad ? (
            <ProblemBox tone="bad" title="✕ This won't post yet. Discord would refuse it." problems={problems} go={(id) => setStep(shownSteps.findIndex((s) => s.id === id))} />
          ) : problems.length ? (
            <ProblemBox tone="warn" title={`⚠ This will post, but ${problems.length} thing${problems.length > 1 ? "s" : ""} will look off.`} problems={problems} go={(id) => setStep(shownSteps.findIndex((s) => s.id === id))} />
          ) : (
            <ProblemBox tone="ok" title="✓ Everything will post to Discord correctly." problems={[]} go={() => {}} />
          )}
          {module.doneBody}
        </>
      ),
    } : {
      id: "post",
      icon: "🚀",
      name: "Post or save",
      what: (
        <span>
          <b>Last step:</b> check the preview, then <b>post it</b> to a channel or <b>save it</b> to your library to use in Welcome, Announcements and more. Tap a problem to jump to it.
        </span>
      ),
      body: (
        <>
          {bad ? (
            <ProblemBox tone="bad" title="✕ This won't post yet. Discord would refuse it." problems={problems} go={(id) => setStep(shownSteps.findIndex((s) => s.id === id))} />
          ) : problems.length ? (
            <ProblemBox tone="warn" title={`⚠ This will post, but ${problems.length} thing${problems.length > 1 ? "s" : ""} will look off.`} problems={problems} go={(id) => setStep(shownSteps.findIndex((s) => s.id === id))} />
          ) : (
            <ProblemBox tone="ok" title="✓ Everything will post to Discord correctly." problems={[]} go={() => {}} />
          )}
          {state.deliveryMode === "bot" ? (
            <div>
              <span className={label}>Channel</span>
              <ChannelSelect guildId={guildId} value={state.channelId || null} onChange={(id) => setState((s) => ({ ...s, channelId: id }))} kind="text" placeholder="Select a channel…" />
            </div>
          ) : (
            <p className="text-xs text-slate-500">Sending with a webhook. Change that in All options.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => onSaveNew?.()} className="rounded-lg border border-white/15 px-3.5 py-2 text-sm font-semibold hover:border-white/30">
              💾 {saveLabel}
            </button>
          </div>
        </>
      ),
    },
  ];
  // Embed-only panels get the module's own buttons, so there's no Buttons step.
  const shownSteps = module?.embedsOnly ? steps.filter((s) => s.id !== "buttons") : steps;

  return (
    <StepFlow
      steps={shownSteps.map((s) => ({ ...s, tone: tone(s.id) }))}
      step={step}
      setStep={setStep}
      status={bad ? { tone: "bad", text: `✕ Won't post: ${bad} to fix` } : problems.length ? { tone: "warn", text: `⚠ Posts, ${problems.length} heads-up` } : { tone: "ok", text: "✓ Ready to post" }}
      finish={
        module
          ? { label: `✓ ${module.doneText}`, onClick: module.onDone, disabled: bad > 0, title: bad ? "Fix the red items first" : undefined }
          : { label: sending ? "Sending…" : `🚀 ${sendLabel}`, onClick: () => onSend?.(), disabled: sending || bad > 0, title: bad ? "Fix the red items first" : undefined }
      }
      onPreview={onPreview}
      previewClass={module?.previewClass ?? "lg:hidden"}
    />
  );
}

// The Buttons step: each button opens a website or runs an action when clicked.
type ClickKind = "link" | "give_role" | "remove_role" | "toggle_role" | "send_message" | "post_embed" | "add_currency";
const CLICKS: Array<{ id: ClickKind; name: string; about: string }> = [
  { id: "link", name: "🌐 Open a website", about: "Like your store or YouTube" },
  { id: "give_role", name: "➕ Give a role", about: "Adds the role to them" },
  { id: "remove_role", name: "➖ Take a role away", about: "Removes the role" },
  { id: "toggle_role", name: "🔁 Give or take a role", about: "Click on, click off" },
  { id: "send_message", name: "💬 Reply privately", about: "Only they see it" },
  { id: "post_embed", name: "🧩 Show a saved embed", about: "Only they see it" },
  { id: "add_currency", name: "🪙 Give coins", about: "From your economy" },
];
const BUTTON_COLORS: Array<{ id: "primary" | "secondary" | "success" | "danger"; name: string; bg: string }> = [
  { id: "primary", name: "Blurple", bg: "#5865F2" },
  { id: "secondary", name: "Grey", bg: "#4E5058" },
  { id: "success", name: "Green", bg: "#248046" },
  { id: "danger", name: "Red", bg: "#DA373C" },
];
const newId = () => `b${Math.random().toString(36).slice(2, 9)}`;

function GuidedButtons({ guildId, btns, setBtns }: { guildId: string; btns: EmbedCreatorButtonItem[]; setBtns: (next: EmbedCreatorButtonItem[]) => void }) {
  const [presets, setPresets] = useState<EmbedCreatorPresetRow[] | null>(null);
  const usesPresets = btns.some((b) => b.kind === "button" && b.action?.type === "post_embed");
  useEffect(() => {
    if (usesPresets && !presets) api.getEmbedCreatorPresets(guildId).then(setPresets).catch(() => setPresets([]));
  }, [guildId, usesPresets, presets]);

  const put = (i: number, next: EmbedCreatorButtonItem) => setBtns(btns.map((x, j) => (j === i ? next : x)));
  // Switching what a click does keeps the words and emoji.
  function pick(i: number, kind: ClickKind) {
    const b = btns[i];
    const base = { id: b.id, label: b.label, emoji: b.emoji };
    if (kind === "link") return put(i, { ...base, kind: "link", url: b.kind === "link" ? b.url : "" });
    const style = b.kind === "button" ? b.style : "primary";
    const old = b.kind === "button" ? b.action : undefined;
    // Keep the role when moving between the role choices.
    const roleId = old?.roleId && kind.endsWith("_role") ? old.roleId : undefined;
    put(i, { ...base, kind: "button", style, action: { type: kind, ephemeral: true, ...(roleId ? { roleId } : {}), ...(kind === "add_currency" ? { currencyAmount: 100 } : {}) } });
  }
  const setAction = (i: number, patch: Partial<EmbedActionConfig>) => {
    const b = btns[i];
    if (b.kind !== "button") return;
    put(i, { ...b, action: { type: "none", ephemeral: true, ...b.action, ...patch } });
  };

  return (
    <>
      {btns.map((b, i) => {
        const kind: ClickKind | "other" = b.kind === "link" ? "link" : CLICKS.some((c) => c.id === b.action?.type) ? (b.action!.type as ClickKind) : "other";
        const a = b.kind === "button" ? b.action : undefined;
        return (
          <div key={b.id} className="rounded-xl border border-white/10 bg-base-950/60 p-3 grid gap-3">
            <div className="flex items-center">
              <b className="flex-1 text-sm">Button {i + 1}</b>
              <button type="button" aria-label={`Remove button ${i + 1}`} onClick={() => setBtns(btns.filter((_, j) => j !== i))} className="w-8 h-8 rounded-lg text-slate-500 hover:text-rose-300">
                ✕
              </button>
            </div>
            <div>
              <label className={label}>Button text</label>
              <DiscordInput guildId={guildId} kind="button" required={!cleanButtonEmoji(b.emoji)} className={field} value={b.label} maxLength={80} placeholder="e.g. Join Clan FUBAR" onChange={(v) => put(i, { ...b, label: v })} />
            </div>
            <div className="max-w-xs">
              <span className={label}>Emoji (optional)</span>
              <EmojiPicker guildId={guildId} popover value={b.emoji ?? ""} onChange={(v) => put(i, { ...b, emoji: v })} placeholder="Pick an emoji…" />
            </div>

            <div>
              <span className={label}>When someone clicks it</span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {CLICKS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={kind === c.id}
                    onClick={() => pick(i, c.id)}
                    className={`rounded-xl border p-2.5 text-left grid gap-0.5 ${kind === c.id ? "border-neon-blue bg-neon-blue/10" : "border-white/10 bg-base-950 hover:border-white/25"}`}
                  >
                    <b className="text-sm">{c.name}</b>
                    <span className="text-xs text-slate-500">{c.about}</span>
                  </button>
                ))}
              </div>
              {kind === "other" && <p className="text-xs text-amber-300 mt-2">This button does something set in All options. Pick one above to change it.</p>}
            </div>

            {b.kind === "link" && (
              <div>
                <label className={label}>Link it opens</label>
                <DiscordInput guildId={guildId} kind="url" className={field} value={b.url} placeholder="https://…" onChange={(v) => put(i, { ...b, url: v })} />
              </div>
            )}
            {(kind === "give_role" || kind === "remove_role" || kind === "toggle_role") && (
              <div>
                <span className={label}>Which role</span>
                <RoleSelect guildId={guildId} value={a?.roleId ?? null} onChange={(id) => setAction(i, { roleId: id ?? undefined })} placeholder="Pick a role…" />
                <p className="text-xs text-slate-500 -mt-2">The bot&apos;s own role must be above this role in Server Settings › Roles, or Discord won&apos;t let it.</p>
              </div>
            )}
            {kind === "send_message" && (
              <div>
                <label className={label}>What the bot says back</label>
                <MentionTextarea guildId={guildId} kind="message" className={`${field} min-h-20`} value={a?.messageText ?? ""} maxLength={2000} placeholder="e.g. Thanks for joining! Check #pick-roles next." onChange={(v) => setAction(i, { messageText: v })} />
                <p className="text-xs text-slate-500 mt-1">Only the person who clicked sees it.</p>
              </div>
            )}
            {kind === "post_embed" && (
              <div>
                <label className={label} htmlFor={`preset-${b.id}`}>Saved embed to show</label>
                <select id={`preset-${b.id}`} className={field} value={a?.embedPresetId ?? ""} onChange={(ev) => setAction(i, { embedPresetId: ev.target.value || undefined })}>
                  <option value="">{presets ? "Pick a saved embed…" : "Loading…"}</option>
                  {(presets ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-slate-500 mt-1">Only the person who clicked sees it. Make saved embeds in the Embed Creator.</p>
              </div>
            )}
            {kind === "add_currency" && (
              <div>
                <label className={label} htmlFor={`coins-${b.id}`}>How many coins</label>
                <input id={`coins-${b.id}`} type="number" min={1} className={`${field} max-w-40`} value={a?.currencyAmount ?? ""} onChange={(ev) => setAction(i, { currencyAmount: Number(ev.target.value) })} />
              </div>
            )}

            <div>
              <span className={label}>Color</span>
              {b.kind === "link" ? (
                <p className="text-xs text-slate-500">Website buttons are always grey. That&apos;s a Discord rule.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {BUTTON_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={b.style === c.id}
                      onClick={() => put(i, { ...b, style: c.id })}
                      className={`h-9 px-3.5 rounded-lg text-sm font-semibold text-white border-2 ${b.style === c.id ? "border-white" : "border-transparent"}`}
                      style={{ background: c.bg }}
                    >
                      {c.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
      {btns.length < 5 && (
        <button type="button" onClick={() => setBtns([...btns, { id: newId(), kind: "link", label: "", url: "" }])} className="justify-self-start text-sm font-bold text-neon-blue">
          ＋ Add a button
        </button>
      )}
      {!btns.length && <p className="text-xs text-slate-500">No buttons. That&apos;s fine, this step is optional.</p>}
    </>
  );
}

function ProblemBox({ tone, title, problems, go }: { tone: "ok" | "warn" | "bad"; title: string; problems: Problem[]; go: (step: string) => void }) {
  const box = tone === "bad" ? "border-rose-500/40 bg-rose-500/10 text-rose-300" : tone === "warn" ? "border-amber-400/30 bg-amber-400/10 text-amber-300" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
  return (
    <div className={`rounded-xl border p-3 grid gap-1.5 text-sm ${box}`}>
      <b>{title}</b>
      {problems.map((p) => (
        <div key={p.text} className="flex items-center gap-2 text-xs">
          <span className="flex-1">
            {p.level === "bad" ? "✕" : "⚠"} {p.text}
          </span>
          <button type="button" onClick={() => go(p.step)} className="font-bold underline shrink-0">
            Fix ›
          </button>
        </div>
      ))}
    </div>
  );
}

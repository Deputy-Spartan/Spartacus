"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { NeonCard } from "../ui/NeonCard";
import { SaveStatus } from "../ui/SaveStatus";
import { DiscordButton, DiscordButtonRow } from "../ui/DiscordPreview";
import { MessageDesigner, TokenChips, toCreatorState, withTokens, type DesignedMessage } from "./MessageDesigner";
import { SavedEmbedPicker } from "./SavedEmbedPicker";
import { EmbedCreatorPreview } from "./EmbedCreatorPreview";
import { DiscordLimitsCard } from "./DiscordLimitsCard";
import { GuidedEmbed } from "./GuidedEmbed";
import { PreviewSheet } from "../ui/StepFlow";
import { checkDiscordLimits } from "../../lib/discordLimits";
import { useAutoSave } from "../../lib/useAutoSave";
import { api, type EmbedCreatorEmbed } from "../../lib/api";

// The one message box every module uses for a message it posts.
//
// A switch at the top picks how the message is made:
// - Build here: the full Embed Creator editor (MessageDesigner), made just for
//   this module, with its own placeholders. What's built is saved as this
//   module's own saved embed (kept out of the library, keyed by `ownerKey`),
//   and the module's savedEmbedId points at it.
// - Use a saved embed: hides the editor; pick any embed from the library.
//
// Either way the module posts through the bot's one saved-embed renderer, so
// a change to the editor or the renderer reaches every module at once.
// Switching back and forth never loses what was built.
//
// Modules that keep their own copy of the message (Honeypot, daily posts,
// announcements) pass `inline` instead, and save it with the rest of the page.

export interface ModuleMessageProps {
  guildId: string;
  // Heading and when it posts, e.g. "Welcome message" / "Posted when someone joins."
  title: string;
  description?: string;
  // Unique per message: "welcome:join", "ticketPanel:<id>".
  ownerKey: string;
  savedEmbedId: string | null;
  onSavedEmbedChange: (id: string | null) => void;
  // How the message looks before anything is built here (today's settings, or the module's default).
  seed: () => DesignedMessage;
  tokens?: Array<{ token: string; description: string }>;
  // Example values for the preview, e.g. {"{user}": "@NewMember"}.
  tokenValues?: Record<string, string>;
  // Buttons the module adds under the message itself (Verify, I Agree…).
  // Objects show the emoji as a real emoji and go 5 to a row, like Discord.
  moduleButtons?: Array<string | ModuleButton>;
  // How many rows of its own buttons the module adds (defaults to 1 when moduleButtons is set).
  reservedRows?: number;
  note?: string;
  // Panels that only post the embeds (with the module's own buttons under them).
  embedsOnly?: boolean;
  inline?: { value: DesignedMessage; onChange: (next: DesignedMessage) => void };
  // Short replies: adds a "Plain text" choice that shows this (the reply's
  // text box). Plain text means no embed (savedEmbedId null).
  plain?: React.ReactNode;
  // A smaller heading and a one-column layout, for use inside a settings card.
  compact?: boolean;
  children?: React.ReactNode;
}

type Mode = "plain" | "build" | "saved";
export const MESSAGE_MODES: Record<Mode, string> = { plain: "💬 Plain text", build: "🎨 Build here", saved: "🗂️ Use a saved embed" };
const pick = (d: Partial<DesignedMessage> | undefined): DesignedMessage => ({ content: d?.content ?? "", embeds: d?.embeds ?? [], components: d?.components ?? [] });

let seq = 0;
const id = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}`;

// A starting design from a module's simple settings (what it posted before
// anything was built here), so switching to the new editor changes nothing.
export function designFrom(opts: {
  content?: string | null;
  title?: string | null;
  description?: string | null;
  color?: string | null;
  footer?: string | null;
  imageUrl?: string | null;
  thumbnailUrl?: string | null;
  // The old "more embed options" block: author, images, footer icon, timestamp, fields.
  extra?: Partial<Omit<EmbedCreatorEmbed, "id" | "fields">> & { fields?: Array<{ name: string; value: string; inline?: boolean }> } | null;
  // Old link buttons.
  links?: Array<{ label: string; url: string }> | null;
}): DesignedMessage {
  const { fields, ...extra } = opts.extra ?? {};
  const embed: EmbedCreatorEmbed = { id: id("e"), color: opts.color || "#7B99BC", ...extra, fields: (fields ?? []).map((f) => ({ name: f.name, value: f.value, inline: !!f.inline })) };
  if (opts.title) embed.title = opts.title;
  if (opts.description) embed.description = opts.description;
  if (opts.footer) embed.footerText = opts.footer;
  if (opts.imageUrl) embed.imageUrl = opts.imageUrl;
  if (opts.thumbnailUrl && !embed.thumbnailUrl) embed.thumbnailUrl = opts.thumbnailUrl;
  const hasEmbed = !!(embed.title || embed.description || embed.footerText || embed.imageUrl || embed.thumbnailUrl || embed.authorName || embed.fields.length);
  const links = (opts.links ?? []).filter((b) => b?.url);
  const components: DesignedMessage["components"] = links.length
    ? [{ id: id("r"), type: "buttons", items: links.slice(0, 5).map((b) => ({ id: id("b"), kind: "link", label: b.label || "Link", url: b.url })) }]
    : [];
  return { content: opts.content ?? "", embeds: hasEmbed ? [embed] : [], components };
}

export interface ModuleButton {
  label?: string;
  emoji?: string | null;
  style?: "primary" | "secondary" | "success" | "danger" | "link";
}

export function ModuleMessage(props: ModuleMessageProps) {
  const { guildId, title, description, ownerKey, savedEmbedId, onSavedEmbedChange, seed, tokens, tokenValues, moduleButtons, reservedRows, note, embedsOnly, inline, plain, compact, children } = props;
  const canPlain = plain !== undefined;
  const [loaded, setLoaded] = useState(!!inline);
  const [mode, setMode] = useState<Mode>(canPlain && !savedEmbedId ? "plain" : inline && savedEmbedId ? "saved" : "build");
  const [ownId, setOwnId] = useState<string | null>(null);
  const [draft, setDraft] = useState<DesignedMessage | null>(null);
  const [libraryData, setLibraryData] = useState<DesignedMessage | null>(null);
  const [libraryMissing, setLibraryMissing] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  // Step by step (like the Embed Creator) or every option at once.
  const [guided, setGuided] = useState(true);
  const [sheet, setSheet] = useState(false);
  const seedRef = useRef(seed);
  seedRef.current = seed;
  const savedRef = useRef(savedEmbedId);
  savedRef.current = savedEmbedId;

  // Find this module's own embed and what it points at now.
  useEffect(() => {
    if (inline) return;
    let live = true;
    setLoaded(false);
    api
      .getModuleEmbed(guildId, ownerKey, savedRef.current)
      .then(({ own, current }) => {
        if (!live) return;
        setOwnId(own?.id ?? null);
        setDraft(own ? pick(own.data) : seedRef.current());
        setMode(canPlain && !savedRef.current ? "plain" : savedRef.current && current && !current.ownerKey ? "saved" : savedRef.current && !current ? "saved" : "build");
        setLoaded(true);
      })
      .catch(() => {
        if (!live) return;
        setDraft(seedRef.current());
        setLoaded(true);
      });
    return () => {
      live = false;
    };
  }, [guildId, ownerKey, inline]);

  // The library embed being used, for the preview.
  const libraryId = mode === "saved" && savedEmbedId && savedEmbedId !== ownId ? savedEmbedId : null;
  useEffect(() => {
    setLibraryData(null);
    setLibraryMissing(false);
    if (!libraryId) return;
    api
      .getEmbedCreatorPreset(guildId, libraryId)
      .then((p) => setLibraryData(pick(p.data)))
      .catch(() => setLibraryMissing(true));
  }, [guildId, libraryId]);

  const value = inline ? inline.value : draft;
  const setValue = (next: DesignedMessage) => (inline ? inline.onChange(next) : setDraft(next));
  // The step-by-step editor works on the Embed Creator's state shape.
  const valueRef = useRef(value);
  valueRef.current = value;
  const setGuidedState = (fn: (s: ReturnType<typeof toCreatorState>) => ReturnType<typeof toCreatorState>) => {
    if (!valueRef.current) return;
    const next = pick(fn(toCreatorState(valueRef.current)));
    valueRef.current = next;
    setValue(next);
  };

  // Build here saves by itself a moment after each change.
  const status = useAutoSave(inline || !loaded ? null : draft, async () => {
    if (!draft) return;
    const row = await api.saveModuleEmbed(guildId, ownerKey, draft, ownId ?? undefined);
    setOwnId(row.id);
    if (savedRef.current !== row.id) onSavedEmbedChange(row.id);
  }, 900, ownerKey);

  async function choose(next: Mode) {
    if (next === mode) return;
    setMode(next);
    // Plain text sends the reply's text box, with no embed.
    if (next === "plain") return onSavedEmbedChange(null);
    if (next !== "build") return;
    // Build here posts what's built here again (or the module's own settings if nothing's been built yet).
    if (inline || ownId || !canPlain) return onSavedEmbedChange(inline ? null : ownId);
    // A reply that was plain text: start the embed from its text and use it straight away.
    const fresh = seedRef.current();
    setDraft(fresh);
    try {
      const row = await api.saveModuleEmbed(guildId, ownerKey, fresh);
      setOwnId(row.id);
      onSavedEmbedChange(row.id);
    } catch {
      setFlash("Couldn't start the embed. Try again.");
    }
  }

  const shown = mode === "build" ? value : libraryData;
  const state = useMemo(() => (shown ? toCreatorState(embedsOnly ? { ...shown, content: "", components: [] } : shown) : null), [shown, embedsOnly]);
  // The module adds its own button row(s) under the message, and Discord allows 5 rows in all.
  const reserved = reservedRows ?? (moduleButtons?.length ? 1 : 0);
  const limits = useMemo(() => {
    if (mode !== "build" || !state) return null;
    const report = checkDiscordLimits(state);
    const rows = state.components.filter((r) => r.type).length;
    if (reserved && rows + reserved > 5) {
      report.issues.push({ level: "error", message: `This module adds ${reserved} row${reserved > 1 ? "s" : ""} of its own buttons, so you can use ${5 - reserved} at most. You have ${rows}.` });
      report.hasErrors = true;
    }
    return report;
  }, [mode, state, reserved]);

  async function toLibrary() {
    if (!value) return;
    try {
      const row = await api.copyModuleEmbedToLibrary(guildId, title, value);
      setFlash(`Saved to your library as “${row.name}”. Any module can use it now.`);
    } catch {
      setFlash("Couldn't save it to the library. Try again.");
    }
    setTimeout(() => setFlash(null), 5000);
  }

  // A plain string is the old way: the first button blue, the rest grey, all in one row.
  const buttons: ModuleButton[] = (moduleButtons ?? []).map((b, i) => (typeof b === "string" ? { label: b, style: i === 0 ? "primary" : "secondary" } : b));
  const rows = Array.from({ length: Math.ceil(buttons.length / 5) }, (_, r) => buttons.slice(r * 5, r * 5 + 5));
  const extra = buttons.length ? (
    <div className="mt-2 grid gap-2">
      {(typeof moduleButtons?.[0] === "string" ? [buttons] : rows).map((row, r) => (
        <DiscordButtonRow key={r}>
          {row.map((b, i) => (
            <DiscordButton key={`${r}-${i}`} label={b.label} emoji={b.emoji} style={b.style ?? "secondary"} />
          ))}
        </DiscordButtonRow>
      ))}
    </div>
  ) : undefined;

  const saveCard = (
    <NeonCard>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" onClick={() => void toLibrary()} className="text-xs font-semibold text-neon-blue hover:underline">
          Save this to my library
        </button>
        {!inline && <SaveStatus status={status} />}
        {children}
      </div>
      {flash && <p className="text-xs text-slate-400 mt-2">{flash}</p>}
      {!inline && <p className="text-xs text-slate-600 mt-2">Changes save by themselves.</p>}
    </NeonCard>
  );

  const tab = (m: Mode, label: string) => (
    <button type="button" aria-pressed={mode === m} onClick={() => choose(m)} className={`sp-metal rounded-lg font-semibold ${compact ? "flex-1 sm:flex-none px-2.5 py-1.5 text-xs" : "px-3.5 py-2 text-sm"} ${mode === m ? "is-active" : ""}`}>
      {label}
    </button>
  );

  return (
    <section className={compact ? "" : "mb-6"} aria-label={title}>
      <div className={`flex flex-wrap items-end justify-between gap-2 ${compact ? "mb-2" : "mb-3"}`}>
        <div className="min-w-0">
          <p className={compact ? "text-xs uppercase tracking-wide text-slate-400" : "font-semibold"}>{title}</p>
          {description && <p className="text-xs text-slate-500">{description}</p>}
        </div>
        <div className={`flex flex-wrap gap-1.5 p-1 rounded-xl border border-white/10 bg-base-950/60 ${compact ? "w-full sm:w-auto" : ""}`} role="group" aria-label={`How to make the ${title.toLowerCase()}`}>
          {canPlain && tab("plain", MESSAGE_MODES.plain)}
          {tab("build", MESSAGE_MODES.build)}
          {tab("saved", MESSAGE_MODES.saved)}
        </div>
      </div>

      {mode === "plain" ? (
        <div className="min-w-0">
          {plain}
          {flash && <p className="text-xs text-rose-400 mt-2">{flash}</p>}
        </div>
      ) : !loaded || !value ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : (
        <div className={`grid grid-cols-1 gap-5 items-start ${compact ? "" : "xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,1fr)]"}`}>
          <div className="min-w-0">
            {mode === "build" ? (
              <>
                {tokens && tokens.length > 0 && <TokenChips tokens={tokens} note={note} />}
                <div className="flex gap-1 rounded-xl bg-base-950 p-1 mb-4 max-w-md" role="group" aria-label="How to build it">
                  {(
                    [
                      [true, "🪜 Step by step"],
                      [false, "🧰 All options"],
                    ] as const
                  ).map(([g, name]) => (
                    <button key={name} type="button" aria-pressed={guided === g} onClick={() => setGuided(g)} className={`flex-1 rounded-lg py-2 text-sm font-semibold ${guided === g ? "bg-base-800 text-white" : "text-slate-500 hover:text-slate-300"}`}>
                      {name}
                    </button>
                  ))}
                </div>
                {guided && value.embeds.length > 1 && <p className="mb-3 text-xs text-amber-300">This message has {value.embeds.length} embeds. Step by step edits the first one. Use All options for the others.</p>}
                {guided && state && limits ? (
                  <GuidedEmbed
                    guildId={guildId}
                    state={state}
                    setState={setGuidedState}
                    limits={limits}
                    onPreview={() => setSheet(true)}
                    module={{
                      onDefault: () => setValue(seedRef.current()),
                      embedsOnly,
                      doneBody: saveCard,
                      doneText: "Done",
                      onDone: () => {
                        setFlash(inline ? "Looks good. Save the page to keep it." : "All set. It's saved and the module will post it.");
                        setTimeout(() => setFlash(null), 5000);
                      },
                      previewClass: compact ? "" : "xl:hidden",
                    }}
                  />
                ) : (
                  <MessageDesigner
                    guildId={guildId}
                    value={value}
                    onChange={setValue}
                    savedEmbedId={null}
                    onSavedEmbedChange={() => undefined}
                    onReset={() => setValue(seedRef.current())}
                    hideSavedPicker
                    embedsOnly={embedsOnly}
                  >
                    {saveCard}
                  </MessageDesigner>
                )}
                <PreviewSheet open={sheet} onClose={() => setSheet(false)}>
                  {state && <EmbedCreatorPreview guildId={guildId} state={tokenValues ? withTokens(state, tokenValues) : state} extra={extra} />}
                </PreviewSheet>
              </>
            ) : (
              <NeonCard>
                <SavedEmbedPicker
                  guildId={guildId}
                  value={libraryId}
                  onChange={(next) => onSavedEmbedChange(next ?? (inline || canPlain ? null : ownId))}
                  bare
                  noneLabel="Pick one…"
                />
                <p className="text-xs text-slate-500 mt-3">
                  The editor is hidden while this is on. {tokens?.length ? `Placeholders like ${tokens[0].token} still work inside a saved embed. ` : ""}
                  {moduleButtons?.length ? "This module's own buttons are still added under it. " : ""}
                  {!libraryId && (canPlain ? "Until you pick one, the plain text is sent." : "Until you pick one, the message you built keeps posting.")}
                </p>
                {libraryMissing && <p className="text-xs text-rose-400 mt-2">That saved embed was deleted. Pick another one.</p>}
                <p className="text-xs text-slate-600 mt-3 pt-3 border-t border-dashed border-white/10">Your built message is kept. Switch back to Build here any time.</p>
                {children && <div className="mt-3">{children}</div>}
              </NeonCard>
            )}
          </div>

          <div className={`min-w-0 space-y-4 ${compact ? "" : "xl:sticky xl:top-4"}`}>
            <NeonCard>
              <p className="font-medium mb-3">Preview in Discord</p>
              {state ? (
                <EmbedCreatorPreview guildId={guildId} state={tokenValues ? withTokens(state, tokenValues) : state} extra={extra} />
              ) : (
                <p className="text-xs text-slate-600 text-center py-8">Pick a saved embed to see it here.</p>
              )}
            </NeonCard>
            {limits && <DiscordLimitsCard report={limits} />}
          </div>
        </div>
      )}
    </section>
  );
}

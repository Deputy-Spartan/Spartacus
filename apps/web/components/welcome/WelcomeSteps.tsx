"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, type EmbedCreatorEmbed, type WelcomeConfig, type WelcomeGreetingRow } from "../../lib/api";
import { useAutoSave, type AutoSaveStatus } from "../../lib/useAutoSave";
import { ChannelSelect } from "../ui/ChannelSelect";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { DiscordTextarea } from "../ui/DiscordTextBox";
import { PickPictureButton, UploadPictureButton } from "../ui/ImageUrlField";
import { StepFlow, PreviewSheet, type FlowStep, type StepTone } from "../ui/StepFlow";
import { DiscordButton, DiscordButtonRow } from "../ui/DiscordPreview";
import { EmbedCreatorPreview } from "../embedCreator/EmbedCreatorPreview";
import { MessageDesigner, toCreatorState, withTokens, type DesignedMessage } from "../embedCreator/MessageDesigner";
import { designFrom } from "../embedCreator/ModuleMessage";

// Welcome & Leave as one guided setup: channels, words, then a template and
// an on/off switch for every part of each message's embed, then a test.
// Each message is the module's own embed (welcome:join / welcome:leave),
// saved by itself and posted through the bot's one embed renderer.

type Kind = "join" | "leave";
const OWNER_KEY: Record<Kind, string> = { join: "welcome:join", leave: "welcome:leave" };
const AVATAR = "https://cdn.discordapp.com/embed/avatars/0.png";
const SERVER_ICON = "https://cdn.discordapp.com/embed/avatars/1.png";
const COLORS = ["#5865F2", "#FF7A1A", "#36D399", "#E1306C", "#FFB547", "#9146FF", "#7B99BC", "#4B5563"];
const WAVE_DEFAULT = "👋 Wave to say hi!";

const label = "text-[11px] uppercase tracking-wider text-slate-500 font-semibold block mb-1.5";
const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";

const uid = (p: string) => `${p}${Math.random().toString(36).slice(2, 9)}`;
const embed = (p: Partial<EmbedCreatorEmbed>): EmbedCreatorEmbed => ({ id: uid("e"), color: "#5865F2", description: "{message}", fields: [], ...p });
const asMessage = (e: EmbedCreatorEmbed | null): DesignedMessage => (e ? { content: "", embeds: [e], components: [] } : { content: "{message}", embeds: [], components: [] });
const clean = (d: DesignedMessage): DesignedMessage => {
  const s = toCreatorState(d);
  return { content: s.content, embeds: s.embeds, components: s.components };
};

interface Template {
  id: string;
  name: string;
  about: string;
  make: () => DesignedMessage;
  wave?: string | null; // join only: the wave button it starts with
}

const TEMPLATES: Record<Kind, Template[]> = {
  join: [
    { id: "card", name: "🪪 Player card", about: "Their picture, a title and the time", make: () => asMessage(embed({ title: "👋 Welcome to the squad!", color: "#FF7A1A", thumbnailUrl: "{avatar}", footerText: "Member #{count}", timestamp: true })), wave: null },
    { id: "banner", name: "🖼️ Big banner", about: "A big picture under it", make: () => asMessage(embed({ title: "Welcome in!", authorName: "{server}", authorIconUrl: "{server_icon}", imageUrl: "" })), wave: null },
    { id: "hype", name: "🔥 Hype", about: "Loud, with a wave button", make: () => asMessage(embed({ title: "🔥 NEW RECRUIT INCOMING", color: "#E1306C", thumbnailUrl: "{avatar}" })), wave: "📣 Hype them up" },
    { id: "simple", name: "💬 Just text", about: "No embed box", make: () => asMessage(null), wave: null },
    { id: "blank", name: "⬜ Blank", about: "Start from nothing", make: () => asMessage(embed({})), wave: null },
  ],
  leave: [
    { id: "simple", name: "💬 Just text", about: "No embed box", make: () => asMessage(null) },
    { id: "card", name: "🪪 Small card", about: "Their picture and the time", make: () => asMessage(embed({ color: "#7B99BC", thumbnailUrl: "{avatar}", timestamp: true })) },
    { id: "sad", name: "😢 Sad", about: "A title and a gray card", make: () => asMessage(embed({ title: "😢 Someone left", color: "#4B5563" })) },
    { id: "blank", name: "⬜ Blank", about: "Start from nothing", make: () => asMessage(embed({})) },
  ],
};

// Every part of the embed that can be switched on or off.
type PartKey = "title" | "description" | "author" | "thumbnailUrl" | "imageUrl" | "footerText" | "timestamp";
const PARTS: Array<{ key: PartKey; name: string; about: string; on: Partial<EmbedCreatorEmbed>; off: Partial<EmbedCreatorEmbed>; has: (e: EmbedCreatorEmbed) => boolean }> = [
  { key: "title", name: "🏷️ Title", about: "The bold line at the top", on: { title: "👋 Welcome!" }, off: { title: undefined }, has: (e) => typeof e.title === "string" },
  { key: "description", name: "📝 Your words", about: "The words from the Words step", on: { description: "{message}" }, off: { description: undefined }, has: (e) => typeof e.description === "string" },
  { key: "author", name: "🏠 Server name & icon", about: "A small line above the title", on: { authorName: "{server}", authorIconUrl: "{server_icon}" }, off: { authorName: undefined, authorIconUrl: undefined }, has: (e) => !!e.authorName },
  { key: "thumbnailUrl", name: "🙂 Their profile picture", about: "Small picture, top right", on: { thumbnailUrl: "{avatar}" }, off: { thumbnailUrl: undefined }, has: (e) => !!e.thumbnailUrl },
  { key: "imageUrl", name: "🖼️ Banner picture", about: "A big picture at the bottom", on: { imageUrl: "" }, off: { imageUrl: undefined }, has: (e) => typeof e.imageUrl === "string" },
  { key: "footerText", name: "🔻 Footer", about: "Small text at the very bottom", on: { footerText: "Member #{count}" }, off: { footerText: undefined }, has: (e) => typeof e.footerText === "string" },
  { key: "timestamp", name: "🕒 Time", about: "When it happened, next to the footer", on: { timestamp: true }, off: { timestamp: false }, has: (e) => !!e.timestamp },
];

// What tapping a wave button does. byDefault matches the database defaults.
type WaveKey = "wavePost" | "waveCount" | "waveDm" | "waveReact";
const WAVE_ACTIONS: Array<{ key: WaveKey; name: string; about: string; byDefault: boolean }> = [
  { key: "wavePost", name: "📣 Post a wave in the channel", about: "Everyone sees who waved, with a wave sticker", byDefault: false },
  { key: "waveCount", name: "🔢 Count waves on the button", about: "The button shows how many waved, and the post lists who", byDefault: true },
  { key: "waveDm", name: "✉️ DM the new member", about: "They get a private message saying who waved", byDefault: true },
  { key: "waveReact", name: "👋 Add a reaction", about: "The bot adds a 👋 reaction to the welcome post", byDefault: false },
];

const TOKEN_BUTTONS = [
  { token: "{user}", name: "👤 Their name" },
  { token: "{server}", name: "🏠 Server name" },
  { token: "{count}", name: "🔢 Member count" },
];

function emptyEmbed(e: EmbedCreatorEmbed): boolean {
  return !e.title?.trim() && !e.description?.trim() && !e.authorName && !e.thumbnailUrl && !e.imageUrl?.trim() && !e.footerText?.trim() && !e.fields.length;
}

// One message's own embed: loaded once, saved a moment after each change.
function useOwnMessage(guildId: string, kind: Kind, config: WelcomeConfig | null, setConfig: React.Dispatch<React.SetStateAction<WelcomeConfig | null>>) {
  const [design, setDesign] = useState<DesignedMessage | null>(null);
  const ownId = useRef<string | undefined>(undefined);
  const started = useRef(false);
  const savedKey = kind === "join" ? "savedEmbedId" : "goodbyeSavedEmbedId";

  useEffect(() => {
    if (!config || started.current) return;
    started.current = true;
    const current = config[savedKey] ?? null;
    // What posts today: the embed it points at, else what the old settings looked like.
    const legacy = () =>
      kind === "join" && config.embedEnabled
        ? designFrom({ title: config.embedTitle, description: "{message}", color: config.embedColor, extra: config.embedExtra, thumbnailUrl: "{avatar}", links: config.buttons })
        : designFrom({ content: "{message}", links: kind === "join" ? config.buttons : [] });
    api
      .getModuleEmbed(guildId, OWNER_KEY[kind], current)
      .then(({ own, current: cur }) => {
        ownId.current = own?.id;
        const data = cur?.data ?? own?.data;
        setDesign(clean(data ? { content: data.content ?? "", embeds: data.embeds ?? [], components: data.components ?? [] } : legacy()));
      })
      .catch(() => setDesign(clean(legacy())));
  }, [config, guildId, kind, savedKey]);

  const status = useAutoSave(design, async () => {
    if (!design) return;
    const row = await api.saveModuleEmbed(guildId, OWNER_KEY[kind], design, ownId.current);
    ownId.current = row.id;
    setConfig((c) => (c && c[savedKey] !== row.id ? { ...c, [savedKey]: row.id } : c));
  }, 900, OWNER_KEY[kind]);

  return { design, setDesign, status };
}

export function WelcomeSteps({ guildId }: { guildId: string }) {
  const [config, setConfig] = useState<WelcomeConfig | null>(null);
  const [greetings, setGreetings] = useState<WelcomeGreetingRow[]>([]);
  const [step, setStep] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [test, setTest] = useState<{ kind: "welcome" | "goodbye"; state: "sending" | "sent" | "error"; message?: string } | null>(null);
  const [tpl, setTpl] = useState<Record<Kind, string | null>>({ join: null, leave: null });
  const [allOptions, setAllOptions] = useState<Record<Kind, boolean>>({ join: false, leave: false });
  // What a part held before it was switched off, so switching it back on brings it back.
  const memo = useRef<Record<Kind, Partial<EmbedCreatorEmbed> & { embed?: EmbedCreatorEmbed; wave?: string }>>({ join: {}, leave: {} });
  const joinText = useRef<HTMLTextAreaElement>(null);
  const leaveText = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    api.getWelcome(guildId).then(setConfig);
    api.getWelcomeGreetings(guildId).then(setGreetings).catch(() => null);
  }, [guildId]);

  const configStatus = useAutoSave(config, async () => {
    if (!config) return;
    await api.setWelcome(guildId, config);
  });
  const join = useOwnMessage(guildId, "join", config, setConfig);
  const leave = useOwnMessage(guildId, "leave", config, setConfig);
  const msgs = { join, leave };

  const patch = (p: Partial<WelcomeConfig>) => setConfig((c) => (c ? { ...c, ...p } : c));
  const leaveOn = config?.leaveEnabled !== false;
  const mixing = greetings.some((g) => g.enabled);

  // Token values for the preview.
  const tokens = useMemo(() => {
    const words = (t: string, user: string) => t.split("{user}").join(user).split("{server}").join("Your Server").split("{count}").join("1,284");
    const sample = mixing ? greetings.find((g) => g.enabled)?.text ?? config?.welcomeText ?? "" : config?.welcomeText ?? "";
    return {
      join: { "{user}": "<@0>", "{server}": "Your Server", "{count}": "1,284", "{avatar}": AVATAR, "{server_icon}": SERVER_ICON, "{message}": words(sample, "<@0>") },
      leave: { "{user}": "Draven", "{server}": "Your Server", "{count}": "1,283", "{avatar}": AVATAR, "{server_icon}": SERVER_ICON, "{message}": words(config?.goodbyeText ?? "", "Draven") },
    };
  }, [config?.welcomeText, config?.goodbyeText, greetings, mixing]);

  if (!config || !join.design || !leave.design) return <p className="text-slate-400">Loading…</p>;

  const firstEmbed = (k: Kind) => msgs[k].design!.embeds[0] as EmbedCreatorEmbed | undefined;
  const setEmbed = (k: Kind, p: Partial<EmbedCreatorEmbed>) => {
    const d = msgs[k].design!;
    if (!d.embeds.length) return;
    msgs[k].setDesign({ ...d, embeds: d.embeds.map((e, i) => (i === 0 ? { ...e, ...p } : e)) });
  };
  const setBox = (k: Kind, on: boolean) => {
    const d = msgs[k].design!;
    if (on) msgs[k].setDesign({ ...d, content: "", embeds: [memo.current[k].embed ?? embed({})] });
    else {
      if (d.embeds[0]) memo.current[k].embed = d.embeds[0];
      msgs[k].setDesign({ ...d, content: "{message}", embeds: [] });
    }
  };
  const setPart = (k: Kind, part: (typeof PARTS)[number], on: boolean) => {
    const e = firstEmbed(k);
    if (!e) return;
    if (on) {
      const back = Object.fromEntries(Object.keys(part.on).map((key) => [key, (memo.current[k] as Record<string, unknown>)[key] ?? (part.on as Record<string, unknown>)[key]]));
      setEmbed(k, back);
    } else {
      for (const key of Object.keys(part.on)) (memo.current[k] as Record<string, unknown>)[key] = (e as unknown as Record<string, unknown>)[key];
      setEmbed(k, part.off);
    }
  };
  const applyTemplate = (k: Kind, t: Template) => {
    setTpl((x) => ({ ...x, [k]: t.id }));
    memo.current[k] = {};
    msgs[k].setDesign(t.make());
    if (k === "join") patch({ waveLabel: t.wave ?? null });
  };

  function insert(ref: React.RefObject<HTMLTextAreaElement>, key: "welcomeText" | "goodbyeText", token: string) {
    const el = ref.current;
    const text = config![key] ?? "";
    const a = el?.selectionStart ?? text.length;
    const b = el?.selectionEnd ?? text.length;
    patch({ [key]: text.slice(0, a) + token + text.slice(b) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(a + token.length, a + token.length);
    });
  }

  async function setMixing(on: boolean) {
    let rows = greetings;
    if (on && rows.length === 0) {
      rows = await Promise.all([
        api.addWelcomeGreeting(guildId, { text: "{user} just landed in {server}. Make some noise!", buttonLabel: "📣 Hype them up" }),
        api.addWelcomeGreeting(guildId, { text: "A wild {user} appeared in {server}!", buttonLabel: "⚔️ Challenge them" }),
      ]);
    }
    const next = rows.map((g) => ({ ...g, enabled: on }));
    setGreetings(next);
    await Promise.all(next.map((g) => api.updateWelcomeGreeting(guildId, g.id, { enabled: on }))).catch(() => null);
  }
  async function saveGreeting(g: WelcomeGreetingRow, p: Partial<WelcomeGreetingRow>) {
    await api.updateWelcomeGreeting(guildId, g.id, p).catch(() => null);
  }
  async function addGreeting() {
    const row = await api.addWelcomeGreeting(guildId, { text: "Welcome to {server}, {user}! 🎉", buttonLabel: WAVE_DEFAULT, enabled: true });
    setGreetings((g) => [...g, { ...row, enabled: true }]);
  }
  async function removeGreeting(g: WelcomeGreetingRow) {
    await api.deleteWelcomeGreeting(guildId, g.id).catch(() => null);
    setGreetings((rows) => rows.filter((r) => r.id !== g.id));
  }

  async function sendTest(kind: "welcome" | "goodbye") {
    setTest({ kind, state: "sending" });
    try {
      await api.setWelcome(guildId, config!);
      await api.sendWelcomeTest(guildId, kind);
      setTest({ kind, state: "sent" });
    } catch (e) {
      setTest({ kind, state: "error", message: e instanceof Error ? e.message : "Failed to send." });
    }
    setTimeout(() => setTest(null), 5000);
  }

  const wordsBox = (k: Kind) => {
    const key = k === "join" ? "welcomeText" : "goodbyeText";
    const ref = k === "join" ? joinText : leaveText;
    return (
      <div>
        <label className={label}>{k === "join" ? "Welcome words" : "Leave words"}</label>
        <DiscordTextarea guildId={guildId} kind="description" placeholders rows={k === "join" ? 4 : 2} textareaRef={ref} className={field} value={config[key]} onChange={(v) => patch({ [key]: v })} />
        <div className="flex flex-wrap gap-1.5 mt-2">
          {TOKEN_BUTTONS.map((t) => (
            <button key={t.token} type="button" onClick={() => insert(ref, key, t.token)} className="rounded-lg border border-white/10 bg-base-800 px-2.5 py-1.5 text-xs font-semibold hover:border-neon-blue/40">
              {t.name}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const templates = (k: Kind) => (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {TEMPLATES[k].map((t) => (
          <button key={t.id} type="button" aria-pressed={tpl[k] === t.id} onClick={() => applyTemplate(k, t)} className={`rounded-xl border p-3 text-left grid gap-0.5 ${tpl[k] === t.id ? "border-neon-blue bg-neon-blue/10" : "border-white/10 bg-base-950 hover:border-white/25"}`}>
            <b className="text-sm">{t.name}</b>
            <span className="text-xs text-slate-500">{t.about}</span>
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-500">Already happy with it? Skip this step to keep what you have.</p>
    </>
  );

  const switchRow = (title: string, about: string, on: boolean, onChange: (v: boolean) => void, children?: React.ReactNode) => (
    <div className={`rounded-xl border px-3 py-2.5 grid gap-2 ${on ? "border-neon-blue/30 bg-neon-blue/5" : "border-white/10"}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          <p className="text-xs text-slate-500">{about}</p>
        </div>
        <ToggleSwitch enabled={on} onChange={onChange} label={title} />
      </div>
      {on && children}
    </div>
  );

  const builder = (k: Kind) => {
    const d = msgs[k].design!;
    const e = firstEmbed(k);
    return (
      <>
        {switchRow("📦 Put it in an embed box", "Off sends your words as a normal message.", !!e, (v) => setBox(k, v))}
        {e && (
          <>
            <div>
              <span className={label}>Side color</span>
              <div className="flex flex-wrap items-center gap-2">
                {COLORS.map((c) => (
                  <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={(e.color ?? "").toUpperCase() === c} onClick={() => setEmbed(k, { color: c })} className={`w-8 h-8 rounded-full border-2 ${(e.color ?? "").toUpperCase() === c ? "border-white" : "border-transparent"} ring-1 ring-black/30`} style={{ background: c }} />
                ))}
                <input type="color" aria-label="Pick any color" value={(e.color || "#5865F2").slice(0, 7)} onChange={(ev) => setEmbed(k, { color: ev.target.value.toUpperCase() })} className="w-9 h-9 rounded-md bg-transparent border border-white/10 cursor-pointer" />
              </div>
            </div>
            <div className="grid gap-2">
              {PARTS.map((p) =>
                switchRow(p.name, p.about, p.has(e), (v) => setPart(k, p, v), (
                  <>
                    {p.key === "title" && <input className={field} value={e.title ?? ""} maxLength={256} placeholder="👋 Welcome!" onChange={(ev) => setEmbed(k, { title: ev.target.value })} />}
                    {p.key === "footerText" && <input className={field} value={e.footerText ?? ""} maxLength={2048} placeholder="Member #{count}" onChange={(ev) => setEmbed(k, { footerText: ev.target.value })} />}
                    {p.key === "imageUrl" && (
                      <div className="flex flex-wrap gap-1.5">
                        <input className={`${field} flex-1`} value={e.imageUrl ?? ""} placeholder="https://… or tap Upload" onChange={(ev) => setEmbed(k, { imageUrl: ev.target.value })} />
                        <PickPictureButton guildId={guildId} onPick={(url) => setEmbed(k, { imageUrl: url })} />
                        <UploadPictureButton guildId={guildId} onUploaded={(url) => setEmbed(k, { imageUrl: url })} />
                      </div>
                    )}
                    {p.key === "description" && e.description !== "{message}" && (
                      <button type="button" onClick={() => setEmbed(k, { description: "{message}" })} className="text-left text-xs text-amber-300">
                        ⚠ This shows custom text instead of your words. Tap to use your words again.
                      </button>
                    )}
                  </>
                ))
              )}
            </div>
            {emptyEmbed(e) && <p className="text-xs text-amber-300">⚠ The embed is empty. Turn on at least one part, or Discord won&apos;t post it.</p>}
          </>
        )}
        {k === "join" &&
          switchRow(
            "👋 Wave button",
            mixing ? "Random greetings bring their own wave buttons, so this one is used when none is picked." : "Members tap it to say hi to the new member.",
            !!config.waveLabel,
            (v) => {
              if (!v) memo.current.join.wave = config.waveLabel ?? undefined;
              patch({ waveLabel: v ? memo.current.join.wave ?? WAVE_DEFAULT : null });
            },
            <input className={field} value={config.waveLabel ?? ""} maxLength={80} onChange={(ev) => patch({ waveLabel: ev.target.value })} />
          )}
        <button type="button" onClick={() => setAllOptions((x) => ({ ...x, [k]: !x[k] }))} className="text-left text-sm font-semibold text-neon-blue hover:underline">
          {allOptions[k] ? "▲ Hide all options" : "🧰 All options (fields, more buttons, more embeds)"}
        </button>
        {allOptions[k] && (
          <div className="rounded-xl border border-white/10 p-2">
            <MessageDesigner guildId={guildId} value={d} onChange={(v) => msgs[k].setDesign(clean(v))} savedEmbedId={null} onSavedEmbedChange={() => undefined} onReset={() => msgs[k].setDesign(TEMPLATES[k][0].make())} hideSavedPicker />
          </div>
        )}
      </>
    );
  };

  const waveOn = (key: WaveKey) => config[key] ?? WAVE_ACTIONS.find((a) => a.key === key)!.byDefault;
  const hasWave = mixing || !!config.waveLabel;
  const waveSummary = WAVE_ACTIONS.filter((a) => waveOn(a.key));
  const waveStep = (
    <>
      {!hasWave && (
        <div className="rounded-xl border border-amber-400/30 bg-amber-400/5 px-3 py-2.5 grid gap-2">
          <p className="text-sm text-amber-200">Your welcome has no wave button yet, so none of this happens.</p>
          <button type="button" onClick={() => patch({ waveLabel: WAVE_DEFAULT })} className="neon-button-sm justify-self-start">
            👋 Add a wave button
          </button>
        </div>
      )}
      <div className="grid gap-2">
        {WAVE_ACTIONS.map((a) => switchRow(a.name, a.about, waveOn(a.key), (v) => patch({ [a.key]: v })))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => patch(Object.fromEntries(WAVE_ACTIONS.map((a) => [a.key, true])))} className="rounded-lg border border-white/10 bg-base-800 px-3 py-2 text-xs font-semibold hover:border-neon-blue/40">
          Turn all on
        </button>
        <button type="button" onClick={() => patch(Object.fromEntries(WAVE_ACTIONS.map((a) => [a.key, false])))} className="rounded-lg border border-white/10 bg-base-800 px-3 py-2 text-xs font-semibold hover:border-neon-blue/40">
          Turn all off
        </button>
      </div>
      <p className="text-xs text-slate-400 rounded-lg bg-base-950 px-3 py-2">
        {waveSummary.length
          ? `${waveSummary.length} of ${WAVE_ACTIONS.length} on. Each member can wave once per new member.`
          : "All off. Wave works like before: only the person who taps sees “You waved.”"}
      </p>
    </>
  );

  const preview = (k: Kind) => {
    const d = msgs[k].design!;
    // The bot pings the new member above the message (unless turned off).
    const content = k === "join" && config.pingAboveEmbed !== false && !d.content.includes("{user}") ? ["{user}", d.content].filter(Boolean).join(" ") : d.content;
    const state = withTokens(toCreatorState({ ...d, content }), tokens[k]);
    const wave = k === "join" ? (mixing ? greetings.find((g) => g.enabled)?.buttonLabel : config.waveLabel) : null;
    return <EmbedCreatorPreview guildId={guildId} state={state} extra={wave ? <div className="mt-2"><DiscordButtonRow><DiscordButton label={wave} style="secondary" /></DiscordButtonRow></div> : undefined} />;
  };
  const previews = (
    <div className="grid gap-4">
      <div>
        <p className="text-xs text-slate-500 mb-1.5">👋 When someone joins</p>
        {preview("join")}
      </div>
      {leaveOn && (
        <div>
          <p className="text-xs text-slate-500 mb-1.5">🚪 When someone leaves</p>
          {preview("leave")}
        </div>
      )}
    </div>
  );

  const joinEmpty = !!firstEmbed("join") && emptyEmbed(firstEmbed("join")!);
  const leaveEmpty = leaveOn && !!firstEmbed("leave") && emptyEmbed(firstEmbed("leave")!);
  const tones: Record<string, StepTone | undefined> = {
    channels: config.channelId ? undefined : "bad",
    words: config.welcomeText?.trim() ? undefined : "warn",
    joinLook: joinEmpty ? "bad" : undefined,
    leaveLook: leaveEmpty ? "bad" : undefined,
  };

  const all: Array<FlowStep & { skip?: boolean }> = [
    {
      id: "channels",
      icon: "📍",
      name: "Channels",
      what: "Pick where new members are welcomed, and where it says when someone leaves.",
      body: (
        <>
          <div>
            <label className={label}>👋 Welcome channel</label>
            <ChannelSelect guildId={guildId} value={config.channelId} onChange={(channelId) => patch({ channelId: channelId || null })} placeholder="Pick a channel…" />
          </div>
          {switchRow("🚪 Leave messages", "Posts when someone leaves the server.", leaveOn, (v) => patch({ leaveEnabled: v }), (
            <div>
              <label className={label}>🚪 Leave channel</label>
              <ChannelSelect guildId={guildId} value={config.leaveChannelId ?? null} onChange={(id) => patch({ leaveChannelId: id || null })} placeholder="Same as the welcome channel" />
              <p className="text-xs text-slate-500 -mt-2">Tip: a staff channel keeps leaves out of public chat.</p>
            </div>
          ))}
        </>
      ),
    },
    {
      id: "words",
      icon: "✍️",
      name: "Words",
      what: "What the bot says. Tap a button to drop in the member's name, your server's name or the member count.",
      body: (
        <>
          {wordsBox("join")}
          {switchRow("🎲 Mix it up", "Pick a random greeting each time someone joins. Each has its own wave button.", mixing, (v) => void setMixing(v), (
            <div className="grid gap-2">
              {greetings.map((g) => (
                <div key={g.id} className="grid gap-1.5 rounded-lg border border-white/5 p-2">
                  <div className="flex gap-1.5">
                    <input className={`${field} flex-1`} value={g.text} onChange={(ev) => setGreetings((rows) => rows.map((r) => (r.id === g.id ? { ...r, text: ev.target.value } : r)))} onBlur={(ev) => saveGreeting(g, { text: ev.target.value })} />
                    <button type="button" onClick={() => removeGreeting(g)} aria-label="Remove greeting" className="px-2 text-slate-500 hover:text-rose-400">
                      ✕
                    </button>
                  </div>
                  <input className={`${field} text-xs`} value={g.buttonLabel} maxLength={80} onChange={(ev) => setGreetings((rows) => rows.map((r) => (r.id === g.id ? { ...r, buttonLabel: ev.target.value } : r)))} onBlur={(ev) => saveGreeting(g, { buttonLabel: ev.target.value })} placeholder="Wave button text" />
                </div>
              ))}
              <button type="button" onClick={() => void addGreeting()} className="text-left text-xs font-semibold text-neon-blue hover:underline">
                + Add a greeting
              </button>
            </div>
          ))}
          {leaveOn && wordsBox("leave")}
        </>
      ),
    },
    { id: "joinStart", icon: "🧩", name: "Welcome start", optional: true, what: "Pick a starting design for the welcome post, so you're not facing an empty box.", body: templates("join") },
    { id: "joinLook", icon: "🎨", name: "Welcome embed", what: "Switch each part of the welcome embed on or off. The preview shows it the way Discord will.", body: builder("join") },
    { id: "wave", icon: "👋", name: "Wave button", what: "Pick what happens when someone taps the wave button. Turn on one, a few, or all.", body: waveStep },
    { id: "leaveStart", icon: "🚪", name: "Leave start", optional: true, skip: !leaveOn, what: "Pick a starting design for the leave post. Most servers keep it short.", body: templates("leave") },
    { id: "leaveLook", icon: "🎨", name: "Leave embed", skip: !leaveOn, what: "Switch each part of the leave embed on or off.", body: builder("leave") },
    {
      id: "finish",
      icon: "✅",
      name: "Test & finish",
      what: "Last checks, then send yourself a test to see it for real.",
      body: (
        <>
          {switchRow("🔔 Ping them above the message", "A mention inside an embed shows their name but doesn't notify them. This adds a ping so they see it.", config.pingAboveEmbed !== false, (v) => patch({ pingAboveEmbed: v }))}
          <ul className="grid gap-1.5 text-sm">
            <li>{config.channelId ? "✅" : "❌"} {config.channelId ? "Welcomes post in the welcome channel" : "Pick a welcome channel in step 1"}</li>
            <li>{leaveOn ? "✅ Leave messages are on" : "➖ Leave messages are off"}</li>
            {mixing && <li>🎲 {greetings.filter((g) => g.enabled).length} random greetings</li>}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={!config.channelId || test?.state === "sending"} onClick={() => void sendTest("welcome")} className="neon-button-sm disabled:opacity-40">
              🧪 Send test welcome
            </button>
            {leaveOn && (
              <button type="button" disabled={!config.channelId || test?.state === "sending"} onClick={() => void sendTest("goodbye")} className="neon-button-sm disabled:opacity-40">
                🧪 Send test leave
              </button>
            )}
          </div>
          {test?.state === "sent" && <p className="text-xs text-emerald-400">✓ Sent. Check the channel. Only you were pinged.</p>}
          {test?.state === "error" && <p className="text-xs text-rose-400">⚠ {test.message}</p>}
          {flash && <p className="text-xs text-emerald-400">{flash}</p>}
        </>
      ),
    },
  ];
  const steps: FlowStep[] = all.filter((s) => !s.skip).map((s) => ({ ...s, tone: tones[s.id] }));

  const statuses: AutoSaveStatus[] = [configStatus, join.status, leave.status];
  const saving = statuses.some((s) => s === "pending" || s === "saving");
  const failed = statuses.includes("error");
  const status = !config.channelId
    ? { tone: "bad" as const, text: "⚠ Pick a welcome channel" }
    : joinEmpty || leaveEmpty
      ? { tone: "bad" as const, text: "⚠ An embed is empty" }
      : failed
        ? { tone: "bad" as const, text: "⚠ Couldn't save. Check your connection." }
        : saving
          ? { tone: "dirty" as const, text: "Saving…" }
          : { tone: "ok" as const, text: "✓ Saved and ready" };

  return (
    <div className="grid grid-cols-1 gap-5 items-start xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,1fr)]">
      <StepFlow
        steps={steps}
        step={Math.min(step, steps.length - 1)}
        setStep={setStep}
        status={status}
        onPreview={() => setSheet(true)}
        finish={{
          label: "Finish ✓",
          disabled: !config.channelId,
          title: config.channelId ? undefined : "Pick a welcome channel first",
          onClick: () => {
            setFlash("🎉 All set. Everything is saved and welcomes are on.");
            setTimeout(() => setFlash(null), 6000);
          },
        }}
      />
      <aside className="hidden xl:block xl:sticky xl:top-4 rounded-xl border border-white/10 bg-base-900/60 p-4">
        <p className="font-medium mb-3">👁 Preview in Discord</p>
        {previews}
      </aside>
      <PreviewSheet open={sheet} onClose={() => setSheet(false)}>
        {previews}
      </PreviewSheet>
    </div>
  );
}

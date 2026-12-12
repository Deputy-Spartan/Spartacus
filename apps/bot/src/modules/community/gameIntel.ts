import cron from "node-cron";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type APIEmbedField,
  type ButtonInteraction,
  type Channel,
  type Client,
  type MessageActionRowComponentBuilder,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import {
  INTEL_CREDIT,
  INTEL_GAMES,
  cleanGameIntel,
  intelAllowed,
  intelCats,
  intelGame,
  intelPage,
  intelWrongPlace,
  matchNames,
  type GameIntelSettings,
  type IntelEntry,
  type IntelGame,
  type RobRunHeist,
  type RobRunItem,
  type ServerKindPick,
  type ServerLevelPick,
} from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";
import { intelEntry, intelLive, intelSearch, intelSet, isSearchSet, robRunItems, robRunServers, robRunWeapons, warmIntel, within } from "../../lib/gameIntelData";
import { boardMessage, clanCard, clanSearchView, setClanServer, findServerView, heistEmbed, itemEmbed, serverByCode, serverView, startRobRunJobs } from "./robRun";

// Game Intel: lookups for every game on MetaForge. /intel, and a panel per
// game with drop-downs and buttons so nobody has to type a command. Each game
// can be locked to its own channels or categories; anywhere else the bot
// answers with a hidden "this only works in #…" message.
// Button ids: gi:<what>:<game code>:…  (game codes are 2 letters)

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
type Ix = ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;
const row = (...c: Array<ButtonBuilder | StringSelectMenuBuilder>): Row => new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...c);
const PER_PAGE = 25;
const BUSY = "MetaForge didn't answer. Try again in a minute.";

export const intelSettings = async (guildId: string): Promise<GameIntelSettings> =>
  cleanGameIntel(((await prisma.gameIntelConfig.findUnique({ where: { guildId } })) ?? {}) as unknown as Record<string, unknown>);

// Where a channel sits: its own id, then its parent channel and category.
export async function placeOf(client: Client, channelId: string | null): Promise<{ id: string | null; parents: string[] }> {
  if (!channelId) return { id: null, parents: [] };
  const ch = (await client.channels.fetch(channelId).catch(() => null)) as Channel | null;
  if (!ch || ch.isDMBased()) return { id: channelId, parents: [] };
  if (ch.isThread()) {
    const parent = ch.parent ?? (ch.parentId ? await client.channels.fetch(ch.parentId).catch(() => null) : null);
    const cat = parent && !parent.isDMBased() && "parentId" in parent ? parent.parentId : null;
    return { id: ch.id, parents: [ch.parentId, cat].filter((x): x is string => !!x) };
  }
  return { id: ch.id, parents: "parentId" in ch && ch.parentId ? [ch.parentId] : [] };
}

export const gamesHere = (s: GameIntelSettings, place: { id: string | null; parents: string[] }) => INTEL_GAMES.filter((g) => intelAllowed(s.games[g.id], place.id, place.parents));

// The hidden message when nothing (or not this game) works in a channel.
export function wrongPlace(s: GameIntelSettings, game: IntelGame | null) {
  if (game) return intelWrongPlace(game, s.games[game.id]);
  const on = INTEL_GAMES.filter((g) => s.games[g.id]?.on);
  if (!on.length) return "🔒 No games are turned on for lookups in this server yet.";
  return ["🔒 Game lookups don't work in this channel.", ...on.map((g) => `${g.emoji} ${intelWrongPlace(g, s.games[g.id]).replace(/^🔒 /, "")}`)].join("\n").slice(0, 1900);
}

// ---- Cards ----

const creditRow = (game: IntelGame) => new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(intelPage(game)).setLabel("Open on MetaForge");

function plainCard(game: IntelGame, e: IntelEntry) {
  const fields: APIEmbedField[] = [{ name: "Group", value: e.cat.slice(0, 1024), inline: true }];
  let size = e.name.length + e.desc.length + 200;
  for (const [k, v] of e.facts) {
    const value = v.slice(0, 400);
    if (fields.length >= 24 || size + k.length + value.length > 5000) break;
    size += k.length + value.length;
    fields.push({ name: k.slice(0, 256), value, inline: value.length <= 40 && !value.includes("\n") });
  }
  const embed = new EmbedBuilder()
    .setColor(game.color)
    .setTitle(`${game.emoji} ${e.name}`.slice(0, 256))
    .setDescription(e.desc.slice(0, 1500) || null)
    .addFields(fields)
    .setFooter({ text: `${game.name} · ${INTEL_CREDIT} · not made by the game studio` });
  if (e.image) embed.setThumbnail(e.image);
  return embed;
}

const withPic = (embed: EmbedBuilder, url: string | null) => (url ? embed.setThumbnail(url) : embed);

export async function entryEmbed(game: IntelGame, setId: string, e: IntelEntry) {
  if (game.id === "rob-run" && e.raw) {
    if (setId === "heists") return withPic(heistEmbed(e.raw as RobRunHeist), e.image);
    const x = e.raw as RobRunItem;
    const [data, weapons] = await Promise.all([robRunItems().catch(() => null), robRunWeapons().catch(() => [])]);
    const w = weapons.find((wp) => wp.slug === x.slug || wp.name.toLowerCase() === x.name.toLowerCase());
    return withPic(itemEmbed(x, w, data?.categories ?? {}), e.image);
  }
  return plainCard(game, e);
}

// ---- Live cards: servers, realms, map events ----

const ts = (ms: number) => Math.floor(ms / 1000);
export async function liveEmbed(game: IntelGame, s: GameIntelSettings): Promise<EmbedBuilder | null> {
  if (game.id === "rob-run") return ((await boardMessage(s.boardRegion, s.clanServer, s.boardShow).catch(() => null))?.body.embeds[0] as EmbedBuilder | undefined) ?? null;
  const j = (await intelLive(game.id).catch(() => null)) as Record<string, unknown> | null;
  if (!j) return null;
  const embed = new EmbedBuilder().setColor(game.color).setFooter({ text: `${game.name} · ${INTEL_CREDIT}` }).setTimestamp(new Date());
  const arr = <T>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);
  const players = typeof j.total_players === "number" ? `👥 **${j.total_players.toLocaleString("en-US")}** playing` : "";
  if (game.id === "arc-raiders") {
    const now = Date.now();
    const ev = arr<{ name: string; map: string; startTime: number; endTime: number }>(j.data);
    const live = ev.filter((e) => e.startTime <= now && e.endTime > now);
    const next = ev.filter((e) => e.startTime > now).sort((a, b) => a.startTime - b.startTime).slice(0, 8);
    return embed.setTitle("📅 ARC Raiders map events").addFields(
      { name: "Happening now", value: live.map((e) => `**${e.name}** · ${e.map} · ends <t:${ts(e.endTime)}:R>`).join("\n").slice(0, 1024) || "Nothing right now." },
      { name: "Coming up", value: next.map((e) => `<t:${ts(e.startTime)}:t> (<t:${ts(e.startTime)}:R>) · **${e.name}** · ${e.map}`).join("\n").slice(0, 1024) || "Nothing on the schedule." },
    );
  }
  if (game.id === "wow-forever") {
    const lines = arr<{ name: string; reachable: boolean; rulesets?: Array<{ name: string; online: boolean }> }>(j.regions).map(
      (r) => `${r.reachable ? "🟢" : "🔴"} **${r.name}**: ${(r.rulesets ?? []).map((x) => `${x.online ? "" : "🔴 "}${x.name}`).join(", ")}`,
    );
    return embed.setTitle("🖥️ WoW Forever realms").setDescription(lines.join("\n").slice(0, 3000) || "No realm news right now.");
  }
  if (game.id === "farever") {
    const lines = arr<{ name: string; region: string; online: boolean; latency_ms?: number }>(j.realms).map((r) => `${r.online ? "🟢" : "🔴"} **${r.name}** · ${r.region}`);
    return embed.setTitle("🖥️ Farever servers").setDescription([players, ...lines].filter(Boolean).join("\n").slice(0, 3000));
  }
  if (game.id === "archeage-chronicles") {
    const lines = arr<{ name: string; maintenance: boolean; servers?: Array<{ name: string; online: boolean }> }>(j.regions).map(
      (r) => `${r.maintenance ? "🛠️" : "🟢"} **${r.name}**: ${(r.servers ?? []).map((x) => `${x.online ? "" : "🔴 "}${x.name}`).join(", ")}`,
    );
    return embed.setTitle("🖥️ ArcheAge Chronicles servers").setDescription([players, ...lines].filter(Boolean).join("\n").slice(0, 3000));
  }
  if (game.id === "wardogs") {
    const t = (j.totals ?? {}) as { players?: number; servers?: number };
    return embed
      .setTitle("🖥️ WARDOGS servers")
      .setDescription(t.servers ? `👥 **${(t.players ?? 0).toLocaleString("en-US")}** playing on **${t.servers}** servers\nMatchmaking: ${j.matchmaking_available ? "🟢 up" : "🔴 down"}` : "MetaForge has no server numbers right now.");
  }
  return null;
}

// ---- The panel: drop-downs and buttons, no typing ----

export function panelMessage(game: IntelGame) {
  const options = [
    ...game.sets.map((x) => ({ label: x.label, value: `set:${x.id}`, emoji: x.emoji, description: `Browse ${game.name} ${x.label.toLowerCase()}`.slice(0, 100) })),
    ...(game.status ? [{ label: game.status.replace(/^\S+\s/, ""), value: "live", emoji: game.status.split(" ")[0], description: "Live, right now" }] : []),
  ];
  const embed = new EmbedBuilder()
    .setColor(game.color)
    .setTitle(`${game.emoji} ${game.name} Tools`)
    .setDescription(
      [
        game.sets.length ? "Pick what you want to look up from the menu below, or tap **🔎 Search** and type a name." : "Pick from the menu below.",
        "Answers only show to you. Tap **📢 Share** on one to show everyone.",
        game.sets.length ? `You can also type \`/intel\` here.` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .setFooter({ text: `${INTEL_CREDIT} · not made by the game studio` });
  const menu = new StringSelectMenuBuilder().setCustomId(`gi:menu:${game.code}`).setPlaceholder("📚 Pick what to look up…").addOptions(options);
  const buttons = [...(game.sets.length ? [new ButtonBuilder().setCustomId(`gi:find:${game.code}`).setStyle(ButtonStyle.Primary).setLabel("Search").setEmoji("🔎")] : []), creditRow(game)];
  return { embeds: [embed], components: [row(menu), row(...buttons)] };
}

// Posts a game's panel in its channel, or updates the one already there. Returns a problem, or null.
export async function postIntelPanel(client: Client, guildId: string, gameId: string): Promise<string | null> {
  const game = intelGame(gameId);
  if (!game) return "That game isn't on the list.";
  if (!(await isModuleEnabled(guildId, "GAME_INTEL"))) return "Turn on Game Tools first.";
  const s = await intelSettings(guildId);
  const g = s.games[game.id];
  if (!g.on) return `Turn on ${game.name} first.`;
  if (!g.panelChannelId) return "Pick the channel for the panel first.";
  const channel = await client.channels.fetch(g.panelChannelId).catch(() => null);
  if (!isSendableChannel(channel)) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
  const cfg = await prisma.gameIntelConfig.findUnique({ where: { guildId } });
  const panels = ((cfg?.panels ?? {}) as Record<string, { channelId: string; messageId: string } | undefined>) ?? {};
  const old = panels[game.id];
  const body = panelMessage(game);
  if (old?.channelId === g.panelChannelId) {
    const msg = await channel.messages.fetch(old.messageId).catch(() => null);
    if (msg && (await msg.edit(body).catch(() => null))) return null;
  }
  const sent = await channel.send(body).catch((err) => {
    logError("bot", err, guildId);
    return null;
  });
  if (!sent) return "Discord refused the panel. Check Spartacus can send messages and embeds there.";
  const next = { ...panels, [game.id]: { channelId: g.panelChannelId, messageId: sent.id } };
  await prisma.gameIntelConfig.upsert({ where: { guildId }, create: { guildId, panels: next }, update: { panels: next } });
  return null;
}

// ---- Lists, a page at a time ----

export async function listView(game: IntelGame, setId: string, cat: number, page: number) {
  const set = game.sets.find((x) => x.id === setId);
  if (!set) return { content: "That list isn't there anymore.", embeds: [], components: [] };
  const search = new ButtonBuilder().setCustomId(`gi:find:${game.code}`).setStyle(ButtonStyle.Primary).setLabel("Search").setEmoji("🔎");
  if (isSearchSet(game.id, setId)) {
    return {
      content: `${set.emoji} **${game.name} ${set.label.toLowerCase()}**: there are thousands, too many to page through. Tap **🔎 Search** and type a name.`,
      embeds: [],
      components: [row(search, creditRow(game))],
    };
  }
  const entries = await intelSet(game.id, setId).catch(() => null);
  if (!entries?.length) return { content: BUSY, embeds: [], components: [] };
  const cats = intelCats(entries);
  const head = new EmbedBuilder().setColor(game.color).setFooter({ text: INTEL_CREDIT });
  const nav = (base: string, p: number, pages: number) => [
    new ButtonBuilder().setCustomId(`${base}:${p - 1}:a`).setStyle(ButtonStyle.Secondary).setEmoji("◀️").setDisabled(p <= 0),
    new ButtonBuilder().setCustomId("gi:noop").setStyle(ButtonStyle.Secondary).setLabel(`Page ${p + 1} of ${pages}`).setDisabled(true),
    new ButtonBuilder().setCustomId(`${base}:${p + 1}:b`).setStyle(ButtonStyle.Secondary).setEmoji("▶️").setDisabled(p >= pages - 1),
  ];

  // Many groups: pick a group first.
  if (cats.length > 1 && cat < 0) {
    const pages = Math.ceil(cats.length / PER_PAGE);
    const p = Math.min(Math.max(page, 0), pages - 1);
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`gi:cat:${game.code}:${setId}`)
      .setPlaceholder("Pick a group…")
      .addOptions(
        cats.slice(p * PER_PAGE, p * PER_PAGE + PER_PAGE).map((c, n) => ({ label: c.slice(0, 100), value: String(p * PER_PAGE + n), description: `${entries.filter((e) => e.cat === c).length} in this group` })),
      );
    head.setTitle(`${set.emoji} ${game.name} · ${set.label}`).setDescription(`${entries.length.toLocaleString("en-US")} things in ${cats.length} groups. Pick a group, or tap **🔎 Search** to find one by name.`);
    return { content: "", embeds: [head], components: [row(menu), row(...(pages > 1 ? nav(`gi:list:${game.code}:${setId}:-1`, p, pages) : []), search)] };
  }

  const c = cats.length > 1 ? Math.min(cat, cats.length - 1) : -1;
  const pool = c >= 0 ? entries.filter((e) => e.cat === cats[c]) : entries;
  const pages = Math.max(1, Math.ceil(pool.length / PER_PAGE));
  const p = Math.min(Math.max(page, 0), pages - 1);
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`gi:pick:${game.code}:${setId}:${c}:${p}`)
    .setPlaceholder("Pick one to see it…")
    .addOptions(
      pool.slice(p * PER_PAGE, p * PER_PAGE + PER_PAGE).map((e) => ({ label: e.name.slice(0, 100), value: `${setId}|${e.id}`, description: (e.hint || (c >= 0 ? e.desc || e.cat : e.cat)).replace(/\s+/g, " ").slice(0, 100) || undefined })),
    );
  head.setTitle(`${set.emoji} ${game.name} · ${c >= 0 ? cats[c] : set.label}`.slice(0, 256)).setDescription(`${pool.length.toLocaleString("en-US")} to pick from.${pages > 1 ? " Use ◀️ ▶️ for more." : ""}`);
  const extra = [...(cats.length > 1 ? [new ButtonBuilder().setCustomId(`gi:list:${game.code}:${setId}:-1:0:c`).setStyle(ButtonStyle.Secondary).setLabel("Groups").setEmoji("📂")] : []), search];
  const rows = [row(menu)];
  if (pages > 1) rows.push(row(...nav(`gi:list:${game.code}:${setId}:${c}`, p, pages)));
  rows.push(row(...extra));
  return { content: "", embeds: [head], components: rows };
}

export async function cardView(game: IntelGame, setId: string, id: string, back: string | null) {
  const e = await intelEntry(game.id, setId, id).catch(() => null);
  if (!e) return { content: "That one isn't there anymore. Try searching for it.", embeds: [], components: [] };
  const buttons = [
    new ButtonBuilder().setCustomId(`gi:share:${game.code}:${setId}|${e.id}`).setStyle(ButtonStyle.Success).setLabel("Share").setEmoji("📢"),
    ...(back ? [new ButtonBuilder().setCustomId(`gi:list:${game.code}:${back}:d`).setStyle(ButtonStyle.Secondary).setLabel("Back").setEmoji("◀️")] : []),
    creditRow(game),
  ];
  return { content: "", embeds: [await entryEmbed(game, setId, e)], components: [row(...buttons)] };
}

// Matches for a typed name across a game's lookups.
export async function searchGame(game: IntelGame, q: string, ms = 8000): Promise<Array<{ set: string; e: IntelEntry; name: string }>> {
  const found = await Promise.all(
    game.sets.map(async (set) => {
      const list = isSearchSet(game.id, set.id) ? await within(intelSearch(game.id, set.id, q), ms) : await within(intelSet(game.id, set.id), ms);
      return matchNames(list ?? [], q, 25).map((e) => ({ set: set.id, e }));
    }),
  );
  const all = found.flat();
  return matchNames(
    all.map((x) => ({ ...x, name: x.e.name })),
    q,
    25,
  );
}

// ---- Clicks on panels and lists ----

export async function handleGameIntel(i: Ix) {
  const [, what, code, ...rest] = i.customId.split(":");
  if (what === "noop") return void (await i.deferUpdate().catch(() => null));
  // 🔔 Notify me on a ROB RUN server ping: works wherever the ping was posted.
  if (what === "rrping" && i.isButton()) return void (await (await import("./robRunPings")).handleServerPingButton(i));
  const game = intelGame(code ?? "");
  if (!game || !i.guildId) return void (await i.reply({ content: "That panel is out of date.", ephemeral: true }).catch(() => null));
  const s = await intelSettings(i.guildId);
  // ⭐ Change clan server: staff only, and it works on the board wherever it's posted.
  const clanEdit = game.id === "rob-run" && ["clanset", "clanq", "clanpick"].includes(what);
  if (clanEdit && !i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return void (await i.reply({ content: "Only staff with **Manage Server** can change the clan server.", ephemeral: true }));
  if (what === "clanset" && clanEdit && i.isButton()) {
    const modal = new ModalBuilder()
      .setCustomId("gi:clanq:rr")
      .setTitle("Change the clan server")
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("q").setLabel("Server name or code").setPlaceholder(s.clanServer ? `Now: ${s.clanServer.name}`.slice(0, 100) : "Like Hidden Mesa, or 4868").setStyle(TextInputStyle.Short).setMinLength(2).setMaxLength(40).setRequired(true)),
      );
    return void (await i.showModal(modal));
  }
  const place = await placeOf(i.client, i.channelId);
  if (!clanEdit && !intelAllowed(s.games[game.id], place.id, place.parents)) return void (await i.reply({ content: wrongPlace(s, game), ephemeral: true }));

  if (what === "srvfind" && i.isButton()) {
    const modal = new ModalBuilder()
      .setCustomId("gi:srvq:rr")
      .setTitle("Find a ROB RUN server")
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("q").setLabel("Server name or code").setPlaceholder("Like Burning Rios, or 3617").setStyle(TextInputStyle.Short).setMinLength(2).setMaxLength(40).setRequired(true)),
      );
    return void (await i.showModal(modal));
  }

  if (what === "find" && i.isButton()) {
    const modal = new ModalBuilder()
      .setCustomId(`gi:modal:${game.code}`)
      .setTitle(`Search ${game.name}`.slice(0, 45))
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("q").setLabel("Name to look up").setPlaceholder("Start of a name is enough").setStyle(TextInputStyle.Short).setMinLength(2).setMaxLength(60).setRequired(true)),
      );
    return void (await i.showModal(modal));
  }

  if (what === "share" && i.isButton()) {
    const [setId, id] = rest.join(":").split("|");
    const e = await intelEntry(game.id, setId, id).catch(() => null);
    if (!e) return void (await i.reply({ content: "That one isn't there anymore.", ephemeral: true }));
    const body = { embeds: [await entryEmbed(game, setId, e)], components: [row(creditRow(game))], allowedMentions: { parse: [] as [] } };
    const to = s.games[game.id].shareChannelId;
    if (!to || to === i.channelId) return void (await i.reply({ content: `${i.user} shared:`, ...body }));
    // Shares go to the channel picked on the dashboard.
    const channel = await i.client.channels.fetch(to).catch(() => null);
    const sent = isSendableChannel(channel) ? await channel.send({ content: `${i.user} shared from <#${i.channelId}>:`, ...body }).catch(() => null) : null;
    return void (await i.reply({ content: sent ? `✅ Shared in <#${to}>: ${sent.url}` : "Spartacus couldn't post in the share channel. Ask staff to check it can send messages there.", ephemeral: true }));
  }

  // Everything else answers privately: a new hidden reply from the panel, or
  // an edit of the hidden message they're already looking at.
  const fromHidden = !!i.message?.flags.has(MessageFlags.Ephemeral);
  if (fromHidden) await (i as ButtonInteraction).deferUpdate();
  else await i.deferReply({ ephemeral: true });
  const show = (body: { content?: string; embeds: EmbedBuilder[]; components: Row[] }) => i.editReply({ content: body.content || null, embeds: body.embeds, components: body.components });

  try {
    if (what === "menu" && i.isStringSelectMenu()) {
      const v = i.values[0] ?? "";
      if (v === "live" && game.id === "rob-run") return void (await show(await serverView(i.guildId, s.boardRegion, "0", "all", 0)));
      if (v === "live") {
        const embed = await liveEmbed(game, s);
        return void (await show(embed ? { embeds: [embed], components: [row(creditRow(game))] } : { content: BUSY, embeds: [], components: [] }));
      }
      return void (await show(await listView(game, v.replace(/^set:/, ""), -1, 0)));
    }
    if (what === "srv" && game.id === "rob-run") {
      const [region, level, kind, page] = rest;
      const lv = (["0", "1", "2", "new"].includes(level) ? level : "0") as ServerLevelPick;
      const kd = (["all", "ft", "vet"].includes(kind) ? kind : "all") as ServerKindPick;
      return void (await show(await serverView(i.guildId, region === "na" ? "na" : "eu", lv, kd, Number(page) || 0)));
    }
    if (what === "clan" && game.id === "rob-run") return void (await show(await clanCard(i.guildId)));
    if (what === "clanq" && i.isModalSubmit()) return void (await show(await clanSearchView(i.client, i.guildId, i.fields.getTextInputValue("q"))));
    if (what === "clanpick" && i.isStringSelectMenu()) {
      const [region, id] = (i.values[0] ?? "").split("|");
      return void (await show(await setClanServer(i.client, i.guildId, region === "na" ? "na" : "eu", Number(id))));
    }
    if (what === "srvq" && i.isModalSubmit()) return void (await show(await findServerView(i.fields.getTextInputValue("q"))));
    if (what === "srvpick" && i.isStringSelectMenu()) {
      const [region, id] = (i.values[0] ?? "").split("|");
      return void (await show(await serverByCode(region === "na" ? "na" : "eu", Number(id))));
    }
    if (what === "cat" && i.isStringSelectMenu()) return void (await show(await listView(game, rest[0], Number(i.values[0]), 0)));
    if (what === "list") return void (await show(await listView(game, rest[0], Number(rest[1]), Number(rest[2]))));
    if (what === "pick" && i.isStringSelectMenu()) {
      const [setId, id] = (i.values[0] ?? "").split("|");
      const back = rest[0] === "s" ? null : rest.slice(0, 3).join(":");
      return void (await show(await cardView(game, setId, id, back)));
    }
    if (what === "modal" && i.isModalSubmit()) {
      const q = i.fields.getTextInputValue("q").trim();
      const hits = await searchGame(game, q);
      if (!hits.length) return void (await show({ content: `Nothing in ${game.name} called **${q.slice(0, 60)}**. Try fewer letters.`, embeds: [], components: [row(new ButtonBuilder().setCustomId(`gi:find:${game.code}`).setStyle(ButtonStyle.Primary).setLabel("Search again").setEmoji("🔎"))] }));
      const exact = hits.filter((h) => h.e.name.toLowerCase() === q.toLowerCase());
      if (hits.length === 1 || exact.length === 1) {
        const h = exact[0] ?? hits[0];
        return void (await show(await cardView(game, h.set, h.e.id, null)));
      }
      const label = (set: string) => game.sets.find((x) => x.id === set)?.label ?? "";
      const menu = new StringSelectMenuBuilder()
        .setCustomId(`gi:pick:${game.code}:s`)
        .setPlaceholder("Pick one to see it…")
        .addOptions(hits.map((h) => ({ label: h.e.name.slice(0, 100), value: `${h.set}|${h.e.id}`, description: `${label(h.set)} · ${h.e.cat}`.slice(0, 100) })));
      return void (await show({ content: `🔎 **${hits.length}** match${hits.length === 1 ? "" : "es"} for **${q.slice(0, 60)}** in ${game.name}:`, embeds: [], components: [row(menu), row(new ButtonBuilder().setCustomId(`gi:find:${game.code}`).setStyle(ButtonStyle.Secondary).setLabel("Search again").setEmoji("🔎"))] }));
    }
  } catch (err) {
    logError("bot", err, i.guildId);
    await show({ content: BUSY, embeds: [], components: [] }).catch(() => null);
  }
}

// ---- Jobs ----

async function gamesInUse(client: Client) {
  const rows = await prisma.gameIntelConfig.findMany({ select: { guildId: true, games: true } }).catch(() => []);
  const ids = new Set<string>();
  for (const r of rows) {
    if (!client.guilds.cache.has(r.guildId) || !(await isModuleEnabled(r.guildId, "GAME_INTEL"))) continue;
    const s = cleanGameIntel({ games: r.games });
    for (const g of INTEL_GAMES) if (s.games[g.id]?.on) ids.add(g.id);
  }
  return [...ids];
}

export function startGameIntelJobs(client: Client) {
  startRobRunJobs(client);
  void import("./robRunPings").then((m) => m.startServerPingJob(client));
  // Loads the games in use ahead of time (and every 6 hours), so lookups are quick.
  const warm = () => gamesInUse(client).then(warmIntel).catch(() => null);
  setTimeout(warm, 60_000);
  cron.schedule("15 */6 * * *", warm);
  // ROB RUN server lists take many pages, so both regions are kept fresh in the background.
  const servers = () =>
    gamesInUse(client)
      .then(async (ids) => {
        if (!ids.includes("rob-run")) return;
        await robRunServers("eu").catch(() => null);
        await robRunServers("na").catch(() => null);
      })
      .catch(() => null);
  setTimeout(servers, 20_000);
  cron.schedule("*/10 * * * *", servers);
}

import cron from "node-cron";
import { createHash } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  StringSelectMenuBuilder,
  type APIEmbedField,
  type Client,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import {
  RARITY,
  ROB_RUN_CREDIT,
  ROB_RUN_REGIONS,
  ROB_RUN_SOURCE,
  cash,
  cleanGameIntel,
  findHeist,
  gearLines,
  openTime,
  playersChannelName,
  securityLine,
  shortCash,
  words,
  SERVER_LEVELS,
  SERVER_LIFE_MS,
  duration,
  pickServers,
  serverLevel,
  findServers,
  nextMove,
  type ClanServer,
  type RobRunClosed,
  type RobRunHeist,
  type RobRunItem,
  type RobRunRegion,
  type RobRunServer,
  type RobRunWeapon,
  type ServerKindPick,
  type ServerLevelPick,
} from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";
import { robRunHeists, robRunPlayers, robRunServers, type RobRunServers } from "../../lib/gameIntelData";

// Game Intel's ROB RUN parts: heist and item cards, the live server board,
// the players-online channel name, and heist gear on Alert Buttons alerts.
// Every post credits and links MetaForge, as their API rules ask.

const ORANGE = 0xf26a1b;
type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
const field = (name: string, value: string | null | undefined, inline = false): APIEmbedField[] => (value ? [{ name, value: value.slice(0, 1024), inline }] : []);
export const creditRow = (label = "Open on MetaForge", path = ""): Row =>
  new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${ROB_RUN_SOURCE}${path}`).setLabel(label));

export const settingsOf = async (guildId: string) => cleanGameIntel(((await prisma.gameIntelConfig.findUnique({ where: { guildId } })) ?? {}) as unknown as Record<string, unknown>);

// ---- /heist ----

export function heistEmbed(h: RobRunHeist) {
  const spots = (h.spots ?? []).map((s) => `${s.count} ${words(s.type).toLowerCase()}`).join(" · ");
  const loot = [...(h.possible ?? [])].sort((a, b) => (b.sell ?? 0) - (a.sell ?? 0)).slice(0, 6).map((x) => x.name);
  const c = h.guaranteed?.cash;
  return new EmbedBuilder()
    .setColor(ORANGE)
    .setTitle(`🏦 ${h.name}`.slice(0, 256))
    .setDescription((h.description ?? "").slice(0, 2000) || null)
    .addFields(
      ...field("💰 Up to", h.potential ? cash(h.potential) : null, true),
      ...field("💵 Cash", c ? `${shortCash(c[0])}–${shortCash(c[1])}` : null, true),
      ...field("⭐ Best find", h.bestFind ? `${h.bestFind.name}\n${cash(h.bestFind.sell)}` : null, true),
      ...field("🎒 Bring", gearLines(h)),
      ...field("📹 Security", securityLine(h), true),
      ...field("⏱ To open", h.openSeconds ? openTime(h.openSeconds) : null, true),
      ...field("📦 Loot spots", spots),
      ...field("💎 Can drop", loot.join(", ")),
    )
    .setFooter({ text: `${ROB_RUN_CREDIT} · not made by the game studio` });
}

// ---- /item ----

export function itemEmbed(x: RobRunItem, w: RobRunWeapon | undefined, categories: Record<string, string>) {
  const stats = (x.stats ?? []).slice(0, 8).map(([k, v]) => `${k}: ${v}`).join("\n");
  const ws = w
    ? [
        `Damage ${w.damage ?? "?"}${(w.pellets ?? 1) > 1 ? ` × ${w.pellets}` : ""}${w.head ? ` · Headshot ×${w.head}` : ""}`,
        `Magazine ${w.magazine ?? "?"}${w.reloadMs ? ` · Reload ${(w.reloadMs / 1000).toFixed(1)}s` : ""}`,
        `${w.fullRange ? `Range ${w.fullRange} · ` : ""}${w.automatic ? "Automatic" : "Single shot"}`,
      ].join("\n")
    : "";
  return new EmbedBuilder()
    .setColor(ORANGE)
    .setTitle(x.name.slice(0, 256))
    .setDescription((x.text ?? "").slice(0, 2000) || null)
    .addFields(
      ...field("Type", x.type || words(categories[x.category ?? ""] ?? x.category), true),
      ...field("Tier", x.tier ? String(x.tier) : null, true),
      ...field("Rarity", RARITY[x.rarity ?? 0] || null, true),
      ...field("Sells for", x.sell ? cash(x.sell) : null, true),
      ...field("Buy price", x.buy ? cash(x.buy) : "Can't buy", true),
      ...field("Group", categories[x.category ?? ""] ?? null, true),
      ...field(w ? "🔫 Weapon stats" : "Stats", w ? ws : stats),
    )
    .setFooter({ text: `${ROB_RUN_CREDIT} · not made by the game studio` });
}

// ---- Servers: the board, the server list with filters, the clan server ----

const regionName = (r: RobRunRegion) => ROB_RUN_REGIONS.find((x) => x.id === r)?.name ?? r;
const t = (ms: number, style = "R") => `<t:${Math.floor(ms / 1000)}:${style}>`;
const serverLine = (s: RobRunServer, clanId: number | null, now: number) =>
  `${serverLevel(s.occupancy)[0]} ${s.name} · #${s.id}${s.vet ? " · vet" : ""} · up ${duration(now - s.startTs)}${s.id === clanId ? " ⭐" : ""}`;

// The clan server's one-line summary, if it's in this region.
function clanLine(data: RobRunServers, clan: ClanServer | null, region: RobRunRegion, now: number) {
  if (!clan || clan.region !== region) return "";
  const s = data.servers.find((x) => x.id === clan.id) ?? data.servers.find((x) => x.name === clan.name);
  if (s) return `⭐ **Clan server: ${s.name}** · ${serverLevel(s.occupancy).join(" ").toLowerCase()} · up ${duration(now - s.startTs)}`;
  return `⭐ **Clan server: ${clan.name}** · 🔴 closed or gone`;
}

// ⏳ Next wipe: the veteran servers that wipe next, when the clan server closes,
// and when the next new servers open after that (the one to move to).
function nextWipeText(data: RobRunServers, clan: ClanServer | null, region: RobRunRegion, now: number) {
  const reg = data.regions.find((r) => r.id === region);
  const m = nextMove(data.servers, clan && clan.region === region ? clan : null, reg?.nextScheduledTs ?? null, now);
  const when = (at: number) => (at > now ? `${t(at)}` : "any time now");
  const lines: string[] = [];
  if (m.wipes.length) {
    lines.push("🔴 **Next veteran servers to wipe:**");
    for (const s of m.wipes) lines.push(`• ${s.name} · #${s.id} · closes about ${when(s.startTs + SERVER_LIFE_MS)}${s.id === m.clan?.id ? " ⭐ that's ours" : ""}`);
  } else lines.push("🔴 **Next veteran servers to wipe:** no veteran servers up right now.");
  if (m.clan && m.closes != null) lines.push(`⭐ **Our server:** ${m.clan.name} · up ${duration(now - m.clan.startTs)} · closes about ${m.closes > now ? `${t(m.closes, "f")} (${t(m.closes)})` : "any time now"}`);
  if (m.opens != null) lines.push(`🆕 **Our next server:** new ones open ${t(m.opens, "f")} (${t(m.opens)}), the first opening after ours closes`);
  else if (m.clan) lines.push("🆕 **Our next server:** MetaForge hasn't posted the next opening yet.");
  return { text: lines.join("\n"), key: [m.wipes.map((s) => s.id),m.clan?.id ?? null, m.opens] };
}

function serverHead(data: RobRunServers, players: number | null, region: RobRunRegion) {
  const reg = data.regions.find((r) => r.id === region);
  const next = reg?.nextScheduledTs ?? null;
  const vets = data.servers.filter((s) => s.vet).length;
  const fields = [
    ...field("Servers up", `${data.servers.length} (${data.servers.length - vets} first-timers, ${vets} veterans)`, true),
    ...field("Next ones open", next ? `${t(next, "t")} (${t(next)})` : null, true),
    ...field("Fill levels", SERVER_LEVELS.map(([e, l], i) => `${e} ${data.servers.filter((s) => serverLevel(s.occupancy) === SERVER_LEVELS[i]).length} ${l.toLowerCase()}`).join(" · ")),
  ];
  const top = [
    data.maintenance?.active ? `🛠️ **Maintenance right now**${data.maintenance.notice ? `: ${data.maintenance.notice}` : ""}` : "✅ No maintenance",
    players != null ? `👥 **${players.toLocaleString("en-US")}** playing` : "",
  ].filter(Boolean);
  return { fields, top };
}

// The auto-updating board: the clan server and the quietest servers.
export async function boardMessage(region: RobRunRegion, clan: ClanServer | null = null) {
  const [data, players] = await Promise.all([robRunServers(region), robRunPlayers().catch(() => null)]);
  const now = Date.now();
  const room = pickServers(data.servers, "0", "all").slice(0, 12);
  const { fields, top } = serverHead(data, players, region);
  const clanText = clanLine(data, clan, region, now);
  const wipe = nextWipeText(data, clan, region, now);
  const embed = new EmbedBuilder()
    .setColor(data.maintenance?.active ? 0xe0a21b : 0x3ba55d)
    .setTitle(`🖥️ ROB RUN servers · ${regionName(region)}`)
    .setDescription([...top, clanText, "", `**🟩 Servers with room** (${pickServers(data.servers, "0", "all").length})`, ...room.map((s) => serverLine(s, clan?.id ?? null, now)), "", "Pick **Servers** on the panel to see them all."].filter((x, i, a) => x !== "" || (a[i - 1] ?? "") !== "").join("\n").slice(0, 4000))
    .addFields(fields)
    .addFields(...field("⏳ Next wipe", wipe.text))
    .setFooter({ text: `${ROB_RUN_CREDIT} · updates every 10 minutes` })
    .setTimestamp(new Date());
  // The hash leaves out the time, so the board is only edited when something changed.
  const hash = createHash("sha1").update(JSON.stringify([data.maintenance, data.servers.length, room.map((x) => [x.id, x.occupancy]), clanText.replace(/up [^·]+/, ""), players, wipe.key])).digest("hex");
  return { body: { embeds: [embed], components: [creditRow("Servers on MetaForge")] }, hash };
}

const PER_PAGE = 20;
const btn = (id: string, label: string, on = false) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(on ? ButtonStyle.Success : ButtonStyle.Secondary);

// The server list a member asked for: a fill level (or newest), a kind, a page.
// Button ids: gi:srv:rr:<region>:<level>:<kind>:<page>:<tag>
export async function serverView(guildId: string, region: RobRunRegion, level: ServerLevelPick, kind: ServerKindPick, page: number) {
  const [data, players, s] = await Promise.all([robRunServers(region), robRunPlayers().catch(() => null), settingsOf(guildId)]);
  const now = Date.now();
  const list = pickServers(data.servers, level, kind);
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const p = Math.min(Math.max(page, 0), pages - 1);
  const { fields, top } = serverHead(data, players, region);
  const clanText = clanLine(data, s.clanServer, region, now);
  const what = `${level === "new" ? "🆕 Newest" : SERVER_LEVELS[Number(level)].join(" ")} · ${kind === "all" ? "all kinds" : kind === "vet" ? "veterans" : "first-timers"} (${list.length})`;
  const lines = list.slice(p * PER_PAGE, p * PER_PAGE + PER_PAGE).map((x) => serverLine(x, s.clanServer?.id ?? null, now));
  const embed = new EmbedBuilder()
    .setColor(0x3ba55d)
    .setTitle(`🖥️ ROB RUN servers · ${regionName(region)}`)
    .setDescription([...top, ...(clanText ? [clanText] : []), "", `**${what}**`, ...(lines.length ? lines : ["None right now."])].join("\n").slice(0, 4000))
    .addFields(fields)
    .setFooter({ text: ROB_RUN_CREDIT });
  const id = (l: string, k: string, pg: number, tag: string) => `gi:srv:rr:${region}:${l}:${k}:${pg}:${tag}`;
  const other: RobRunRegion = region === "eu" ? "na" : "eu";
  const rows: Row[] = [
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      btn(id("0", kind, 0, "l"), "🟩 Low", level === "0"),
      btn(id("1", kind, 0, "l"), "🟨 Medium", level === "1"),
      btn(id("2", kind, 0, "l"), "🟥 High", level === "2"),
      btn(id("new", kind, 0, "l"), "🆕 Newest", level === "new"),
    ),
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
      btn(id(level, "all", 0, "k"), "All kinds", kind === "all"),
      btn(id(level, "ft", 0, "k"), "First-timers", kind === "ft"),
      btn(id(level, "vet", 0, "k"), "Veterans", kind === "vet"),
      new ButtonBuilder().setCustomId(`gi:srv:rr:${other}:${level}:${kind}:0:r`).setLabel(`🌍 ${regionName(other)}`).setStyle(ButtonStyle.Primary),
    ),
  ];
  const nav = [
    ...(pages > 1
      ? [
          btn(id(level, kind, p - 1, "a"), "◀️").setDisabled(p <= 0),
          new ButtonBuilder().setCustomId("gi:noop").setLabel(`Page ${p + 1} of ${pages}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
          btn(id(level, kind, p + 1, "b"), "▶️").setDisabled(p >= pages - 1),
        ]
      : []),
    ...(s.clanServer ? [new ButtonBuilder().setCustomId("gi:clan:rr").setLabel("Clan server").setEmoji("⭐").setStyle(ButtonStyle.Primary)] : []),
    new ButtonBuilder().setCustomId("gi:srvfind:rr").setLabel("Find a server").setEmoji("🔎").setStyle(ButtonStyle.Primary),
  ];
  if (nav.length) rows.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(...nav));
  rows.push(creditRow("Servers on MetaForge"));
  return { content: "", embeds: [embed], components: rows };
}

// The clan server's card: uptime, when it opened and filled, about when it closes.
export async function clanCard(guildId: string) {
  const s = await settingsOf(guildId);
  const c = s.clanServer;
  const back = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`gi:srv:rr:${c?.region ?? s.boardRegion}:0:all:0:c`).setLabel("All servers").setEmoji("🖥️").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${ROB_RUN_SOURCE}`).setLabel("Open on MetaForge"),
  );
  if (!c) return { content: "No clan server is picked. Staff pick it on the dashboard under Game Intel.", embeds: [], components: [back] };
  const data = await robRunServers(c.region);
  const now = Date.now();
  const srv = data.servers.find((x) => x.id === c.id) ?? data.servers.find((x) => x.name === c.name);
  if (srv) {
    const embed = serverEmbed(srv, c.region, "⭐ Clan server: ", now);
    embed.addFields(...field("⏳ Next wipe", nextWipeText(data, c, c.region, now).text));
    return { content: "", embeds: [embed], components: [back] };
  }
  const gone = data.closed.find((x) => x.id === c.id) ?? data.closed.find((x) => x.name === c.name);
  const embed = closedEmbed(c.name, c.id, gone, "⭐ Clan server: ");
  embed.addFields(...field("Next", "Staff can pick the new clan server on the dashboard."));
  return { content: "", embeds: [embed], components: [back] };
}

// One server's card: uptime, fill level, when it opened and filled, about when it closes.
function serverEmbed(srv: RobRunServer, region: RobRunRegion, prefix: string, now: number) {
  const lv = serverLevel(srv.occupancy);
  const closes = srv.startTs + SERVER_LIFE_MS;
  return new EmbedBuilder()
    .setColor(prefix ? 0xf0b232 : 0x3ba55d)
    .setTitle(`${prefix || "🖥️ "}${srv.name}`.slice(0, 256))
    .setDescription(`${lv[0]} **${lv[1]}** right now · ${regionName(region)} · ${srv.vet ? "Veterans" : "First-timers"} · code **#${srv.id}**`)
    .addFields(
      ...field("Up for", duration(now - srv.startTs), true),
      ...field("Opened", t(srv.startTs, "f"), true),
      ...field("Filled up", srv.fullAt ? t(srv.fullAt) : "Not yet", true),
      ...field("Closes", closes > now ? `About ${t(closes)}` : "Any time now", true),
      ...field("Wipes", String(srv.wipes ?? 0), true),
      ...field("Opened by", srv.scheduled ? "The schedule" : "Extra server", true),
    )
    .setFooter({ text: ROB_RUN_CREDIT })
    .setTimestamp(new Date());
}

function closedEmbed(name: string, id: number, gone: RobRunClosed | undefined, prefix = "") {
  return new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle(`${prefix || "🖥️ "}${name}`.slice(0, 256))
    .setDescription(gone ? `🔴 **Closed.** Code #${id}. Last seen ${t(gone.lastSeen)}.` : "🔴 It isn't on the server list right now. It may have closed.")
    .addFields(...(gone ? [...field("Was up for", duration(gone.lastSeen - gone.startTs), true), ...field("👥 Peak", gone.peak ? gone.peak.toLocaleString("en-US") : null, true)] : []))
    .setFooter({ text: ROB_RUN_CREDIT })
    .setTimestamp(new Date());
}

// 🔎 Find a server: by name or code, in both regions. One match shows its
// card; more show a list to pick from. Picks: gi:srvpick:rr, value "<region>|<id>".
export async function findServerView(typed: string) {
  const [eu, na] = await Promise.all([robRunServers("eu").catch(() => null), robRunServers("na").catch(() => null)]);
  const now = Date.now();
  const all = [...(eu?.servers ?? []).map((s) => ({ ...s, region: "eu" as RobRunRegion })), ...(na?.servers ?? []).map((s) => ({ ...s, region: "na" as RobRunRegion }))];
  const hits = findServers(all, typed, 25);
  const again = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId("gi:srvfind:rr").setLabel("Search again").setEmoji("🔎").setStyle(ButtonStyle.Secondary));
  if (hits.length === 1) return { content: "", embeds: [serverEmbed(hits[0], hits[0].region, "", now)], components: [again] };
  if (hits.length) {
    const menu = new StringSelectMenuBuilder()
      .setCustomId("gi:srvpick:rr")
      .setPlaceholder("Pick your server…")
      .addOptions(hits.map((s) => ({ label: `${s.name} · #${s.id}`.slice(0, 100), value: `${s.region}|${s.id}`, emoji: serverLevel(s.occupancy)[0], description: `${regionName(s.region)} · ${s.vet ? "Veterans" : "First-timers"} · up ${duration(now - s.startTs)}`.slice(0, 100) })));
    return { content: `🔎 **${hits.length}** servers match **${typed.slice(0, 40)}**:`, embeds: [], components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(menu), again] };
  }
  const closed = [...(eu?.closed ?? []), ...(na?.closed ?? [])];
  const gone = findServers(closed, typed, 1)[0];
  if (gone) return { content: "", embeds: [closedEmbed(gone.name, gone.id, gone)], components: [again] };
  return { content: `No server called **${typed.slice(0, 40)}** right now. Check the name, or type its code like 3617.`, embeds: [], components: [again] };
}

export async function serverByCode(region: RobRunRegion, id: number) {
  const data = await robRunServers(region);
  const srv = data.servers.find((s) => s.id === id);
  const embed = srv ? serverEmbed(srv, region, "", Date.now()) : closedEmbed(`#${id}`, id, data.closed.find((c) => c.id === id));
  const again = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId("gi:srvfind:rr").setLabel("Search again").setEmoji("🔎").setStyle(ButtonStyle.Secondary));
  return { content: "", embeds: [embed], components: [again] };
}
const lastBoard = new Map<string, string>();

// Posts the board, or updates the posted one. Returns a problem, or null.
export async function syncRobRunBoard(client: Client, guildId: string, force = false): Promise<string | null> {
  if (!(await isModuleEnabled(guildId, "GAME_INTEL"))) return "Turn on Game Intel first.";
  const row = await prisma.gameIntelConfig.findUnique({ where: { guildId } });
  const s = cleanGameIntel((row ?? {}) as unknown as Record<string, unknown>);
  if (!s.boardChannelId) return "Pick the channel for the board first.";
  const channel = await client.channels.fetch(s.boardChannelId).catch(() => null);
  if (!isSendableChannel(channel)) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
  const msg = await boardMessage(s.boardRegion, s.clanServer).catch(() => null);
  if (!msg) return "MetaForge didn't answer. Try again in a minute.";
  const old = row?.boardMessageId ? await channel.messages.fetch(row.boardMessageId).catch(() => null) : null;
  if (old && !force && lastBoard.get(guildId) === msg.hash) return null;
  if (old && (await old.edit(msg.body).catch(() => null))) {
    lastBoard.set(guildId, msg.hash);
    return null;
  }
  const sent = await channel.send(msg.body).catch((err) => {
    logError("bot", err, guildId);
    return null;
  });
  if (!sent) return "Discord refused the board. Check Spartacus can send messages and embeds there.";
  lastBoard.set(guildId, msg.hash);
  await prisma.gameIntelConfig.upsert({ where: { guildId }, create: { guildId, boardMessageId: sent.id }, update: { boardMessageId: sent.id } });
  return null;
}

// ---- The players-online channel ----

export async function syncPlayersChannel(client: Client, guildId: string): Promise<string | null> {
  if (!(await isModuleEnabled(guildId, "GAME_INTEL"))) return "Turn on Game Intel first.";
  const s = await settingsOf(guildId);
  if (!s.playersChannelId) return "Pick the channel first.";
  const channel = await client.channels.fetch(s.playersChannelId).catch(() => null);
  if (!channel || channel.isDMBased() || !("setName" in channel)) return "Spartacus can't find that channel.";
  const count = await robRunPlayers().catch(() => null);
  if (count == null) return "MetaForge didn't answer. Try again in a minute.";
  const name = playersChannelName(s.playersFormat, count);
  if (channel.name === name) return null;
  const ok = await channel.setName(name, "ROB RUN players online").then(() => true).catch(() => false);
  return ok ? null : "Spartacus couldn't rename the channel. Give it Manage Channels there.";
}

// Makes a locked voice channel for the player count.
export async function createPlayersChannel(client: Client, guildId: string): Promise<string | null> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return "Spartacus isn't in that server.";
  const s = await settingsOf(guildId);
  const count = await robRunPlayers().catch(() => null);
  const made = await guild.channels
    .create({
      name: playersChannelName(s.playersFormat, count ?? 0),
      type: ChannelType.GuildVoice,
      permissionOverwrites: [{ id: guild.roles.everyone.id, deny: ["Connect"] }],
      reason: "Game Intel: ROB RUN players online",
    })
    .catch(() => null);
  if (!made) return "Spartacus couldn't make the channel. Give it Manage Channels.";
  await prisma.gameIntelConfig.upsert({ where: { guildId }, create: { guildId, playersChannelId: made.id }, update: { playersChannelId: made.id } });
  return null;
}

// Every 10 minutes: the boards and the player count channels.
export function startRobRunJobs(client: Client) {
  cron.schedule("*/10 * * * *", async () => {
    const rows = await prisma.gameIntelConfig
      .findMany({ where: { OR: [{ boardMessageId: { not: null } }, { playersChannelId: { not: null } }] }, select: { guildId: true, boardMessageId: true, playersChannelId: true } })
      .catch(() => []);
    for (const r of rows) {
      if (!client.guilds.cache.has(r.guildId) || !(await isModuleEnabled(r.guildId, "GAME_INTEL"))) continue;
      if (r.boardMessageId) await syncRobRunBoard(client, r.guildId).catch((err) => logError("bot", err, r.guildId));
      if (r.playersChannelId) await syncPlayersChannel(client, r.guildId).catch((err) => logError("bot", err, r.guildId));
    }
  });
}

// ---- Alert Buttons: the heist's gear on an alert ----

// For an alert whose place or button is a heist: the fields to add, or null.
export async function heistAlertExtras(guildId: string, texts: Array<string | null | undefined>): Promise<{ fields: APIEmbedField[]; row: Row } | null> {
  if (!(await isModuleEnabled(guildId, "GAME_INTEL"))) return null;
  const s = await settingsOf(guildId);
  if (!s.alertGear || !s.games["rob-run"]?.on) return null;
  const heists = await robRunHeists().catch(() => [] as RobRunHeist[]);
  let h: RobRunHeist | null = null;
  for (const t of texts) if (!h && t) h = findHeist(heists, t);
  if (!h) return null;
  return {
    fields: [...field("🎒 Everyone bring", gearLines(h)), ...field("📹 Security", securityLine(h), true), ...field("💰 Up to", h.potential ? shortCash(h.potential) : null, true)],
    row: creditRow("Heist on MetaForge"),
  };
}

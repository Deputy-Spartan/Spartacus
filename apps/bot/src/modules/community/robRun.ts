import cron from "node-cron";
import { createHash } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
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
  type RobRunHeist,
  type RobRunItem,
  type RobRunWeapon,
} from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";
import { robRunHeists, robRunPlayers, robRunServers } from "../../lib/gameIntelData";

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

// ---- The live server board ----

export async function boardMessage(region: "eu" | "na") {
  const [s, players] = await Promise.all([robRunServers(region), robRunPlayers().catch(() => null)]);
  const name = ROB_RUN_REGIONS.find((r) => r.id === region)?.name ?? region;
  const reg = s.regions.find((r) => r.id === region);
  const next = reg?.nextScheduledTs ? Math.floor(reg.nextScheduledTs / 1000) : null;
  const newest = [...s.servers].sort((a, b) => b.startTs - a.startTs).slice(0, 8);
  const fill = (o: number) => (o >= 3 ? "🟥 busy" : o === 2 ? "🟧 filling" : "🟩 quiet");
  const embed = new EmbedBuilder()
    .setColor(s.maintenance?.active ? 0xe0a21b : 0x3ba55d)
    .setTitle(`🖥️ ROB RUN servers · ${name}`)
    .setDescription(
      [
        s.maintenance?.active ? `🛠️ **Maintenance right now**${s.maintenance.notice ? `: ${s.maintenance.notice}` : ""}` : "✅ No maintenance",
        players != null ? `👥 **${players.toLocaleString("en-US")}** playing` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    )
    .addFields(
      ...field("Servers up", reg ? String(reg.count) : null, true),
      ...field("Next ones open", next ? `<t:${next}:t> (<t:${next}:R>)` : null, true),
      ...field("Kinds", s.types.map((t) => `${t.name}: ${t.count}`).join("\n"), true),
      ...field("Newest servers", newest.map((x) => `${fill(x.occupancy)} · ${x.name} · opened <t:${Math.floor(x.startTs / 1000)}:R>`).join("\n")),
    )
    .setFooter({ text: `${ROB_RUN_CREDIT} · updates every 10 minutes` })
    .setTimestamp(new Date());
  // The hash leaves out the time, so the board is only edited when something changed.
  const hash = createHash("sha1").update(JSON.stringify([s.maintenance, reg, s.types, newest.map((x) => [x.id, x.occupancy]), players])).digest("hex");
  return { body: { embeds: [embed], components: [creditRow("Servers on MetaForge")] }, hash };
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
  const msg = await boardMessage(s.boardRegion).catch(() => null);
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

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  GuildScheduledEventStatus,
  StringSelectMenuBuilder,
  type ButtonInteraction,
  type Client,
  type Guild,
  type StringSelectMenuInteraction,
} from "discord.js";
import cron from "node-cron";
import { fillLiveTokens, importMessageJson, type ImportedMessage } from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { guildsWith, readState, tool, writeState } from "../../lib/toolSettings";
import { isLeader } from "../../lib/leader";
import { buildSavedEmbedPayload, type SavedEmbedData } from "../../lib/savedEmbedRender";
import { askClaudeTurns } from "../../lib/ai";
import { recordAiTool } from "../../lib/aiUsage";

// ---- Live variables ----

export async function liveTokens(guild: Guild): Promise<Record<string, string>> {
  const n = (x: number) => x.toLocaleString("en-US");
  const members = guild.memberCount;
  const bots = guild.members.cache.filter((m) => m.user.bot).size;
  const inVoice = guild.voiceStates.cache.filter((v) => !!v.channelId).size;
  const events = await guild.scheduledEvents.fetch().catch(() => null);
  const next = events
    ?.filter((e) => e.status === GuildScheduledEventStatus.Scheduled && !!e.scheduledStartTimestamp)
    .sort((a, b) => a.scheduledStartTimestamp! - b.scheduledStartTimestamp!)
    .first();
  const now = Math.floor(Date.now() / 1000);
  return {
    "{members}": n(members),
    "{humans}": n(Math.max(0, members - bots)),
    "{bots}": n(bots),
    "{in_voice}": n(inVoice),
    "{boosts}": n(guild.premiumSubscriptionCount ?? 0),
    "{boost_level}": String(guild.premiumTier),
    "{server}": guild.name,
    "{channels}": n(guild.channels.cache.size),
    "{roles}": n(guild.roles.cache.size - 1),
    "{next_event}": next ? `${next.name} <t:${Math.floor(next.scheduledStartTimestamp! / 1000)}:R>` : "No events planned",
    "{date}": new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
    "{updated}": `<t:${now}:R>`,
  };
}

// Fills live variables in a raw Discord message body (used by the API's send routes).
export async function fillLiveJson<T>(guildId: string, payload: T, client: Client): Promise<T> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return payload;
  const json = JSON.stringify(payload);
  if (!/\{(members|humans|bots|in_voice|boosts|boost_level|server|channels|roles|next_event|date|updated)\}/.test(json)) return payload;
  const values = await liveTokens(guild);
  // Values go inside JSON strings, so escape them the JSON way.
  const safe = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, JSON.stringify(v).slice(1, -1)]));
  return JSON.parse(fillLiveTokens(json, safe)) as T;
}

async function presetPayload(guild: Guild, presetId: string) {
  const preset = await prisma.embedCreatorPreset.findUnique({ where: { id: presetId } });
  if (!preset || preset.guildId !== guild.id) return null;
  return { name: preset.name, payload: await buildSavedEmbedPayload(guild.id, preset.data as SavedEmbedData, await liveTokens(guild)) };
}

// ---- Self-updating boards ----

export async function refreshBoard(guild: Guild, boardId: string, force = false): Promise<string | null> {
  const { boards } = await tool(guild.id, "liveEmbeds");
  const b = boards.find((x) => x.id === boardId);
  if (!b) return "That board was removed.";
  const st = await readState<{ messageId?: string; at?: number } | null>(guild.id, `liveBoard:${b.id}`, null);
  if (!force && st?.at && Date.now() - st.at < b.minutes * 60_000 - 20_000) return null;
  const ch = guild.channels.cache.get(b.channelId);
  if (!ch || !("messages" in ch) || !("send" in ch)) return "The board's channel is gone.";
  const built = await presetPayload(guild, b.presetId);
  if (!built) return "The saved embed for this board was deleted.";
  const old = st?.messageId ? await ch.messages.fetch(st.messageId).catch(() => null) : null;
  // Editing keeps the same message; components are left as they were so buttons keep working.
  const msg = old
    ? await old.edit({ content: built.payload.content ?? null, embeds: built.payload.embeds ?? [] }).catch(() => null)
    : await ch.send({ ...built.payload, allowedMentions: { parse: [] } }).catch(() => null);
  if (!msg) return "Spartacus couldn't post in that channel.";
  await writeState(guild.id, `liveBoard:${b.id}`, { messageId: msg.id, at: Date.now() });
  return null;
}

async function runLiveBoards(client: Client) {
  for (const row of await guildsWith("liveEmbeds")) {
    const guild = client.guilds.cache.get(row.guildId);
    if (!guild) continue;
    for (const b of row.value.boards) await refreshBoard(guild, b.id).catch(() => null);
  }
}

// ---- Page-flip guides ----

export async function postBook(guild: Guild, bookId: string): Promise<string | null> {
  const { books } = await tool(guild.id, "embedBooks");
  const book = books.find((b) => b.id === bookId);
  if (!book) return "That guide was removed.";
  const ch = book.channelId ? guild.channels.cache.get(book.channelId) : null;
  if (!ch || !("send" in ch)) return "Pick a channel for this guide first.";
  const first = await presetPayload(guild, book.pages[0].presetId);
  if (!first) return "The first page's saved embed was deleted.";
  const msg = await ch.send({ content: first.payload.content, embeds: first.payload.embeds, components: [menuRow(book.id, book.pages.map((p) => p.label), 0)], allowedMentions: { parse: [] } }).catch(() => null);
  return msg ? null : "Spartacus couldn't post in that channel.";
}

const menuRow = (bookId: string, labels: string[], current: number) =>
  new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`ebook:${bookId}`)
      .setPlaceholder("📖 Pick a page")
      .addOptions(labels.map((l, n) => ({ label: `${n + 1}. ${l}`.slice(0, 100), value: String(n), default: n === current && current > 0 }))),
  );

const arrows = (bookId: string, n: number, total: number) =>
  new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`ebookp:${bookId}:${n - 1}`).setLabel("◀ Back").setStyle(ButtonStyle.Secondary).setDisabled(n <= 0),
    new ButtonBuilder().setCustomId(`ebookp:${bookId}:x`).setLabel(`Page ${n + 1} of ${total}`).setStyle(ButtonStyle.Secondary).setDisabled(true),
    new ButtonBuilder().setCustomId(`ebookp:${bookId}:${n + 1}`).setLabel("Next ▶").setStyle(ButtonStyle.Secondary).setDisabled(n >= total - 1),
  );

// Picking a page shows it only to the person who picked, so the post stays put for everyone else.
export async function handleBookInteraction(i: StringSelectMenuInteraction | ButtonInteraction) {
  if (!i.inCachedGuild()) return;
  const [kind, bookId, raw] = i.customId.split(":");
  const { books } = await tool(i.guildId, "embedBooks");
  const book = books.find((b) => b.id === bookId);
  if (!book) {
    await i.reply({ content: "This guide was removed.", ephemeral: true });
    return;
  }
  const n = Math.max(0, Math.min(book.pages.length - 1, Number(kind === "ebook" && i.isStringSelectMenu() ? i.values[0] : raw) || 0));
  const page = await presetPayload(i.guild, book.pages[n].presetId);
  if (!page) {
    await i.reply({ content: "That page's saved embed was deleted.", ephemeral: true });
    return;
  }
  const body = { content: page.payload.content ?? "", embeds: page.payload.embeds ?? [], components: [arrows(book.id, n, book.pages.length)] };
  if (kind === "ebookp") await i.update(body);
  else await i.reply({ ...body, ephemeral: true });
}

// ---- Screenshot to embed ----

const VISION_PROMPT = `You turn a picture of a Discord message, poster or notice into Discord message JSON.
Reply with ONLY one JSON object, no other words:
{"content": "", "embeds": [{"title": "", "description": "", "color": 16299030, "fields": [{"name": "", "value": "", "inline": false}], "footer": {"text": ""}}]}
Copy the words exactly. Use Discord markdown (**bold**, lists with "- "). Pick the main color from the picture as a number. Leave out anything empty. At most 3 embeds and 25 fields.`;

export async function embedFromImage(client: Client, guildId: string, base64: string, mediaType: string): Promise<ImportedMessage | { error: string }> {
  if (!/^image\/(png|jpeg|gif|webp)$/.test(mediaType)) return { error: "Use a PNG, JPG, GIF or WEBP picture." };
  const r = await askClaudeTurns(
    VISION_PROMPT,
    [{ role: "user", content: [{ type: "image", source: { type: "base64", media_type: mediaType as "image/png", data: base64 } }, { type: "text", text: "Build the embed from this picture." }] }],
    { maxTokens: 3000 },
  );
  await recordAiTool(client, guildId, r.usage, !r.ok);
  if (!r.ok) return { error: r.reason === "no_key" ? "AI isn't set up on this bot yet." : "The AI couldn't read that picture. Try again." };
  const json = r.text.slice(r.text.indexOf("{"), r.text.lastIndexOf("}") + 1);
  return importMessageJson(json);
}

export function startEmbedToolJobs(client: Client) {
  cron.schedule("* * * * *", () => {
    if (isLeader()) void runLiveBoards(client).catch(() => null);
  });
}

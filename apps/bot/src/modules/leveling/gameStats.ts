import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type AutocompleteInteraction,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type Guild,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import {
  ACHIEVEMENT_MAX,
  ADDABLE_STATS,
  CHARGE_MAX,
  GAME_STATS,
  GAME_STATS_DEFAULTS,
  GAME_TYPE_NAMES,
  MAX_CARD_GAMES,
  cleanGameStatList,
  describeStatLog,
  formatGameStat,
  hasAnyStats,
  prisonMonthsOf,
  totalsFromLogs,
  type AddableStat,
  type GameStatKey,
  type GameStatTotals,
  type GameStatType,
  type StatLogKind,
} from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";

// Game Stats: members log their own stats from the "Log stats" button under
// a /profile card, or with /stats. Prison time can wait for staff, and a big
// match needs a screenshot. The card shows a row per game.

type Game = { id: string; name: string; type: GameStatType; stats: string[] };

export async function gameStatsSettings(guildId: string) {
  const s = await prisma.gameStatsSettings.findUnique({ where: { guildId } });
  return {
    enabled: s?.enabled ?? GAME_STATS_DEFAULTS.enabled,
    approvePrison: s?.approvePrison ?? GAME_STATS_DEFAULTS.approvePrison,
    approvalChannelId: s?.approvalChannelId ?? null,
    proofKillThreshold: s?.proofKillThreshold ?? GAME_STATS_DEFAULTS.proofKillThreshold,
  };
}

export async function gameStatsOn(guildId: string): Promise<boolean> {
  return (await isModuleEnabled(guildId, "PROFILE_CARDS")) && (await gameStatsSettings(guildId)).enabled;
}

async function listGames(guildId: string): Promise<Game[]> {
  const rows = await prisma.profileGame.findMany({ where: { guildId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
  return rows.map((g) => ({ id: g.id, name: g.name, type: g.type as GameStatType, stats: g.stats }));
}

// Rebuilds a member's totals for one game from their APPROVED entries.
export async function recomputeTotals(guildId: string, userId: string, gameId: string): Promise<GameStatTotals> {
  const logs = await prisma.playerStatLog.findMany({ where: { guildId, userId, gameId, status: "APPROVED" }, select: { kind: true, data: true, status: true, createdAt: true } });
  const t = totalsFromLogs(logs);
  await prisma.playerGameStat.upsert({
    where: { guildId_userId_gameId: { guildId, userId, gameId } },
    create: { guildId, userId, gameId, ...t },
    update: t,
  });
  return t;
}

async function totalsFor(guildId: string, userId: string, gameId: string): Promise<GameStatTotals> {
  const row = await prisma.playerGameStat.findUnique({ where: { guildId_userId_gameId: { guildId, userId, gameId } } });
  return row ?? recomputeTotals(guildId, userId, gameId);
}

async function addLog(guildId: string, userId: string, gameId: string, kind: StatLogKind, data: Record<string, unknown>, opts: { pending?: boolean; imageUrl?: string | null } = {}) {
  const log = await prisma.playerStatLog.create({
    data: { guildId, userId, gameId, kind, data: data as object, imageUrl: opts.imageUrl ?? null, status: opts.pending ? "PENDING" : "APPROVED" },
  });
  if (!opts.pending) await recomputeTotals(guildId, userId, gameId);
  return log;
}

// What the card shows: up to 3 games with logged stats, the latest logged
// achievements, and how many screenshots they've shared.
export async function cardGameStats(guildId: string, userId: string) {
  if (!(await gameStatsOn(guildId))) return null;
  const games = await listGames(guildId);
  if (!games.length) return null;
  const [totals, achievements, screenshots] = await Promise.all([
    prisma.playerGameStat.findMany({ where: { guildId, userId } }),
    prisma.playerStatLog.findMany({ where: { guildId, userId, kind: "ACHIEVEMENT", status: "APPROVED" }, orderBy: { createdAt: "desc" }, take: 3 }),
    prisma.playerStatLog.count({ where: { guildId, userId, kind: "SCREENSHOT", status: "APPROVED" } }),
  ]);
  const rows = games
    .map((g) => ({ g, t: totals.find((t) => t.gameId === g.id) }))
    .filter((r): r is { g: Game; t: NonNullable<typeof r.t> } => !!r.t && hasAnyStats(r.t))
    .slice(0, MAX_CARD_GAMES)
    .map(({ g, t }) => ({
      name: g.name,
      type: GAME_TYPE_NAMES[g.type],
      cells: cleanGameStatList(g.stats, g.type).map((k) => [GAME_STATS[k].short, formatGameStat(k, t)] as [string, string]),
    }));
  const texts = achievements.map((a) => String((a.data as { text?: string })?.text ?? "")).filter(Boolean);
  return { rows, achievements: texts, screenshots };
}

// ---- The Log stats menu (only the member sees it) ----

async function menuView(guild: Guild, userId: string, gameId?: string, note?: string) {
  const games = await listGames(guild.id);
  if (!games.length) return { content: "No games are set up for stats yet. Ask staff to add some in the dashboard (Economy Hub › Profile Cards › Game Stats).", components: [] };
  const game = games.find((g) => g.id === gameId) ?? games[0];
  const t = await totalsFor(guild.id, userId, game.id);
  const shown = cleanGameStatList(game.stats, game.type);

  const rows: Array<ActionRowBuilder<StringSelectMenuBuilder> | ActionRowBuilder<ButtonBuilder>> = [];
  rows.push(
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId("gstat:game")
        .setPlaceholder("Pick a game")
        .addOptions(games.slice(0, 25).map((g) => ({ label: g.name.slice(0, 100), value: g.id, description: GAME_TYPE_NAMES[g.type], default: g.id === game.id })))
    )
  );
  const main = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`gstat:k:${game.id}`).setLabel("+1 Kill").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`gstat:d:${game.id}`).setLabel("+1 Death").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`gstat:m:${game.id}`).setLabel("Log a match").setEmoji("🎯").setStyle(ButtonStyle.Primary)
  );
  if (game.type === "RP") main.addComponents(new ButtonBuilder().setCustomId(`gstat:p:${game.id}`).setLabel("Prison time").setEmoji("⛓️").setStyle(ButtonStyle.Secondary));
  main.addComponents(new ButtonBuilder().setCustomId(`gstat:a:${game.id}`).setLabel("Achievement").setEmoji("🏆").setStyle(ButtonStyle.Secondary));
  rows.push(main);

  const extra = ADDABLE_STATS.filter((k) => shown.includes(k));
  if (extra.length) {
    rows.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`gstat:more:${game.id}`)
          .setPlaceholder("More stats…")
          .addOptions(extra.map((k) => ({ label: k === "headshot" ? "Set my headshot %" : `Add ${GAME_STATS[k].name.toLowerCase()}`, value: k })))
      )
    );
  }
  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("gstat:s").setLabel("Screenshot").setEmoji("📸").setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId("gstat:done").setLabel("Done").setStyle(ButtonStyle.Secondary)
    )
  );

  const lines = [
    `**📊 Log stats · ${game.name}** (${GAME_TYPE_NAMES[game.type]})`,
    shown.map((k) => `${GAME_STATS[k].name}: **${formatGameStat(k, t)}**`).join(" · "),
    "Taps save straight away. Your card updates the next time it's shown.",
  ];
  if (note) lines.push(`\n${note}`);
  return { content: lines.join("\n"), components: rows };
}

export async function openLogMenu(interaction: ButtonInteraction) {
  const guild = interaction.guild as Guild;
  if (!(await gameStatsOn(guild.id))) {
    await interaction.reply({ content: "Game stats are turned off on this server.", ephemeral: true });
    return;
  }
  await interaction.reply({ ...(await menuView(guild, interaction.user.id)), ephemeral: true });
}

function modal(id: string, title: string, inputs: TextInputBuilder[]) {
  return new ModalBuilder()
    .setCustomId(id)
    .setTitle(title)
    .addComponents(inputs.map((i) => new ActionRowBuilder<TextInputBuilder>().addComponents(i)));
}
const numInput = (id: string, label: string, max: number, required = true) =>
  new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setMaxLength(String(max).length).setRequired(required).setPlaceholder(`0 to ${max}`);

function readInt(v: string, max: number): number | null {
  const s = v.trim();
  if (!s) return 0;
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n > max ? null : n;
}

// Puts prison time in front of staff (or leaves it pending for the dashboard
// when no approval channel is set).
async function sendForApproval(client: Client, guildId: string, logId: string) {
  const s = await gameStatsSettings(guildId);
  if (!s.approvalChannelId) return;
  const log = await prisma.playerStatLog.findUnique({ where: { id: logId } });
  const game = log ? await prisma.profileGame.findUnique({ where: { id: log.gameId } }) : null;
  if (!log || !game) return;
  const channel = await client.channels.fetch(s.approvalChannelId).catch(() => null);
  if (!isSendableChannel(channel)) return;
  const embed = new EmbedBuilder()
    .setColor(0xf0b232)
    .setTitle("Stats waiting for approval")
    .setDescription(`<@${log.userId}> · **${game.name}**\n${describeStatLog(log.kind, log.data)}`)
    .setFooter({ text: "Approved entries count on their profile card." })
    .setTimestamp(log.createdAt);
  if (log.imageUrl) embed.setImage(log.imageUrl);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`gstat:ok:${log.id}`).setLabel("Approve").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`gstat:no:${log.id}`).setLabel("Deny").setStyle(ButtonStyle.Danger)
  );
  const sent = await channel.send({ embeds: [embed], components: [row], allowedMentions: { parse: [] } }).catch(() => null);
  if (sent) await prisma.playerStatLog.update({ where: { id: log.id }, data: { approvalChannelId: channel.id, approvalMessageId: sent.id } });
}

async function logPrison(client: Client, guildId: string, userId: string, gameId: string, months: number, charge: string): Promise<string> {
  const s = await gameStatsSettings(guildId);
  const log = await addLog(guildId, userId, gameId, "PRISON", { months, charge: charge.slice(0, CHARGE_MAX) }, { pending: s.approvePrison });
  if (!s.approvePrison) return `⛓️ Logged ${describeStatLog("PRISON", log.data)}.`;
  await sendForApproval(client, guildId, log.id);
  return `⏳ ${describeStatLog("PRISON", log.data)} was sent to staff. It counts once they approve it.`;
}

function bigMatchNote(kills: number, threshold: number): string | null {
  if (threshold > 0 && kills >= threshold) {
    return `📸 Matches with ${threshold}+ kills need a screenshot. Use **/stats match** and attach it as **proof**. This match wasn't saved.`;
  }
  return null;
}

export async function handleGameStatsComponent(interaction: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction) {
  const guild = interaction.guild;
  if (!guild) return;
  const id = interaction.customId;
  const userId = interaction.user.id;

  // Staff approval buttons.
  if (interaction.isButton() && (id.startsWith("gstat:ok:") || id.startsWith("gstat:no:"))) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: "Only staff who can manage the server can approve stats.", ephemeral: true });
      return;
    }
    const logId = id.slice(9);
    const approve = id.startsWith("gstat:ok:");
    const r = await prisma.playerStatLog.updateMany({ where: { id: logId, guildId: guild.id, status: "PENDING" }, data: { status: approve ? "APPROVED" : "DENIED", reviewedBy: userId } });
    if (!r.count) {
      await interaction.update({ components: [] }).catch(() => null);
      return;
    }
    const log = await prisma.playerStatLog.findUnique({ where: { id: logId } });
    if (log && approve) await recomputeTotals(guild.id, log.userId, log.gameId);
    const old = interaction.message.embeds[0];
    const embed = (old ? EmbedBuilder.from(old) : new EmbedBuilder())
      .setColor(approve ? 0x22c55e : 0xef4444)
      .setTitle(approve ? "Stats approved" : "Stats denied")
      .setFooter({ text: `${approve ? "Approved" : "Denied"} by ${interaction.user.tag}` });
    await interaction.update({ embeds: [embed], components: [] });
    return;
  }

  if (!(await gameStatsOn(guild.id))) {
    await interaction.reply({ content: "Game stats are turned off on this server.", ephemeral: true });
    return;
  }
  const s = await gameStatsSettings(guild.id);
  const [, action, gameId, extra] = id.split(":");
  const game = gameId ? await prisma.profileGame.findFirst({ where: { id: gameId, guildId: guild.id } }) : null;
  const refresh = async (note?: string, gid = gameId) => {
    const view = await menuView(guild, userId, gid, note);
    if (interaction.isModalSubmit() && !interaction.isFromMessage()) await interaction.reply({ ...view, ephemeral: true });
    else await (interaction as ButtonInteraction).update(view);
  };

  if (interaction.isButton() && action === "done") {
    await interaction.update({ content: "✅ Saved. Show your card with **/profile**.", components: [] });
    return;
  }
  if (interaction.isButton() && action === "s") {
    await interaction.reply({ content: "📸 To add a screenshot, use **/stats screenshot**, pick the game and attach the picture.", ephemeral: true });
    return;
  }
  if (interaction.isStringSelectMenu() && action === "game") {
    await refresh(undefined, interaction.values[0]);
    return;
  }
  if (!game) {
    await refresh("That game was removed. Pick another one.");
    return;
  }

  if (interaction.isButton() && (action === "k" || action === "d")) {
    await addLog(guild.id, userId, game.id, "QUICK", { stat: action === "k" ? "kills" : "deaths", n: 1 });
    await refresh(action === "k" ? "✅ +1 kill" : "✅ +1 death");
    return;
  }
  if (interaction.isButton() && action === "m") {
    await interaction.showModal(modal(`gstat:mm:${game.id}`, `Log a match · ${game.name}`.slice(0, 45), [numInput("kills", "Kills", 999), numInput("deaths", "Deaths", 999)]));
    return;
  }
  if (interaction.isButton() && action === "p") {
    await interaction.showModal(
      modal(`gstat:pm:${game.id}`, `Prison time · ${game.name}`.slice(0, 45), [
        numInput("years", "Years", 99, false),
        numInput("months", "Months (0-11)", 11, false),
        new TextInputBuilder().setCustomId("charge").setLabel("Charge (optional)").setStyle(TextInputStyle.Short).setMaxLength(CHARGE_MAX).setRequired(false),
      ])
    );
    return;
  }
  if (interaction.isButton() && action === "a") {
    await interaction.showModal(
      modal(`gstat:am:${game.id}`, `Achievement · ${game.name}`.slice(0, 45), [
        new TextInputBuilder().setCustomId("text").setLabel("What did you do?").setStyle(TextInputStyle.Short).setMaxLength(ACHIEVEMENT_MAX).setRequired(true),
      ])
    );
    return;
  }
  if (interaction.isStringSelectMenu() && action === "more") {
    const stat = interaction.values[0] as AddableStat;
    if (!(ADDABLE_STATS as readonly string[]).includes(stat)) return;
    await interaction.showModal(
      modal(`gstat:om:${game.id}:${stat}`, `${GAME_STATS[stat].name} · ${game.name}`.slice(0, 45), [
        stat === "headshot" ? numInput("n", "Your headshot % right now", 100) : numInput("n", `How many ${GAME_STATS[stat].name.toLowerCase()} to add?`, 9999),
      ])
    );
    return;
  }

  if (interaction.isModalSubmit()) {
    if (action === "mm") {
      const kills = readInt(interaction.fields.getTextInputValue("kills"), 999);
      const deaths = readInt(interaction.fields.getTextInputValue("deaths"), 999);
      if (kills === null || deaths === null) return void (await refresh("⚠️ Kills and deaths must be whole numbers. Nothing was saved."));
      const big = bigMatchNote(kills, s.proofKillThreshold);
      if (big) return void (await refresh(big));
      await addLog(guild.id, userId, game.id, "MATCH", { kills, deaths });
      return void (await refresh(`✅ Logged a match: ${kills} kills, ${deaths} deaths.`));
    }
    if (action === "pm") {
      const years = readInt(interaction.fields.getTextInputValue("years"), 99);
      const months = readInt(interaction.fields.getTextInputValue("months"), 11);
      if (years === null || months === null) return void (await refresh("⚠️ Years must be 0-99 and months 0-11. Nothing was saved."));
      const total = prisonMonthsOf(years, months);
      if (!total) return void (await refresh("⚠️ Add at least 1 month. Nothing was saved."));
      const charge = interaction.fields.getTextInputValue("charge").replace(/\s+/g, " ").trim();
      return void (await refresh(await logPrison(interaction.client, guild.id, userId, game.id, total, charge)));
    }
    if (action === "am") {
      const text = interaction.fields.getTextInputValue("text").replace(/\s+/g, " ").trim().slice(0, ACHIEVEMENT_MAX);
      if (!text) return void (await refresh());
      if (/https?:\/\/|discord\.gg|@everyone|@here|<@/i.test(text)) return void (await refresh("⚠️ Achievements can't have links or mentions."));
      await addLog(guild.id, userId, game.id, "ACHIEVEMENT", { text });
      return void (await refresh(`🏆 Saved: ${text}`));
    }
    if (action === "om" && (ADDABLE_STATS as readonly string[]).includes(extra)) {
      const stat = extra as AddableStat;
      const n = readInt(interaction.fields.getTextInputValue("n"), stat === "headshot" ? 100 : 9999);
      if (n === null || (stat !== "headshot" && n === 0)) return void (await refresh("⚠️ Type a whole number. Nothing was saved."));
      await addLog(guild.id, userId, game.id, "QUICK", { stat, n });
      return void (await refresh(stat === "headshot" ? `✅ Headshot % set to ${n}%.` : `✅ +${n} ${GAME_STATS[stat].name.toLowerCase()}`));
    }
  }
}

// ---- /stats ----

export async function statsAutocomplete(i: AutocompleteInteraction) {
  if (!i.guildId) return void (await i.respond([]).catch(() => null));
  const typed = String(i.options.getFocused()).toLowerCase();
  const games = await listGames(i.guildId);
  const sub = i.options.getSubcommand(false);
  const pool = sub === "jail" ? games.filter((g) => g.type === "RP") : games;
  const hits = pool.filter((g) => g.name.toLowerCase().includes(typed)).slice(0, 25);
  await i.respond(hits.length ? hits.map((g) => ({ name: `${g.name} (${GAME_TYPE_NAMES[g.type]})`.slice(0, 100), value: g.id })) : [{ name: games.length ? "No game matches that" : "No games set up yet", value: "__none" }]).catch(() => null);
}

async function pickGame(interaction: ChatInputCommandInteraction, required = true): Promise<Game | null | undefined> {
  const raw = interaction.options.getString("game", required);
  if (!raw) return undefined;
  const games = await listGames(interaction.guildId as string);
  return games.find((g) => g.id === raw) ?? games.find((g) => g.name.toLowerCase() === raw.toLowerCase()) ?? null;
}

const isImage = (ct: string | null, name: string) => (ct ?? "").startsWith("image/") || /\.(png|jpe?g|gif|webp)$/i.test(name);

export async function runStatsCommand(interaction: ChatInputCommandInteraction) {
  const guild = interaction.guild;
  if (!guild) return;
  const sub = interaction.options.getSubcommand();
  if (!(await gameStatsOn(guild.id))) {
    await interaction.reply({ content: "Game stats are turned off on this server.", ephemeral: true });
    return;
  }
  const userId = interaction.user.id;
  const reply = (content: string) => interaction.reply({ content, ephemeral: true });

  if (sub === "view") {
    const who = interaction.options.getUser("user") ?? interaction.user;
    const only = await pickGame(interaction, false);
    const games = (await listGames(guild.id)).filter((g) => !only || g.id === only.id);
    const totals = await prisma.playerGameStat.findMany({ where: { guildId: guild.id, userId: who.id } });
    const embed = new EmbedBuilder().setColor(0x5865f2).setTitle(`📊 ${who.displayName}'s game stats`);
    for (const g of games.slice(0, 25)) {
      const t = totals.find((x) => x.gameId === g.id);
      if (!t || !hasAnyStats(t)) continue;
      embed.addFields({ name: `${g.name} · ${GAME_TYPE_NAMES[g.type]}`, value: cleanGameStatList(g.stats, g.type).map((k) => `${GAME_STATS[k].name}: **${formatGameStat(k, t)}**`).join("\n") });
    }
    if (!embed.data.fields?.length) embed.setDescription(who.id === userId ? "Nothing logged yet. Tap **Log stats** under your /profile card, or use /stats match." : "Nothing logged yet.");
    await interaction.reply({ embeds: [embed], ephemeral: true });
    return;
  }

  const game = await pickGame(interaction);
  if (!game) return void (await reply("Pick a game from the list. Staff add games in the dashboard."));
  const s = await gameStatsSettings(guild.id);

  if (sub === "kill" || sub === "death") {
    const n = interaction.options.getInteger("amount") ?? 1;
    await addLog(guild.id, userId, game.id, "QUICK", { stat: sub === "kill" ? "kills" : "deaths", n });
    return void (await reply(`✅ +${n} ${sub === "kill" ? "kill" : "death"}${n === 1 ? "" : "s"} in ${game.name}.`));
  }
  if (sub === "match") {
    const kills = interaction.options.getInteger("kills", true);
    const deaths = interaction.options.getInteger("deaths", true);
    const won = interaction.options.getBoolean("won") ?? false;
    const proof = interaction.options.getAttachment("proof");
    if (proof && !isImage(proof.contentType, proof.name)) return void (await reply("The proof has to be a picture."));
    if (s.proofKillThreshold > 0 && kills >= s.proofKillThreshold && !proof) {
      return void (await reply(`📸 Matches with ${s.proofKillThreshold}+ kills need a screenshot. Run it again and attach one as **proof**.`));
    }
    await addLog(guild.id, userId, game.id, "MATCH", { kills, deaths, won }, { imageUrl: proof?.url ?? null });
    return void (await reply(`✅ Logged a ${game.name} match: ${kills} kills, ${deaths} deaths${won ? ", won" : ""}.`));
  }
  if (sub === "jail") {
    if (game.type !== "RP") return void (await reply("Prison time is only for roleplay games."));
    const months = prisonMonthsOf(interaction.options.getInteger("years") ?? 0, interaction.options.getInteger("months") ?? 0);
    if (!months) return void (await reply("Add at least 1 month."));
    const charge = (interaction.options.getString("charge") ?? "").replace(/\s+/g, " ").trim();
    return void (await reply(await logPrison(interaction.client, guild.id, userId, game.id, months, charge)));
  }
  if (sub === "achievement") {
    const text = interaction.options.getString("text", true).replace(/\s+/g, " ").trim().slice(0, ACHIEVEMENT_MAX);
    if (/https?:\/\/|discord\.gg|@everyone|@here|<@/i.test(text)) return void (await reply("Achievements can't have links or mentions."));
    await addLog(guild.id, userId, game.id, "ACHIEVEMENT", { text });
    return void (await reply(`🏆 Saved to your card: ${text}`));
  }
  if (sub === "screenshot") {
    const image = interaction.options.getAttachment("image", true);
    if (!isImage(image.contentType, image.name)) return void (await reply("That has to be a picture."));
    const note = (interaction.options.getString("note") ?? "").replace(/\s+/g, " ").trim().slice(0, ACHIEVEMENT_MAX);
    await addLog(guild.id, userId, game.id, "SCREENSHOT", { note }, { imageUrl: image.url });
    const count = await prisma.playerStatLog.count({ where: { guildId: guild.id, userId, kind: "SCREENSHOT", status: "APPROVED" } });
    return void (await reply(`📸 Screenshot saved. Your card shows ${count} screenshot${count === 1 ? "" : "s"}.`));
  }
  if (sub === "add") {
    const stat = interaction.options.getString("stat", true) as AddableStat;
    if (!(ADDABLE_STATS as readonly string[]).includes(stat)) return void (await reply("Pick a stat from the list."));
    const n = interaction.options.getInteger("amount", true);
    if (stat === "headshot" && n > 100) return void (await reply("Headshot % goes from 0 to 100."));
    await addLog(guild.id, userId, game.id, "QUICK", { stat, n });
    return void (await reply(stat === "headshot" ? `✅ ${game.name} headshot % set to ${n}%.` : `✅ +${n} ${GAME_STATS[stat as GameStatKey].name.toLowerCase()} in ${game.name}.`));
  }
}

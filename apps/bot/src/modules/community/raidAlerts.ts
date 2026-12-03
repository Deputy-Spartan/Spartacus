import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type BaseMessageOptions,
  type ButtonInteraction,
  type MessageActionRowComponentBuilder,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import type { RaidAlert, RaidAlertConfig } from "@prisma/client";
import { RAID_ALERT_COUNTS, RAID_ALERT_UNDO_SECONDS, cleanRaidAlertBases } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { isModuleEnabled } from "../../lib/moduleGate";
import { withLock } from "../../lib/lock";
import { buildSavedEmbedPayload, resolveSavedEmbed } from "../../lib/savedEmbedRender";

// Raid Alerts: members tap the button for the base being raided and the
// defenders role is pinged in the alerts channel right away. "Ask first"
// style is one button that asks which base, how many raiders and a note.

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
type Press = ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;

const RED = 0xda373c;
const GREY = 0x4e5058;
const STYLES: Record<string, ButtonStyle> = { red: ButtonStyle.Danger, green: ButtonStyle.Success, blue: ButtonStyle.Primary, grey: ButtonStyle.Secondary };

// Last alert time per guild + base, for the cooldown.
const lastAlert = new Map<string, number>();

const config = (guildId: string) => prisma.raidAlertConfig.findUnique({ where: { guildId } });
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const hex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? parseInt(c.slice(1), 16) : RED);

// ---- The panel ----

function panelRows(cfg: RaidAlertConfig): Row[] {
  const style = STYLES[cfg.buttonColor] ?? ButtonStyle.Danger;
  if (cfg.style === "ask") {
    return [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId("raid:ask").setLabel("Report a raid").setEmoji("🚨").setStyle(style))];
  }
  const bases = cleanRaidAlertBases(cfg.bases);
  const rows: Row[] = [];
  bases.forEach((name, i) => {
    if (i % 5 === 0) rows.push(new ActionRowBuilder<MessageActionRowComponentBuilder>());
    rows[rows.length - 1].addComponents(new ButtonBuilder().setCustomId(`raid:tap:${i}`).setLabel(name.slice(0, 80)).setEmoji("🚨").setStyle(style));
  });
  return rows;
}

async function panelMessage(guildId: string, cfg: RaidAlertConfig): Promise<BaseMessageOptions> {
  const rows = panelRows(cfg);
  const saved = await resolveSavedEmbed(cfg.savedEmbedId);
  if (saved) {
    const payload = await buildSavedEmbedPayload(guildId, saved);
    const own = (payload.components ?? []).slice(0, 5 - rows.length);
    return { ...payload, components: [...own, ...rows] };
  }
  const embed = new EmbedBuilder().setColor(hex(cfg.embedColor)).setTitle(cfg.panelTitle).setDescription(cfg.panelText);
  return { embeds: [embed], components: rows };
}

// Posts the panel, or updates the one already posted. Returns a problem to
// show on the dashboard, or null when it worked.
export async function syncRaidAlertPanel(client: Client, guildId: string, fresh = false): Promise<string | null> {
  const cfg = await config(guildId);
  if (!cfg?.panelChannelId) return "Pick the channel for the raid buttons first.";
  if (!(await isModuleEnabled(guildId, "RAID_ALERTS"))) return "Turn on Raid Alerts first.";
  const channel = await client.channels.fetch(cfg.panelChannelId).catch(() => null);
  if (!isSendableChannel(channel)) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
  const body = await panelMessage(guildId, cfg);
  const old = cfg.panelMessageId ? await channel.messages.fetch(cfg.panelMessageId).catch(() => null) : null;
  if (old && !fresh && (await old.edit(body).catch(() => null))) return null;
  const sent = await channel.send(body).catch((err) => {
    logError("bot", err, guildId);
    return null;
  });
  if (!sent) return "Discord refused the panel. Check Spartacus can send messages and embeds there.";
  await prisma.raidAlertConfig.update({ where: { guildId }, data: { panelMessageId: sent.id } });
  await old?.delete().catch(() => null);
  return null;
}

// ---- An alert ----

function alertMessage(a: RaidAlert, cfg: RaidAlertConfig | null) {
  const coming = ids(a.coming);
  const embed = new EmbedBuilder()
    .setColor(a.over ? GREY : RED)
    .setTitle(a.over ? "✅ Raid over" : `🚨 Raid on ${a.base}!`.slice(0, 256))
    .addFields(
      { name: "Base", value: a.base, inline: true },
      { name: "Raiders", value: a.count || "Unknown", inline: true },
      { name: "Reported by", value: `<@${a.reporterId}>`, inline: true },
    )
    .setTimestamp(a.createdAt);
  if (a.note) embed.setDescription(`> ${a.note}`);
  if (cfg?.onMyWay !== false) embed.addFields({ name: "On the way", value: coming.length ? coming.map((id) => `<@${id}>`).join(" ").slice(0, 1024) : "Nobody yet" });
  if (a.over) return { embeds: [embed], components: [] };
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>();
  if (cfg?.onMyWay !== false) row.addComponents(new ButtonBuilder().setCustomId(`raid:omw:${a.id}`).setLabel(`On my way (${coming.length})`).setEmoji("🛡️").setStyle(ButtonStyle.Primary));
  row.addComponents(new ButtonBuilder().setCustomId(`raid:over:${a.id}`).setLabel("Raid over").setEmoji("✅").setStyle(ButtonStyle.Success));
  return { embeds: [embed], components: [row] };
}

function canPress(i: Press, cfg: RaidAlertConfig): boolean {
  if (!cfg.pressRoleId) return true;
  const roles = i.member?.roles;
  if (!roles) return false;
  return Array.isArray(roles) ? roles.includes(cfg.pressRoleId) : roles.cache.has(cfg.pressRoleId);
}

// Sends the alert. Returns the alert, or a problem to tell the member.
async function sendAlert(i: Press, cfg: RaidAlertConfig, base: string, count: string | null, note: string | null): Promise<RaidAlert | string> {
  if (!cfg.alertChannelId || !cfg.roleId) return "⚠️ Raid alerts aren't set up yet. Ask staff to pick the alerts channel and role.";
  const key = `${cfg.guildId}:${base.toLowerCase()}`;
  const wait = cfg.cooldownSeconds * 1000 - (Date.now() - (lastAlert.get(key) ?? 0));
  if (cfg.cooldownSeconds && wait > 0) return `⏳ **${base}** was just alerted. You can press again in ${Math.ceil(wait / 1000)}s.`;
  const channel = await i.client.channels.fetch(cfg.alertChannelId).catch(() => null);
  if (!isSendableChannel(channel)) return "⚠️ Spartacus can't post in the alerts channel. Ask staff to check its permissions.";
  lastAlert.set(key, Date.now());
  const alert = await prisma.raidAlert.create({ data: { guildId: cfg.guildId, base, count, note, reporterId: i.user.id, channelId: channel.id } });
  const sent = await channel
    .send({ content: `<@&${cfg.roleId}>`, allowedMentions: { roles: [cfg.roleId] }, ...alertMessage(alert, cfg) })
    .catch((err) => {
      logError("bot", err, cfg.guildId);
      return null;
    });
  if (!sent) {
    lastAlert.delete(key);
    await prisma.raidAlert.delete({ where: { id: alert.id } }).catch(() => null);
    return "⚠️ Discord refused the alert. Ask staff to check Spartacus can post and mention roles in the alerts channel.";
  }
  return prisma.raidAlert.update({ where: { id: alert.id }, data: { messageId: sent.id } });
}

function sentReply(cfg: RaidAlertConfig, a: RaidAlert, askCount: boolean) {
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>();
  if (askCount) for (const v of RAID_ALERT_COUNTS) row.addComponents(new ButtonBuilder().setCustomId(`raid:cnt:${a.id}:${v}`).setLabel(v).setStyle(a.count === v ? ButtonStyle.Primary : ButtonStyle.Secondary));
  if (cfg.undo) row.addComponents(new ButtonBuilder().setCustomId(`raid:undo:${a.id}`).setLabel("Undo").setEmoji("↩️").setStyle(ButtonStyle.Secondary));
  const lines = [`✅ Sent! <@&${cfg.roleId}> pinged in <#${cfg.alertChannelId}>.`];
  if (askCount) lines.push(a.count ? `👍 Raiders: **${a.count}**` : "How many raiders?");
  return { content: lines.join("\n"), components: row.components.length ? [row] : [] };
}

async function refreshAlert(client: Client, a: RaidAlert) {
  if (!a.messageId) return;
  const channel = await client.channels.fetch(a.channelId).catch(() => null);
  if (!isSendableChannel(channel)) return;
  const msg = await channel.messages.fetch(a.messageId).catch(() => null);
  await msg?.edit(alertMessage(a, await config(a.guildId))).catch(() => null);
}

// ---- Clicks ----

export async function handleRaidAlert(i: Press) {
  const guildId = i.guildId!;
  const [, action, id, value] = i.customId.split(":");

  // Ask first: the form came back.
  if (i.isModalSubmit() && i.customId.startsWith("raidask:")) {
    const cfg = await config(guildId);
    if (!cfg) return void (await i.reply({ content: "⚠️ Raid alerts aren't set up.", ephemeral: true }));
    const base = cleanRaidAlertBases(cfg.bases)[Number(i.customId.split(":")[1])];
    if (!base) return void (await i.reply({ content: "That base was removed. Try again.", ephemeral: true }));
    await i.deferReply({ ephemeral: true });
    const count = i.fields.getTextInputValue("count").trim().slice(0, 20) || null;
    const note = i.fields.getTextInputValue("note").trim().slice(0, 500) || null;
    const res = await sendAlert(i, cfg, base, count, note);
    if (typeof res === "string") return void (await i.editReply(res));
    await i.editReply(sentReply(cfg, res, false));
    return;
  }

  if (action === "tap" || action === "ask" || action === "pick") {
    const cfg = await config(guildId);
    if (!cfg) return void (await i.reply({ content: "⚠️ Raid alerts aren't set up.", ephemeral: true }));
    if (!canPress(i, cfg)) return void (await i.reply({ content: `🔒 Only <@&${cfg.pressRoleId}> can send raid alerts.`, ephemeral: true, allowedMentions: { parse: [] } }));
    const bases = cleanRaidAlertBases(cfg.bases);

    if (action === "ask" && i.isButton()) {
      const menu = new StringSelectMenuBuilder()
        .setCustomId("raid:pick")
        .setPlaceholder("Which base is being raided?")
        .addOptions(bases.map((b, n) => ({ label: b.slice(0, 100), value: String(n), emoji: "🚨" })));
      await i.reply({ content: "Which base?", components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(menu)], ephemeral: true });
      return;
    }

    if (action === "pick" && i.isStringSelectMenu()) {
      const n = Number(i.values[0]);
      const modal = new ModalBuilder()
        .setCustomId(`raidask:${n}`)
        .setTitle(`Raid on ${bases[n] ?? "base"}`.slice(0, 45))
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("count").setLabel("How many raiders?").setPlaceholder("1-2, 3-5, 6+").setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(20)),
          new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("note").setLabel("Anything else?").setPlaceholder("Coming from the north side").setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(500)),
        );
      await i.showModal(modal);
      return;
    }

    if (action === "tap") {
      const base = bases[Number(id)];
      if (!base) return void (await i.reply({ content: "That base was removed. The panel will update soon.", ephemeral: true }));
      await i.deferReply({ ephemeral: true });
      const res = await sendAlert(i, cfg, base, null, null);
      if (typeof res === "string") return void (await i.editReply(res));
      await i.editReply(sentReply(cfg, res, true));
    }
    return;
  }

  if (!i.isButton() || !id) return;

  await withLock(`raid:${id}`, async () => {
    const a = await prisma.raidAlert.findUnique({ where: { id } });
    if (!a || a.guildId !== guildId) return void (await i.reply({ content: "That alert is already gone.", ephemeral: true }));
    const cfg = await config(guildId);

    if (action === "cnt") {
      if (a.reporterId !== i.user.id) return void (await i.reply({ content: "Only the person who sent the alert can change it.", ephemeral: true }));
      const updated = await prisma.raidAlert.update({ where: { id }, data: { count: (RAID_ALERT_COUNTS as readonly string[]).includes(value) ? value : null } });
      if (cfg) await i.update(sentReply(cfg, updated, true));
      else await i.deferUpdate();
      await refreshAlert(i.client, updated);
      return;
    }

    if (action === "undo") {
      if (a.reporterId !== i.user.id) return void (await i.reply({ content: "Only the person who sent the alert can undo it.", ephemeral: true }));
      if (Date.now() - a.createdAt.getTime() > RAID_ALERT_UNDO_SECONDS * 1000) {
        await i.update({ content: "⏱️ Too late to undo. Tap ✅ Raid over on the alert instead.", components: [] });
        return;
      }
      if (a.messageId) {
        const channel = await i.client.channels.fetch(a.channelId).catch(() => null);
        if (isSendableChannel(channel)) await channel.messages.delete(a.messageId).catch(() => null);
      }
      await prisma.raidAlert.delete({ where: { id } });
      lastAlert.delete(`${guildId}:${a.base.toLowerCase()}`);
      await i.update({ content: "↩️ Alert taken back.", components: [] });
      return;
    }

    if (action === "omw") {
      if (a.over) return void (await i.deferUpdate());
      const coming = ids(a.coming);
      const next = coming.includes(i.user.id) ? coming.filter((x) => x !== i.user.id) : [...coming, i.user.id];
      const updated = await prisma.raidAlert.update({ where: { id }, data: { coming: next } });
      await i.update(alertMessage(updated, cfg));
      return;
    }

    if (action === "over") {
      const updated = await prisma.raidAlert.update({ where: { id }, data: { over: true } });
      await i.update(alertMessage(updated, cfg));
    }
  });
}

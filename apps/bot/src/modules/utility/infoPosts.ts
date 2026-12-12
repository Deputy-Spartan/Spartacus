import cron from "node-cron";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Client,
  type ModalSubmitInteraction,
} from "discord.js";
import type { InfoPost } from "@prisma/client";
import { INFO_FIELDS_MAX, INFO_FIELD_STYLES, cleanGameIntel, cleanInfoTimer, infoFieldInline, infoFieldValue, infoTimerText, parseSpan, type ClanServer, type InfoField, type InfoTimer } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { withLock } from "../../lib/lock";
import { NOT_ALLOWED, mayUpdate } from "../../lib/canUpdate";
import { clanServerStart } from "./timerPosts";

// Info Board (Posts & Stats › Info Board): a big heading, then an embed of
// headings and the words under them, and an optional timer at the top.
// ✏️ Update opens a pop-up with one box per heading (only the words change);
// ⏱️ Set timer fixes the clock; 🔄 Start at 0 restarts a count-up timer.
// Button ids: ipost:edit|timer|zero:<id>  Pop-ups: ipost:save|tset:<id>

const labelFor = (f: InfoField) => {
  const hint = INFO_FIELD_STYLES.find((s) => s.id === f.style)?.hint;
  const tail = hint ? ` (${hint})` : "";
  return (f.name.slice(0, 45 - tail.length) + tail).slice(0, 45);
};
const fieldsOf = (p: InfoPost) => ((Array.isArray(p.fields) ? p.fields : []) as unknown as InfoField[]).slice(0, INFO_FIELDS_MAX);
const timerOf = (p: InfoPost): InfoTimer => {
  const t = cleanInfoTimer(p.timer);
  return typeof t === "string" ? { on: false, label: "", mode: "up", at: null, followClan: false } : t;
};

export function infoPostBody(p: InfoPost, now = Date.now()) {
  const timer = timerOf(p);
  const tt = infoTimerText(timer, now);
  const embed = new EmbedBuilder()
    .setColor(parseInt((p.color || "#5865f2").slice(1), 16))
    .addFields(fieldsOf(p).map((f) => ({ name: `__${f.name}__`.slice(0, 256), value: infoFieldValue(f.value, f.style), inline: infoFieldInline(f.value, f.style) })))
    .setFooter({ text: p.footer ? `${p.footer} · Updated` : "Updated" })
    .setTimestamp(p.updatedAt);
  if (tt) embed.setDescription(tt.text);
  if (p.logoUrl) embed.setThumbnail(p.logoUrl);
  if (p.bannerUrl) embed.setImage(p.bannerUrl);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`ipost:edit:${p.id}`).setLabel("Update").setEmoji("✏️").setStyle(ButtonStyle.Secondary));
  if (tt) row.addComponents(new ButtonBuilder().setCustomId(`ipost:timer:${p.id}`).setLabel("Set timer").setEmoji("⏱️").setStyle(ButtonStyle.Secondary));
  if (tt && timer.mode === "up") row.addComponents(new ButtonBuilder().setCustomId(`ipost:zero:${p.id}`).setLabel("Start at 0").setEmoji("🔄").setStyle(ButtonStyle.Secondary));
  return { body: { content: p.title ? `# ${p.title}` : "", embeds: [embed], components: [row], allowedMentions: { parse: [] as [] } }, clock: tt?.clock ?? null };
}

/** Posts the board, or edits the one already posted. Returns a problem, or null. */
export async function syncInfoPost(client: Client, id: string): Promise<string | null> {
  return withLock(`ipost:${id}`, async () => {
    const p = await prisma.infoPost.findUnique({ where: { id } });
    if (!p) return "That board is gone.";
    const channel = await client.channels.fetch(p.channelId).catch(() => null);
    if (!isSendableChannel(channel)) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
    const { body, clock } = infoPostBody(p);
    if (p.messageId) {
      const ok = await channel.messages.edit(p.messageId, body).then(() => true).catch(() => false);
      if (ok) {
        await prisma.infoPost.update({ where: { id }, data: { lastClock: clock } });
        return null;
      }
    }
    const sent = await channel.send(body).catch((e: Error) => e);
    if (sent instanceof Error) return `Discord said no: ${sent.message}`;
    await prisma.infoPost.update({ where: { id }, data: { messageId: sent.id, lastClock: clock } });
    return null;
  });
}

/** Takes the board down from Discord (the dashboard deletes the row). */
export async function removeInfoPost(client: Client, id: string): Promise<void> {
  const p = await prisma.infoPost.findUnique({ where: { id } });
  if (!p?.messageId) return;
  const channel = await client.channels.fetch(p.channelId).catch(() => null);
  if (isSendableChannel(channel)) await channel.messages.delete(p.messageId).catch(() => null);
}

async function saveTimer(i: ButtonInteraction | ModalSubmitInteraction, p: InfoPost, at: Date, done: string) {
  await i.deferReply({ ephemeral: true });
  await prisma.infoPost.update({ where: { id: p.id }, data: { timer: { ...timerOf(p), at: at.toISOString() } as unknown as object } });
  const problem = await syncInfoPost(i.client, p.id).catch(() => "Something went wrong updating the board.");
  await i.editReply({ content: problem ? `⚠️ Saved, but ${problem}` : done });
}

export async function handleInfoPost(i: ButtonInteraction | ModalSubmitInteraction) {
  const [, what, id] = i.customId.split(":");
  const p = id ? await prisma.infoPost.findUnique({ where: { id } }) : null;
  if (!p || p.guildId !== i.guildId) return void (await i.reply({ content: "This board isn't set up anymore.", ephemeral: true }));
  if (!mayUpdate(i, p.editRoleIds)) return void (await i.reply({ content: NOT_ALLOWED, ephemeral: true }));
  const fields = fieldsOf(p);
  const timer = timerOf(p);

  if (what === "edit" && i.isButton()) {
    const modal = new ModalBuilder()
      .setCustomId(`ipost:save:${p.id}`)
      .setTitle((p.title ? `Update ${p.title}` : "Update the board").slice(0, 45))
      .addComponents(
        fields.map((f, n) => {
          const box = new TextInputBuilder()
            .setCustomId(`f${n}`)
            // The label says how it will look, since a pop-up can't show bold.
            .setLabel(labelFor(f))
            .setPlaceholder("Tip: **bold**  *italic*  __underline__")
            .setStyle(f.value.includes("\n") || f.value.length > 60 ? TextInputStyle.Paragraph : TextInputStyle.Short)
            .setRequired(false)
            .setMaxLength(1000);
          if (f.value) box.setValue(f.value.slice(0, 1000));
          return new ActionRowBuilder<TextInputBuilder>().addComponents(box);
        }),
      );
    return void (await i.showModal(modal));
  }

  if (what === "save" && i.isModalSubmit()) {
    await i.deferReply({ ephemeral: true });
    const next = fields.map((f, n) => ({ ...f, value: (i.fields.getTextInputValue(`f${n}`) ?? "").replace(/\r/g, "").trim().slice(0, 1000) }));
    await prisma.infoPost.update({ where: { id: p.id }, data: { fields: next as unknown as object, updatedAt: new Date() } });
    const problem = await syncInfoPost(i.client, p.id).catch((e) => {
      logError("bot", e, p.guildId);
      return "Something went wrong updating the board.";
    });
    return void (await i.editReply({ content: problem ? `⚠️ Saved, but ${problem}` : "✅ Updated. Only the words under each heading changed." }));
  }

  if (!timer.on || !timer.at) return void (await i.reply({ content: "This board has no timer. Turn it on from the dashboard.", ephemeral: true }));
  const up = timer.mode === "up";

  if (what === "timer" && i.isButton()) {
    const tt = infoTimerText(timer);
    const box = new TextInputBuilder()
      .setCustomId("span")
      .setLabel(up ? "How long has it been going?" : "How long is left?")
      .setPlaceholder("Like 6d 19h 6m, 2h 30m, or 45m")
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(20);
    if (tt && tt.clock !== "Time's up") box.setValue(tt.clock.replace(/ left$/, ""));
    const modal = new ModalBuilder().setCustomId(`ipost:tset:${p.id}`).setTitle(`Set ${timer.label}`.replace(/:$/, "").slice(0, 45)).addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(box));
    return void (await i.showModal(modal));
  }
  if (what === "tset" && i.isModalSubmit()) {
    const ms = parseSpan(i.fields.getTextInputValue("span"));
    if (ms == null) return void (await i.reply({ content: "Type it like 6d 19h 6m, 2h 30m, or 45m.", ephemeral: true }));
    return void (await saveTimer(i, p, new Date(up ? Date.now() - ms : Date.now() + ms), "✅ Timer set. It counts on from there."));
  }
  if (what === "zero" && i.isButton() && up) return void (await saveTimer(i, p, new Date(), "✅ Timer started over at 0."));
}

// ---- The board timers: the clock once a minute, and following the clan server ----

async function tickBoards(client: Client) {
  const rows = await prisma.infoPost.findMany({ where: { messageId: { not: null } }, take: 500 });
  const now = Date.now();
  for (const p of rows) {
    const tt = infoTimerText(timerOf(p), now);
    if (!tt || tt.clock === p.lastClock) continue;
    await syncInfoPost(client, p.id).catch((e) => logError("bot", e, p.guildId));
  }
}

async function followClanServers(client: Client) {
  const rows = await prisma.infoPost.findMany({ take: 500 });
  const clans = new Map<string, ClanServer | null>();
  for (const p of rows) {
    const t = timerOf(p);
    if (!t.on || !t.followClan) continue;
    if (!clans.has(p.guildId)) {
      const cfg = await prisma.gameIntelConfig.findUnique({ where: { guildId: p.guildId } }).catch(() => null);
      clans.set(p.guildId, cleanGameIntel((cfg ?? {}) as unknown as Record<string, unknown>).clanServer);
    }
    const srv = await clanServerStart(clans.get(p.guildId) ?? null);
    if (!srv || srv.id === p.timerClanId) continue;
    await prisma.infoPost.update({ where: { id: p.id }, data: { timer: { ...t, at: new Date(srv.startTs).toISOString() } as unknown as object, timerClanId: srv.id } });
    await syncInfoPost(client, p.id).catch((e) => logError("bot", e, p.guildId));
  }
}

export function startInfoBoardJob(client: Client) {
  cron.schedule("* * * * *", () => void tickBoards(client).catch((e) => logError("bot", e)));
  cron.schedule("*/5 * * * *", () => void followClanServers(client).catch((e) => logError("bot", e)));
}

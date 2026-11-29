import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type ButtonInteraction, type StringSelectMenuInteraction } from "discord.js";
import { cleanSlotPlatforms, isValidTimezone, occursOn, SCHEDULE_PLATFORM_NAMES, startOnDate } from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";

// Under this week's schedule post: tap a day (button or "Pick a day…") to see
// its streams privately, in your own time zone, with "Add to Google Calendar"
// and "Remind me" (a DM 15 minutes before).

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const REMIND_BEFORE_MS = 15 * 60_000;

// "20261130T030000Z" for calendar links.
const calStamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export async function handleScheduleInteraction(interaction: ButtonInteraction | StringSelectMenuInteraction) {
  if (!interaction.guildId) return;
  if (!(await isModuleEnabled(interaction.guildId, "STREAM_SCHEDULE"))) {
    await interaction.reply({ content: "The stream schedule is switched off on this server.", ephemeral: true });
    return;
  }
  const id = interaction.customId;
  if (id.startsWith("sched:remind:")) return remind(interaction as ButtonInteraction);
  const date = interaction.isStringSelectMenu() ? interaction.values[0] : id.slice("sched:day:".length);
  if (!DATE.test(date ?? "")) return;

  const [config, slots] = await Promise.all([
    prisma.streamExtrasConfig.findUnique({ where: { guildId: interaction.guildId } }),
    prisma.streamSlot.findMany({ where: { guildId: interaction.guildId } }),
  ]);
  const tz = config && isValidTimezone(config.scheduleTimezone) ? config.scheduleTimezone : "UTC";
  const todays = slots
    .filter((s) => occursOn(s, date))
    .map((s) => ({ s, at: startOnDate(tz, s, date) }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const title = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" });

  if (!todays.length) {
    await interaction.reply({ content: `📅 **${title}**\nNo stream that day anymore.`, ephemeral: true });
    return;
  }
  const streamers = await prisma.scheduleStreamer.findMany({ where: { guildId: interaction.guildId }, select: { id: true, color: true } });
  const color = streamers.find((x) => x.id === todays[0].s.streamerId)?.color ?? "#FF7A1A";

  const lines = todays.map(({ s, at }) => {
    const unix = Math.floor(at.getTime() / 1000);
    const game = s.title || "";
    const links = cleanSlotPlatforms(s.platforms)
      .filter((p) => p.link)
      .map((p) => `[${SCHEDULE_PLATFORM_NAMES[p.platform]}](${p.link})`);
    return [
      `### <t:${unix}:t> · <t:${unix}:R>`,
      s.streamTitle || game || s.streamer,
      `-# ${[game && game !== s.streamTitle ? `🎮 ${game}` : "", s.streamer].filter(Boolean).join(" · ")}`,
      s.message ? `-# 💬 ${s.message.replace(/\s*\n\s*/g, " ").slice(0, 120)}` : "",
      links.length ? links.join(" · ") : "",
    ]
      .filter(Boolean)
      .join("\n");
  });
  const embed = new EmbedBuilder()
    .setColor(color as `#${string}`)
    .setTitle(`📅 ${title}`)
    .setDescription(`${lines.join("\n\n")}\n\n-# Times are in your own time zone.`.slice(0, 4096));

  // Per stream: add it to Google Calendar, or get a DM before it starts.
  const rows = todays.slice(0, 5).map(({ s, at }) => {
    const end = new Date(at.getTime() + s.durationMin * 60_000);
    const link = cleanSlotPlatforms(s.platforms).find((p) => p.link)?.link ?? s.link ?? "";
    const google =
      "https://calendar.google.com/calendar/render?" +
      new URLSearchParams({
        action: "TEMPLATE",
        text: `🔴 ${s.streamer} live${s.streamTitle ? `: ${s.streamTitle}` : ""}`,
        dates: `${calStamp(at)}/${calStamp(end)}`,
        details: [s.title ? `Playing ${s.title}` : "", link].filter(Boolean).join("\n"),
      }).toString();
    const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(at);
    const many = todays.length > 1;
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setEmoji("📅").setLabel(many ? `Add ${time}` : "Add to Google Calendar").setURL(google.slice(0, 512))
    );
    if (at.getTime() - REMIND_BEFORE_MS > Date.now()) {
      row.addComponents(new ButtonBuilder().setCustomId(`sched:remind:${s.id}:${Math.floor(at.getTime() / 1000)}`).setStyle(ButtonStyle.Secondary).setEmoji("🔔").setLabel(many ? `Remind me (${time})` : "Remind me"));
    }
    return row;
  });
  await interaction.reply({ embeds: [embed], components: rows, ephemeral: true });
}

// A DM 15 minutes before the stream (through the bot's reminders).
async function remind(interaction: ButtonInteraction) {
  const [, , slotId, unixRaw] = interaction.customId.split(":");
  const at = new Date(Number(unixRaw) * 1000);
  const slot = await prisma.streamSlot.findUnique({ where: { id: slotId } });
  if (!slot || slot.guildId !== interaction.guildId || !Number.isFinite(at.getTime())) {
    await interaction.reply({ content: "That stream isn't on the schedule anymore.", ephemeral: true });
    return;
  }
  const remindAt = new Date(at.getTime() - REMIND_BEFORE_MS);
  if (remindAt.getTime() <= Date.now()) {
    await interaction.reply({ content: "It starts in less than 15 minutes, so there's no time for a reminder. Head over now!", ephemeral: true });
    return;
  }
  const link = cleanSlotPlatforms(slot.platforms).find((p) => p.link)?.link ?? slot.link ?? "";
  const message = `🔴 **${slot.streamer}** goes live in 15 minutes${slot.streamTitle ? `: ${slot.streamTitle}` : ""}${slot.title ? ` (${slot.title})` : ""}${link ? `\n${link}` : ""}`.slice(0, 1000);
  const already = await prisma.reminder.findFirst({ where: { userId: interaction.user.id, remindAt, message } });
  if (!already) {
    await prisma.reminder.create({ data: { userId: interaction.user.id, guildId: interaction.guildId, channelId: interaction.channelId, message, remindAt } });
  }
  await interaction.reply({ content: `🔔 Got it. I'll DM you <t:${Math.floor(remindAt.getTime() / 1000)}:R>, 15 minutes before it starts.`, ephemeral: true });
}

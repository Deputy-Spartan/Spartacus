import { Events, GuildMember, ButtonInteraction, escapeMarkdown } from "discord.js";
import { prisma } from "../lib/prisma";
import { isModuleEnabled } from "../lib/moduleGate";
import { buildWelcomePayload } from "../modules/community/welcomeRender";
import { claimEvent, sweepEventClaims } from "../lib/eventClaims";

export const name = Events.GuildMemberAdd;

// A gateway reconnect/resume around the moment someone joins (or, during a
// deploy, a brief overlap between the outgoing and incoming bot instance)
// can deliver the same join event twice. This makes the welcome send
// idempotent per join — keyed by member+guild+their actual join timestamp,
// so a genuine rejoin later (a new joinedTimestamp) still welcomes them
// again, only a true duplicate delivery of the same join is skipped.
const recentlyWelcomed = new Set<string>();
const DEDUPE_MS = 15_000;

export async function execute(member: GuildMember) {
  const dedupeKey = `${member.guild.id}:${member.id}:${member.joinedTimestamp ?? 0}`;
  if (recentlyWelcomed.has(dedupeKey)) return;
  recentlyWelcomed.add(dedupeKey);
  setTimeout(() => recentlyWelcomed.delete(dedupeKey), DEDUPE_MS);

  const enabled = await isModuleEnabled(member.guild.id, "WELCOME");
  if (!enabled) return;

  const config = await prisma.welcomeConfig.findUnique({ where: { guildId: member.guild.id } });
  if (!config?.channelId) return;

  const channel = await member.guild.channels.fetch(config.channelId).catch(() => null);
  if (!channel?.isTextBased()) return;

  // The in-memory check above only covers this copy of the bot; this one covers a deploy overlap.
  if (!(await claimEvent(`welcome:${dedupeKey}`))) return;
  void sweepEventClaims();
  const payload = await buildWelcomePayload(member.guild, config, member);
  await channel.send(payload);
}

// The built-in Discord "Wave" sticker (Wumpus waving), the same one Discord's own wave-to-say-hi uses.
const WAVE_STICKER_ID = "749054660769218631";
const WAVED_LINE = /\n?-# 👋 Waved: [^\n]*$/;
const COUNT_SUFFIX = / · \d+$/;
const WAVE_KEEP_DAYS = 30;

// A member clicks a greeting's wave button to welcome whoever just joined —
// purely social, doesn't touch roles or settings, so any member can use it
// (not just staff). What it does is the server's pick on the dashboard's
// Wave button step (WelcomeConfig.wavePost/waveCount/waveDm/waveReact, any
// mix). Each member waves once per welcome post.
export async function handleWave(interaction: ButtonInteraction, targetUserId: string) {
  if (interaction.user.id === targetUserId) {
    await interaction.reply({ content: "You can't wave at yourself! 😄", ephemeral: true });
    return;
  }
  const guildId = interaction.guildId!;
  const message = interaction.message;
  const config = await prisma.welcomeConfig.findUnique({ where: { guildId } });
  const on = {
    post: config?.wavePost ?? false,
    count: config?.waveCount ?? true,
    dm: config?.waveDm ?? true,
    react: config?.waveReact ?? false,
  };

  const fresh = await prisma.welcomeWave
    .create({ data: { guildId, messageId: message.id, userId: interaction.user.id } })
    .then(() => true)
    .catch(() => false);
  if (!fresh) {
    await interaction.reply({ content: `You already waved at <@${targetUserId}>! 👋`, ephemeral: true });
    return;
  }
  if (Math.random() < 0.02) {
    void prisma.welcomeWave.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - WAVE_KEEP_DAYS * 86_400_000) } } }).catch(() => null);
  }

  const thanks = `👋 You waved to welcome <@${targetUserId}>!`;
  if (on.count) {
    const waves = await prisma.welcomeWave.findMany({ where: { messageId: message.id }, orderBy: { createdAt: "asc" }, select: { userId: true } });
    const shown = waves.slice(0, 20).map((w) => `<@${w.userId}>`).join(", ");
    const more = waves.length > 20 ? ` +${waves.length - 20} more` : "";
    const base = (message.content ?? "").replace(WAVED_LINE, "");
    const content = [base, `-# 👋 Waved: ${shown}${more}`].filter(Boolean).join("\n").slice(0, 2000);
    const components = message.components.map((row) => {
      const json = row.toJSON() as unknown as { components: Array<Record<string, unknown>> };
      return {
        ...json,
        components: json.components.map((c) =>
          c.custom_id === interaction.customId && typeof c.label === "string"
            ? { ...c, label: `${c.label.replace(COUNT_SUFFIX, "")} · ${waves.length}`.slice(0, 80) }
            : c
        ),
      };
    });
    // Editing never pings, and allowedMentions keeps it that way for the names listed.
    await interaction.update({ content, components: components as never, allowedMentions: { parse: [] } }).catch(() => null);
    await interaction.followUp({ content: thanks, ephemeral: true }).catch(() => null);
  } else {
    await interaction.reply({ content: thanks, ephemeral: true });
  }

  const who = escapeMarkdown((interaction.member as GuildMember | null)?.displayName ?? interaction.user.globalName ?? interaction.user.username);

  const channel = interaction.channel;
  if (on.post && channel?.isSendable()) {
    const post = {
      content: `👋 **${who}** waved at <@${targetUserId}>!`,
      reply: { messageReference: message.id, failIfNotExists: false },
      allowedMentions: { users: [targetUserId], repliedUser: false },
    };
    // The sticker is a bonus: if Discord refuses it, post the words alone.
    const sent = await channel.send({ ...post, stickers: [WAVE_STICKER_ID] }).then(() => true, () => false);
    if (!sent) await channel.send(post).catch(() => null);
  }

  if (on.dm) {
    const user = await interaction.client.users.fetch(targetUserId).catch(() => null);
    await user?.send(`👋 **${who}** waved at you in **${escapeMarkdown(interaction.guild?.name ?? "the server")}**! Come say hi: ${message.url}`).catch(() => null);
  }

  if (on.react) await message.react("👋").catch(() => null);
}

// Tracks the member for the Rules reminder job (apps/bot/src/jobs/rulesGateReminder.ts)
// so it can nudge whoever hasn't agreed yet without scanning the whole member list.
// Deleted the moment they agree (see modules/security/rulesGate.ts).
export async function onMemberJoin(member: GuildMember) {
  const enabled = await isModuleEnabled(member.guild.id, "RULES_GATE");
  if (!enabled) return;

  const settings = await prisma.rulesGateSettings.findUnique({ where: { guildId: member.guild.id } });
  if (!settings?.channelId || !settings.roleId) return;

  await prisma.rulesGatePendingMember
    .upsert({
      where: { guildId_userId: { guildId: member.guild.id, userId: member.id } },
      create: { guildId: member.guild.id, userId: member.id },
      update: { joinedAt: new Date(), remindedAt: null },
    })
    .catch(() => null);
}

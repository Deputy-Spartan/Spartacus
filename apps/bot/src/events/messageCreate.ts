import { countMessageActivity } from "../jobs/messageActivity";
import { Events, Message } from "discord.js";
import { isModuleEnabled } from "../lib/moduleGate";
import { checkAutomod, handleViolation, type AutomodConfig } from "../modules/moderation/automod";
import { awardMessageXp } from "../modules/leveling/xp";
import { grantLevelRoles } from "../modules/leveling/levelRoles";
import { prisma } from "../lib/prisma";
import { customCommandCache } from "../lib/cache";
import { buildStickyPayload } from "../lib/stickyRender";
import { resolveSavedEmbed } from "../lib/savedEmbedRender";
import { isSendableChannel } from "../lib/channels";
import { awardMessageEarnings } from "../lib/economy";
import { checkCountingMessage } from "../modules/games/countingGame";
import { awardAchievement, checkCustomAchievements } from "../lib/achievements";
import { isOwner } from "../lib/owner";

export const name = Events.MessageCreate;

// A brief overlap between the outgoing and incoming bot instance during a
// deploy (or a gateway resume) can deliver the same message event to more
// than one live connection, running every side effect below twice — double
// XP, double currency, and a prefix command like !lfg replying twice. Same
// dedupe shape as guildMemberAdd/Remove, keyed by the message's own id
// since that's unique and stable across any duplicate delivery.
const recentlyProcessed = new Set<string>();
const DEDUPE_MS = 15_000;

export async function execute(message: Message) {
  if (message.author.bot || !message.guildId) return;
  if (recentlyProcessed.has(message.id)) return;
  recentlyProcessed.add(message.id);
  setTimeout(() => recentlyProcessed.delete(message.id), DEDUPE_MS);

  // Members' replies in the ROB RUN Tool update post (when that switch is on).
  if (message.channel.isThread()) {
    const { guardUpdatePostReply } = await import("../modules/tools/robRunToolPosts");
    if (await guardUpdatePostReply(message)) return;
    // Read-only forum posts (Server Tools › Forums).
    const { guardReadOnlyPost } = await import("../modules/tools/readOnlyPosts");
    if (await guardReadOnlyPost(message).catch(() => false)) return;
  }

  // Never registered with Discord (see setupTestServer.ts for why) — the
  // only way this is ever reachable at all is typing the exact phrase, and
  // it only does anything for the owner's own account.
  if (message.content.trim() === "!setup-test-server" && isOwner(message.author.id)) {
    const { runSetupTestServer } = await import("../modules/owner/setupTestServer");
    await runSetupTestServer(message);
    return;
  }
  // Same rules: owner only, and never registered with Discord.
  if (message.content.trim() === "!setup-test-modules" && isOwner(message.author.id)) {
    const { runSetupTestModules } = await import("../modules/owner/setupTestModules");
    await runSetupTestModules(message);
    return;
  }

  // A Player Report's own dedicated channel — every message there is
  // appended to the report's transcript so it's preserved even once the
  // channel is closed/deleted. Gated on the module being on so this lookup
  // isn't run for every message in the server.
  if (await isModuleEnabled(message.guildId, "PLAYER_REPORTS")) {
    const { appendReportTranscript } = await import("../modules/moderation/playerReports");
    await appendReportTranscript(message.channelId, message);
  }

  // --- Moderation / automod ---
  if (await isModuleEnabled(message.guildId, "MODERATION")) {
    const toggle = await prisma.moduleToggle.findUnique({
      where: { guildId_key: { guildId: message.guildId, key: "MODERATION" } },
    });
    const config = (toggle?.config as AutomodConfig) ?? {};

    const immuneRoleIds = Array.isArray(config.immuneRoleIds) ? config.immuneRoleIds : [];
    const isImmune = message.member && immuneRoleIds.some((roleId) => message.member!.roles.cache.has(roleId));

    const violation = !isImmune && checkAutomod(message, config);
    if (violation) {
      await handleViolation(message, violation);
      return; // don't also award XP / process commands for a removed message
    }
  }

  // --- Achievements: first-ever tracked message ---
  // Checked independently of leveling (via a findUnique on the Achievement
  // row itself, relying on awardAchievement's create+P2002 idempotency) so
  // this achievement works even in servers that never turn LEVELING on.
  if (await isModuleEnabled(message.guildId, "ACHIEVEMENTS")) {
    const already = await prisma.achievement.findUnique({
      where: { guildId_userId_type: { guildId: message.guildId, userId: message.author.id, type: "FIRST_MESSAGE" } },
    });
    if (!already) {
      await awardAchievement(message.client, message.guildId, message.author.id, "FIRST_MESSAGE", "First Message", message.channelId);
    }
  }

  // --- Leveling ---
  if (await isModuleEnabled(message.guildId, "LEVELING")) {
    const blacklisted = await isXpBlacklisted(message);
    if (!blacklisted) {
      const result = await awardMessageXp(message.guildId, message.author.id);
      if (result?.leveledUp && message.guild) {
        const { handleLevelUp } = await import("../modules/leveling/levelUp");
        await handleLevelUp(message.client, message.guild, message.author.id, result.from, result.level, message.channelId);
      }
    }
  }

  // --- Economy: passive message earning ---
  if (message.member && (await isModuleEnabled(message.guildId, "ECONOMY"))) {
    await awardMessageEarnings(message.guildId, message.member, message.channelId, message.content);
  }

  // --- Growth analytics: running daily message counter ---
  if (await isModuleEnabled(message.guildId, "GROWTH_ANALYTICS")) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    await prisma.dailyMessageCount.upsert({
      where: { guildId_date: { guildId: message.guildId, date: today } },
      create: { guildId: message.guildId, date: today, count: 1 },
      update: { count: { increment: 1 } },
    });
    countMessageActivity(message.guildId, message.channelId);
  }

  // --- Stream Growth: Viewer of the Week counts Discord chat during streams,
  // and clip links in the clips channel get a vote button. Both check memory
  // first, so this costs nothing in servers that don't use them.
  {
    const growth = await import("../modules/stream/growth");
    growth.countDiscordMessage(message);
    await growth.handleClipSubmission(message).catch(() => null);
  }

  // --- Counting game ---
  if (await isModuleEnabled(message.guildId, "COUNTING_GAME")) {
    await checkCountingMessage(message);
  }

  // --- LFG (looking for group) prefix trigger, e.g. !lfg need 2 more ---
  if (message.content.startsWith("!") && (await isModuleEnabled(message.guildId, "LFG"))) {
    const words = message.content.slice(1).trim().split(/\s+/);
    const word = (words.shift() || "").toLowerCase();
    if (word) {
      const lfg = await prisma.lfgCommand.findUnique({ where: { guildId_trigger: { guildId: message.guildId, trigger: word } }, include: { categories: true } });
      if (lfg && lfg.enabled) {
        const { handleLfgMessage } = await import("../modules/community/lfg");
        await handleLfgMessage(message, lfg, words.join(" "));
        return;
      }
    }
  }

  // --- Dynamic custom commands (e.g. !socials) ---
  if (message.content.startsWith("!") && (await isModuleEnabled(message.guildId, "CUSTOM_COMMANDS"))) {
    const trigger = message.content.slice(1).trim().toLowerCase();
    if (!trigger) return;

    let guildCommands = customCommandCache.get(message.guildId);
    if (!guildCommands) {
      const rows = await prisma.customCommand.findMany({ where: { guildId: message.guildId } });
      guildCommands = new Map(
        rows.map((r) => [
          r.trigger.toLowerCase(),
          {
            response: r.response,
            embedEnabled: r.embedEnabled,
            embedTitle: r.embedTitle,
            embedColor: r.embedColor,
            buttons: r.buttons,
            embedExtra: r.embedExtra,
            savedEmbedId: r.savedEmbedId,
          },
        ])
      );
      customCommandCache.set(message.guildId, guildCommands);
    }

    const command = guildCommands.get(trigger);
    if (command && isSendableChannel(message.channel)) {
      const saved = await resolveSavedEmbed(command.savedEmbedId);
      await message.channel.send(
        await buildStickyPayload(
          {
            content: command.response,
            embedEnabled: command.embedEnabled,
            embedTitle: command.embedTitle,
            embedDescription: command.response,
            embedColor: command.embedColor,
            buttons: command.buttons,
            embedExtra: command.embedExtra,
          },
          {
            savedEmbed: saved,
            guildId: message.guildId!,
            // Placeholders a built or saved embed can use.
            tokens: {
              "{user}": `<@${message.author.id}>`,
              "{server}": message.guild?.name ?? "",
              "{channel}": `<#${message.channelId}>`,
              "{message}": command.response,
              "{avatar}": message.author.displayAvatarURL(),
            },
          }
        )
      );
    }
  }
}

async function isXpBlacklisted(message: Message): Promise<boolean> {
  if (!message.guildId) return false;
  const entries = await prisma.xpBlacklistEntry.findMany({ where: { guildId: message.guildId } });
  if (entries.length === 0) return false;

  const blacklistedChannels = new Set(entries.filter((e) => e.type === "CHANNEL").map((e) => e.targetId));
  if (blacklistedChannels.has(message.channelId)) return true;

  const blacklistedRoles = new Set(entries.filter((e) => e.type === "ROLE").map((e) => e.targetId));
  const member = message.member;
  if (member && [...blacklistedRoles].some((roleId) => member.roles.cache.has(roleId))) return true;

  return false;
}

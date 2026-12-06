import {
  AutoModerationActionType,
  AutoModerationRuleEventType,
  AutoModerationRuleTriggerType,
  ChannelType,
  type Client,
  type Guild,
  type GuildBasedChannel,
  type NonThreadGuildBasedChannel,
} from "discord.js";
import { LOCK_AUTOMOD_NOTE_DEFAULT, cleanLockTextRule, fillAutomodNote, lockTextAutomodPatterns } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { withLock } from "../../lib/lock";

// Channel Locks › "AutoMod block": a Discord AutoMod rule that blocks text
// breaking the lock's text rule before anyone sees it, and shows only the
// sender a short note. AutoMod rules cover the whole server, so the rule
// skips every other category plus the channels that share the locked one's
// category (Discord allows 50 of those). If that's not possible, the lock
// falls back to the bot's own notice and automodError says why.

const MAX_EXEMPT = 50;



/** Everything the rule must skip so it only acts in `channelId`, or null when that's over Discord's limit. */
function exemptFor(guild: Guild, channelId: string): string[] | null {
  const locked = guild.channels.cache.get(channelId);
  const parent = locked && "parentId" in locked ? locked.parentId : null;
  const out: string[] = [];
  for (const ch of guild.channels.cache.values()) {
    if (ch.isThread() || ch.id === channelId) continue;
    if (ch.type === ChannelType.GuildCategory) {
      if (ch.id !== parent) out.push(ch.id);
    } else {
      // Channels in other categories are skipped through their category;
      // the rest (same category as the lock, or no category) one by one.
      const p = (ch as NonThreadGuildBasedChannel).parentId;
      if (p === parent || p === null) out.push(ch.id);
    }
  }
  return out.length <= MAX_EXEMPT ? out : null;
}

async function setError(lockId: string, automodError: string | null, automodRuleId: string | null) {
  await prisma.channelLock.update({ where: { id: lockId }, data: { automodError, automodRuleId } });
}

/** Makes, updates or removes the lock's AutoMod rule so it matches the saved settings. Returns the problem, or null. */
export async function syncLockAutomod(client: Client, lockId: string): Promise<string | null> {
  return withLock(`lockautomod:${lockId}`, async () => {
    const lock = await prisma.channelLock.findUnique({ where: { id: lockId } });
    if (!lock) return null;
    const guild = client.guilds.cache.get(lock.guildId) ?? (await client.guilds.fetch(lock.guildId).catch(() => null));
    if (!guild) return "Spartacus isn't in that server.";
    const rules = guild.autoModerationRules;
    const existing = lock.automodRuleId ? await rules.fetch(lock.automodRuleId).catch(() => null) : null;

    const rule = cleanLockTextRule(lock.textRule);
    const patterns = rule ? lockTextAutomodPatterns(rule) : null;
    const wanted = lock.useAutomod && !lock.slashCommandsOnly;
    let problem: string | null = null;
    if (wanted && !rule) problem = "Turn on Text rules first. AutoMod blocks messages that break them.";
    else if (wanted && !patterns) problem = "AutoMod can't do Exact match. The notice is used instead.";
    const exempt = wanted && !problem ? exemptFor(guild, lock.channelId) : [];
    if (wanted && !problem && !exempt) problem = "This server has too many channels for AutoMod to cover just this one. The notice is used instead.";

    if (!wanted || problem) {
      if (existing) await existing.delete("Channel Lock no longer uses AutoMod").catch(() => null);
      await setError(lock.id, problem, null);
      return problem;
    }

    const channel = guild.channels.cache.get(lock.channelId) as GuildBasedChannel | undefined;
    const data = {
      name: `Spartacus lock: #${channel?.name ?? lock.channelId}`.slice(0, 100),
      eventType: AutoModerationRuleEventType.MessageSend,
      triggerType: AutoModerationRuleTriggerType.Keyword,
      triggerMetadata: { regexPatterns: patterns! },
      actions: [{ type: AutoModerationActionType.BlockMessage, metadata: { customMessage: fillAutomodNote(lock.automodNote || LOCK_AUTOMOD_NOTE_DEFAULT, channel?.name ?? "this channel") } }],
      enabled: await isModuleEnabled(lock.guildId, "CHANNEL_LOCKS"),
      exemptChannels: exempt!,
      reason: "Channel Lock text rule",
    };
    try {
      const saved = existing ? await existing.edit(data) : await rules.create(data);
      await setError(lock.id, null, saved.id);
      return null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const nice = /maximum number|max.*rules/i.test(msg)
        ? "Discord allows only 6 keyword AutoMod rules per server, and they're all used. The notice is used instead."
        : `Discord refused the AutoMod rule (${msg}). The notice is used instead.`;
      if (existing) await existing.delete().catch(() => null);
      await setError(lock.id, nice, null);
      return nice;
    }
  });
}

/** Removes a deleted lock's rule. */
export async function removeLockAutomod(client: Client, guildId: string, ruleId: string | null) {
  if (!ruleId) return;
  const guild = client.guilds.cache.get(guildId);
  await guild?.autoModerationRules.delete(ruleId, "Channel Lock removed").catch(() => null);
}

/** Re-checks every AutoMod lock in a server (channels moved, module switched on or off). */
export async function syncGuildLockAutomod(client: Client, guildId: string) {
  const locks = await prisma.channelLock.findMany({ where: { guildId, useAutomod: true }, select: { id: true } });
  for (const l of locks) await syncLockAutomod(client, l.id).catch((e) => logError("bot", e, guildId));
}

// A new or moved channel would otherwise fall under the rule, so the skip
// list is rebuilt shortly after any channel change in a server with one.
const pending = new Map<string, NodeJS.Timeout>();
export function onChannelChange(client: Client, channel: { guild?: Guild | null; isThread?: () => boolean } | null) {
  const guild = channel?.guild;
  if (!guild || channel?.isThread?.()) return;
  clearTimeout(pending.get(guild.id));
  pending.set(
    guild.id,
    setTimeout(() => {
      pending.delete(guild.id);
      syncGuildLockAutomod(client, guild.id).catch(() => null);
    }, 3000),
  );
}

/** On start-up: channels may have changed while the bot was offline. */
export async function syncAllLockAutomod(client: Client) {
  const guilds = await prisma.channelLock.findMany({ where: { useAutomod: true }, select: { guildId: true }, distinct: ["guildId"] });
  for (const g of guilds) if (client.guilds.cache.has(g.guildId)) await syncGuildLockAutomod(client, g.guildId).catch(() => null);
}

import { ChannelType, Client, Guild, PermissionFlagsBits, type OverwriteResolvable, type VoiceChannel } from "discord.js";
import { logError } from "@spartacus/db";

// Locked voice channels for Squad Sign-ups and Events: only the people who
// signed up (plus admins) can join. Done with per-person permissions, so no
// roles are needed. The bot needs Manage Channels.

const MEMBER_ALLOW = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.Stream, PermissionFlagsBits.UseVAD];

// Nobody has shown up yet: wait this long before removing it.
const NOBODY_CAME_MS = 60 * 60 * 1000;
// People were in it and everyone left: remove it after this long empty.
const ALL_LEFT_MS = 15 * 60 * 1000;
// Always removed this long after the start time (or after opening, if it was reopened later).
const MAX_LIFE_MS = 12 * 60 * 60 * 1000;

// Channel names can't show server emojis, mentions, timestamps or markdown.
export function voiceChannelName(title: string | null | undefined, fallback: string): string {
  const clean =
    (title ?? "")
      .replace(/\{[^}]+\}/g, "")
      .replace(/<a?:\w+:\d+>/g, "")
      .replace(/<(@[!&]?|#)\d+>/g, "")
      .replace(/<t:\d+(:\w)?>/g, "")
      .replace(/[*_~`|>#]/g, "")
      .replace(/\s+/g, " ")
      .trim() || fallback;
  return `🔒 ${clean}`.slice(0, 100);
}

export async function createPrivateVoice(
  client: Client,
  guild: Guild,
  opts: { name: string; categoryId: string | null; members: string[]; userLimit?: number | null; reason: string }
): Promise<VoiceChannel | null> {
  const parent = opts.categoryId ? guild.channels.cache.get(opts.categoryId) : null;
  const overwrites: OverwriteResolvable[] = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.Connect] },
    { id: client.user!.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers] },
    ...[...new Set(opts.members)].map((id) => ({ id, allow: MEMBER_ALLOW })),
  ];
  return guild.channels
    .create({
      name: opts.name,
      type: ChannelType.GuildVoice,
      parent: parent && parent.type === ChannelType.GuildCategory ? parent.id : undefined,
      userLimit: opts.userLimit && opts.userLimit <= 99 ? opts.userLimit : 0,
      permissionOverwrites: overwrites,
      reason: opts.reason,
    })
    .catch((err) => {
      logError("bot", err, guild.id);
      return null;
    });
}

// Let someone in (signed up) or take them off the list (dropped out).
export async function setVoiceAccess(client: Client, channelId: string, userId: string, allowed: boolean) {
  const vc = await client.channels.fetch(channelId).catch(() => null);
  if (!vc || vc.type !== ChannelType.GuildVoice) return;
  if (allowed) await vc.permissionOverwrites.edit(userId, { ViewChannel: true, Connect: true, Speak: true, Stream: true, UseVAD: true }).catch(() => null);
  else await vc.permissionOverwrites.delete(userId).catch(() => null);
}

// When each open channel last had someone in it (kept in memory; after a
// restart the timer just starts over, which only makes it wait longer).
const lastOccupied = new Map<string, number>();

// Deletes the channel when it's done. Returns true once it's gone (or was
// already deleted by hand), so the caller can mark it closed.
export async function closePrivateVoiceIfDone(client: Client, channelId: string, openedAt: Date | null, startsAt: Date | null): Promise<boolean> {
  const vc = await client.channels.fetch(channelId).catch(() => null);
  if (!vc || vc.type !== ChannelType.GuildVoice) {
    lastOccupied.delete(channelId);
    return true;
  }
  const now = Date.now();
  const opened = openedAt?.getTime() ?? now;
  if (vc.members.size > 0) lastOccupied.set(channelId, now);
  const seen = lastOccupied.get(channelId);
  const tooOld = now - Math.max(startsAt?.getTime() ?? 0, opened) > MAX_LIFE_MS;
  const emptyTooLong = vc.members.size === 0 && (seen ? now - seen > ALL_LEFT_MS : now - opened > NOBODY_CAME_MS);
  if (!tooOld && !emptyTooLong) return false;
  await vc.delete(tooOld ? "Event over" : "Everyone left").catch(() => null);
  lastOccupied.delete(channelId);
  return true;
}

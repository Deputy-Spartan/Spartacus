import { EmbedBuilder, type Guild, type GuildMember, type VoiceChannel } from "discord.js";
import type { TempChannelInstance, TempChannelLobby } from "@prisma/client";
import type { TempGameChoice } from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { postLog } from "../logging/logSink";

// Temp voice channels are deleted once they're empty, so their mention in a
// log turns into "#unknown". These logs write the name out, and keep a
// record of who made it, how it was set up, what was changed and who joined.
// They go with the Voice logs.

const GREEN = 0x22c55e;
const RED = 0xef4444;
const BLUE = 0x5865f2;

export interface TempHistoryItem {
  at: number;
  by: string;
  what: string;
}

const secs = (s: number) => (s >= 3600 ? `${Math.round(s / 360) / 10} h` : s >= 60 ? `${Math.round(s / 60)} min` : `${s} s`);
function lasted(ms: number) {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
}
const safe = (s: string) => s.replace(/[*_`~|]/g, (c) => `\\${c}`);

export async function logTempCreated(
  guild: Guild,
  channel: VoiceChannel,
  lobby: TempChannelLobby,
  member: GuildMember,
  opts: { game?: TempGameChoice; textChannelId?: string; controlsThreadId?: string }
) {
  const g = await prisma.guild.findUnique({ where: { id: guild.id }, select: { tempLockStaffRoleIds: true } }).catch(() => null);
  const staff = g?.tempLockStaffRoleIds ?? [];
  const limit = channel.userLimit;
  const lines = [
    `🆕 **Temp voice channel made:** ${safe(channel.name)} · <#${channel.id}>`,
    `**Made by:** <@${member.id}> (${safe(member.displayName)})`,
    `**How:** ${opts.game ? `picked **${safe(opts.game.label)}** on the panel` : `joined the lobby <#${lobby.lobbyChannelId}>`} (lobby setup: ${safe(lobby.name)})`,
    channel.parentId ? `**Category:** <#${channel.parentId}>` : null,
    "",
    "**What they can use:**",
    `• Player limit: ${limit ? `${limit} to start` : "none to start"}, and a 👥 Limit button to change it`,
    `• ✏️ Rename button${lobby.gamePicker && !opts.game ? ", plus a 🎮 What are you playing? menu that names it after a game" : ""}`,
    `• 🔒 Lock / Unlock button${staff.length ? ` (staff with ${staff.map((id) => `<@&${id}>`).join(", ")} can still join when locked)` : ""}`,
    lobby.guideButton ? "• ❓ How it works button" : null,
    `• Controls are ${opts.controlsThreadId ? `in a private thread <#${opts.controlsThreadId}>` : "in the voice channel's chat"}`,
    opts.textChannelId ? `• Its own text channel <#${opts.textChannelId}>${lobby.hideTextFromNonMembers ? " (hidden from everyone else)" : ""}` : null,
    `• Audio quality: ${Math.round(channel.bitrate / 1000)} kbps`,
    `• Deleted ${lobby.deleteAfterEmptySec ? `${secs(lobby.deleteAfterEmptySec)} after it empties` : "as soon as it's empty"}`,
  ].filter((l) => l !== null);
  await postLog(guild.client, guild.id, "logVoice", new EmbedBuilder().setColor(GREEN).setDescription(lines.join("\n").slice(0, 4000)).setThumbnail(member.displayAvatarURL()).setTimestamp());
}

// A control used in the channel: saved for the closing summary and logged now.
export async function logTempChange(guild: Guild, channelId: string, by: string, what: string) {
  const instance = await prisma.tempChannelInstance.findFirst({ where: { channelId } }).catch(() => null);
  if (!instance) return;
  const history = (Array.isArray(instance.history) ? (instance.history as unknown as TempHistoryItem[]) : []).slice(-40);
  history.push({ at: Date.now(), by, what });
  const name = guild.channels.cache.get(channelId)?.name ?? instance.name;
  await prisma.tempChannelInstance.update({ where: { id: instance.id }, data: { history: history as unknown as object, name } }).catch(() => null);
  await postLog(guild.client, guild.id, "logVoice", new EmbedBuilder().setColor(BLUE).setDescription(`🔧 <@${by}> ${what} in temp channel **${safe(name)}** · <#${channelId}>`).setTimestamp());
}

// Keeps the name up to date, whoever renamed it.
export async function noteTempRename(channelId: string, name: string) {
  await prisma.tempChannelInstance.updateMany({ where: { channelId }, data: { name } }).catch(() => null);
}

export async function noteTempJoin(channelId: string, memberId: string, nowInside: number) {
  const instance = await prisma.tempChannelInstance.findFirst({ where: { channelId }, select: { id: true, memberIds: true, peakMembers: true } }).catch(() => null);
  if (!instance) return;
  const memberIds = instance.memberIds.includes(memberId) ? instance.memberIds : [...instance.memberIds, memberId].slice(-200);
  if (memberIds === instance.memberIds && nowInside <= instance.peakMembers) return;
  await prisma.tempChannelInstance.update({ where: { id: instance.id }, data: { memberIds, peakMembers: Math.max(instance.peakMembers, nowInside) } }).catch(() => null);
}

export async function logTempDeleted(guild: Guild, instance: TempChannelInstance, name: string, byHand: boolean) {
  const history = Array.isArray(instance.history) ? (instance.history as unknown as TempHistoryItem[]) : [];
  const ts = (ms: number) => `<t:${Math.floor(ms / 1000)}:t>`;
  const lines = [
    `🗑️ **Temp voice channel ${byHand ? "removed by hand" : "deleted (empty)"}:** ${safe(name || "unknown name")}`,
    `**Made by:** <@${instance.ownerId}> · ${ts(instance.createdAt.getTime())}`,
    `**Lasted:** ${lasted(Date.now() - instance.createdAt.getTime())}`,
    `**Who joined (${instance.memberIds.length}):** ${instance.memberIds.length ? instance.memberIds.map((id) => `<@${id}>`).join(", ").slice(0, 1500) : "nobody"}`,
    `**Most in it at once:** ${instance.peakMembers}`,
  ];
  if (history.length) {
    lines.push("", "**What was changed:**", ...history.slice(-20).map((h) => `• ${ts(h.at)} <@${h.by}> ${h.what}`));
  }
  await postLog(guild.client, guild.id, "logVoice", new EmbedBuilder().setColor(RED).setDescription(lines.join("\n").slice(0, 4000)).setTimestamp());
}

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  OverwriteType,
  PermissionFlagsBits,
  PermissionsBitField,
  type ButtonInteraction,
  type Client,
  type DMChannel,
  type Guild,
  type GuildBasedChannel,
  type GuildChannelCreateOptions,
  type MessageActionRowComponentBuilder,
  type NonThreadGuildBasedChannel,
  type PermissionOverwriteOptions,
  type Role,
} from "discord.js";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { withLock } from "../../lib/lock";

// Restore button: when a role or channel is deleted, what it looked like is
// saved here, and the log of the delete gets a Restore button that puts it
// back with the same settings, place in the list and permission rules (and,
// for a role, gives it back to the members who had it).
// Button id: restore:<DeletedThing id>.

export const KEEP_DAYS = 30;

interface SavedOverwrite {
  id: string;
  type: number; // 0 role, 1 member
  allow: string;
  deny: string;
}

export interface RoleData {
  color: number;
  hoist: boolean;
  mentionable: boolean;
  permissions: string;
  position: number;
  iconUrl: string | null;
  unicodeEmoji: string | null;
  // This role's rules in each channel, which Discord drops with the role.
  channelRules: { channelId: string; allow: string; deny: string }[];
}

export interface ChannelData {
  type: number;
  parentId: string | null;
  position: number;
  topic: string | null;
  nsfw: boolean;
  rateLimitPerUser: number | null;
  bitrate: number | null;
  userLimit: number | null;
  rtcRegion: string | null;
  videoQualityMode: number | null;
  defaultAutoArchiveDuration: number | null;
  defaultThreadRateLimitPerUser: number | null;
  defaultSortOrder: number | null;
  defaultForumLayout: number | null;
  defaultReactionEmoji: { id: string | null; name: string | null } | null;
  availableTags: { name: string; moderated: boolean; emoji: { id: string | null; name: string | null } | null }[];
  overwrites: SavedOverwrite[];
  childIds: string[]; // a category's channels, moved back under it
}

let lastPrune = 0;
async function prune() {
  if (Date.now() - lastPrune < 6 * 3600_000) return;
  lastPrune = Date.now();
  await prisma.deletedThing.deleteMany({ where: { deletedAt: { lt: new Date(Date.now() - KEEP_DAYS * 86_400_000) } } }).catch(() => null);
}

// ---- Saving what was deleted ----

export async function onRoleDelete(role: Role) {
  if (role.managed || role.id === role.guild.id) return; // bot and booster roles can't be made again
  const guild = role.guild;
  // discord.js still has who had the role and its channel rules at this point.
  const holderIds = [...guild.members.cache.values()].filter((m) => (m as unknown as { _roles?: string[] })._roles?.includes(role.id)).map((m) => m.id);
  const channelRules: RoleData["channelRules"] = [];
  for (const ch of guild.channels.cache.values()) {
    if (!("permissionOverwrites" in ch)) continue;
    const o = ch.permissionOverwrites.cache.get(role.id);
    if (o) channelRules.push({ channelId: ch.id, allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString() });
  }
  const data: RoleData = {
    color: role.color,
    hoist: role.hoist,
    mentionable: role.mentionable,
    permissions: role.permissions.bitfield.toString(),
    position: role.position,
    iconUrl: role.iconURL({ size: 256 }) ?? null,
    unicodeEmoji: role.unicodeEmoji ?? null,
    channelRules,
  };
  await prisma.deletedThing
    .create({ data: { guildId: guild.id, kind: "role", thingId: role.id, name: role.name, data: data as object, holderIds } })
    .catch((err) => logError("bot", err, guild.id));
  void prune();
}

export async function onChannelDelete(channel: DMChannel | NonThreadGuildBasedChannel) {
  if (!("guild" in channel) || !channel.guild) return;
  const ch = channel as NonThreadGuildBasedChannel;
  const guild = ch.guild;
  const any = ch as unknown as Record<string, unknown>;
  const num = (k: string) => (typeof any[k] === "number" ? (any[k] as number) : null);
  const tags = Array.isArray(any.availableTags) ? (any.availableTags as { name: string; moderated: boolean; emoji: { id: string | null; name: string | null } | null }[]) : [];
  const reaction = any.defaultReactionEmoji as { id: string | null; name: string | null } | null | undefined;
  const data: ChannelData = {
    type: ch.type,
    parentId: ch.parentId,
    position: ch.rawPosition,
    topic: typeof any.topic === "string" ? (any.topic as string) : null,
    nsfw: !!any.nsfw,
    rateLimitPerUser: num("rateLimitPerUser"),
    bitrate: num("bitrate"),
    userLimit: num("userLimit"),
    rtcRegion: typeof any.rtcRegion === "string" ? (any.rtcRegion as string) : null,
    videoQualityMode: num("videoQualityMode"),
    defaultAutoArchiveDuration: num("defaultAutoArchiveDuration"),
    defaultThreadRateLimitPerUser: num("defaultThreadRateLimitPerUser"),
    defaultSortOrder: num("defaultSortOrder"),
    defaultForumLayout: num("defaultForumLayout"),
    defaultReactionEmoji: reaction ? { id: reaction.id ?? null, name: reaction.name ?? null } : null,
    availableTags: tags.map((t) => ({ name: t.name, moderated: !!t.moderated, emoji: t.emoji ? { id: t.emoji.id ?? null, name: t.emoji.name ?? null } : null })),
    overwrites: [...ch.permissionOverwrites.cache.values()].map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString() })),
    childIds: ch.type === ChannelType.GuildCategory ? [...guild.channels.cache.values()].filter((c) => c.parentId === ch.id).map((c) => c.id) : [],
  };
  await prisma.deletedThing
    .create({ data: { guildId: guild.id, kind: "channel", thingId: ch.id, name: ch.name, data: data as object, holderIds: [] } })
    .catch((err) => logError("bot", err, guild.id));
  void prune();
}

// The saved copy for a delete log, waiting a moment in case the log came
// in before the delete itself was seen.
export async function savedFor(guildId: string, thingId: string) {
  for (let i = 0; i < 4; i++) {
    const row = await prisma.deletedThing.findFirst({ where: { guildId, thingId }, orderBy: { deletedAt: "desc" } });
    if (row) return row;
    await new Promise((r) => setTimeout(r, 750));
  }
  return null;
}

export function restoreButtonRow(id: string, kind: "role" | "channel") {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`restore:${id}`).setLabel(kind === "role" ? "Restore role" : "Restore channel").setEmoji("♻️").setStyle(ButtonStyle.Success),
  );
}

// ---- Putting it back ----

const overwriteOptions = (allow: bigint, deny: bigint): PermissionOverwriteOptions => {
  const out: PermissionOverwriteOptions = {};
  for (const [name, bit] of Object.entries(PermissionFlagsBits)) {
    if (allow & bit) out[name as keyof PermissionOverwriteOptions] = true;
    else if (deny & bit) out[name as keyof PermissionOverwriteOptions] = false;
  }
  return out;
};

export interface RestoreResult {
  ok: boolean;
  message: string;
  newId?: string;
}

async function restoreRole(guild: Guild, row: { name: string; data: unknown; holderIds: string[] }, by: string): Promise<RestoreResult> {
  const d = row.data as RoleData;
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (!me?.permissions.has(PermissionFlagsBits.ManageRoles)) return { ok: false, message: "Spartacus needs the Manage Roles permission to bring a role back." };
  // A bot can only hand out permissions it has itself.
  const wanted = BigInt(d.permissions);
  const mine = me.permissions.has(PermissionFlagsBits.Administrator) ? wanted : wanted & me.permissions.bitfield;
  const dropped = new PermissionsBitField(wanted & ~mine).toArray();
  const base = { name: row.name, color: d.color, hoist: d.hoist, mentionable: d.mentionable, permissions: mine, reason: `Restored by ${by}` };
  let role = await guild.roles.create({ ...base, ...(d.unicodeEmoji ? { unicodeEmoji: d.unicodeEmoji } : d.iconUrl ? { icon: d.iconUrl } : {}) }).catch(() => null);
  if (!role) role = await guild.roles.create(base).catch(() => null);
  if (!role) return { ok: false, message: "Discord wouldn't make the role. Check Spartacus has Manage Roles." };

  const top = me.roles.highest.position;
  const position = Math.min(d.position, top - 1);
  if (position > 1) await role.setPosition(position).catch(() => null);

  let rules = 0;
  for (const r of d.channelRules) {
    const ch = guild.channels.cache.get(r.channelId);
    if (!ch || !("permissionOverwrites" in ch)) continue;
    const ok = await ch.permissionOverwrites.edit(role, overwriteOptions(BigInt(r.allow), BigInt(r.deny)), { reason: "Restored role's channel rules" }).catch(() => null);
    if (ok) rules++;
  }

  const holders = row.holderIds;
  if (holders.length) {
    // Given back in the background so the button answers right away.
    void (async () => {
      for (const id of holders.slice(0, 2000)) {
        await guild.members.addRole({ user: id, role: role!.id, reason: "Restored role given back" }).catch(() => null);
      }
    })();
  }

  const parts = [
    `♻️ Restored <@&${role.id}> with the same color${dropped.length ? "" : ", permissions"} and place in the list.`,
    rules ? `Put back its rules in ${rules} channel${rules === 1 ? "" : "s"}.` : "",
    holders.length ? `Giving it back to ${holders.length} member${holders.length === 1 ? "" : "s"} who had it.` : "Spartacus didn't know who had it, so give it back to people yourself.",
    dropped.length ? `⚠️ Left off permissions Spartacus doesn't have itself: ${dropped.join(", ")}.` : "",
    position < d.position ? "⚠️ It's under Spartacus's own role, since bots can't place roles above their own." : "",
  ].filter(Boolean);
  return { ok: true, message: parts.join("\n"), newId: role.id };
}

async function restoreChannel(guild: Guild, row: { name: string; data: unknown }, by: string): Promise<RestoreResult> {
  const d = row.data as ChannelData;
  const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
  if (!me?.permissions.has(PermissionFlagsBits.ManageChannels)) return { ok: false, message: "Spartacus needs the Manage Channels permission to bring a channel back." };
  const parent = d.parentId && guild.channels.cache.get(d.parentId)?.type === ChannelType.GuildCategory ? d.parentId : null;
  // Rules for roles or members that are gone now are left out.
  const overwrites = d.overwrites
    .filter((o) => o.id === guild.id || (o.type === OverwriteType.Role ? guild.roles.cache.has(o.id) : true))
    .map((o) => ({ id: o.id, type: o.type as OverwriteType, allow: BigInt(o.allow), deny: BigInt(o.deny) }));
  const opts: Record<string, unknown> = {
    name: row.name,
    type: d.type,
    parent,
    position: d.position,
    permissionOverwrites: overwrites,
    reason: `Restored by ${by}`,
  };
  if (d.topic) opts.topic = d.topic;
  if (d.nsfw) opts.nsfw = true;
  if (d.rateLimitPerUser) opts.rateLimitPerUser = d.rateLimitPerUser;
  if (d.bitrate) opts.bitrate = Math.min(d.bitrate, guild.maximumBitrate);
  if (d.userLimit) opts.userLimit = d.userLimit;
  if (d.rtcRegion) opts.rtcRegion = d.rtcRegion;
  if (d.videoQualityMode) opts.videoQualityMode = d.videoQualityMode;
  if (d.defaultAutoArchiveDuration) opts.defaultAutoArchiveDuration = d.defaultAutoArchiveDuration;
  if (d.defaultThreadRateLimitPerUser) opts.defaultThreadRateLimitPerUser = d.defaultThreadRateLimitPerUser;
  if (d.defaultSortOrder !== null) opts.defaultSortOrder = d.defaultSortOrder;
  if (d.defaultForumLayout) opts.defaultForumLayout = d.defaultForumLayout;
  if (d.defaultReactionEmoji && (d.defaultReactionEmoji.id || d.defaultReactionEmoji.name)) opts.defaultReactionEmoji = d.defaultReactionEmoji;
  if (d.availableTags.length) opts.availableTags = d.availableTags;

  let ch: GuildBasedChannel | null = await guild.channels.create(opts as unknown as GuildChannelCreateOptions).catch(() => null);
  let lost = "";
  if (!ch) {
    // Some saved setting Discord won't take any more (like a removed emoji): try with the basics.
    ch = await guild.channels
      .create({ name: row.name, type: d.type as ChannelType.GuildText, parent, position: d.position, permissionOverwrites: overwrites, reason: `Restored by ${by}` })
      .then((c) => c as GuildBasedChannel)
      .catch(() => null);
    lost = "⚠️ Some of its extra settings (like tags or slow mode) couldn't be put back.";
  }
  if (!ch) return { ok: false, message: "Discord wouldn't make the channel. Check Spartacus has Manage Channels." };

  let moved = 0;
  for (const id of d.childIds) {
    const child = guild.channels.cache.get(id);
    if (child && "setParent" in child && !child.parentId) {
      if (await child.setParent(ch.id, { lockPermissions: false, reason: "Moved back into restored category" }).catch(() => null)) moved++;
    }
  }
  const mention = ch.type === ChannelType.GuildCategory ? `**${ch.name}**` : `<#${ch.id}>`;
  const parts = [
    `♻️ Restored ${mention} with the same settings, place and permission rules.`,
    moved ? `Moved ${moved} channel${moved === 1 ? "" : "s"} back into it.` : "",
    ch.type !== ChannelType.GuildCategory ? "Old messages can't come back. Discord deletes them with the channel." : "",
    lost,
  ].filter(Boolean);
  return { ok: true, message: parts.join("\n"), newId: ch.id };
}

// Used by the button and the dashboard. byName is who pressed it, for the audit log.
export async function restoreThing(client: Client, guildId: string, id: string, byUserId: string, byName: string): Promise<RestoreResult> {
  return withLock(`restore:${id}`, async () => {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) return { ok: false, message: "Spartacus isn't in that server." };
    const row = await prisma.deletedThing.findFirst({ where: { id, guildId } });
    if (!row) return { ok: false, message: `That's too old to restore. Spartacus keeps deleted roles and channels for ${KEEP_DAYS} days.` };
    if (row.restoredAt) return { ok: false, message: `Already restored by <@${row.restoredBy}>: ${row.kind === "role" ? `<@&${row.restoredId}>` : `<#${row.restoredId}>`}.` };
    const result = row.kind === "role" ? await restoreRole(guild, row, byName) : await restoreChannel(guild, row, byName);
    if (result.ok) await prisma.deletedThing.update({ where: { id }, data: { restoredAt: new Date(), restoredId: result.newId, restoredBy: byUserId } }).catch(() => null);
    return result;
  }).catch((err) => {
    logError("bot", err, guildId);
    return { ok: false, message: "Something went wrong restoring it. Try again." };
  });
}

export async function handleRestoreButton(i: ButtonInteraction) {
  const id = i.customId.split(":")[1];
  const row = await prisma.deletedThing.findFirst({ where: { id, guildId: i.guildId! } });
  const need = row?.kind === "channel" ? PermissionFlagsBits.ManageChannels : PermissionFlagsBits.ManageRoles;
  if (!i.memberPermissions?.has(need)) {
    await i.reply({ content: `🔒 Only staff with **${row?.kind === "channel" ? "Manage Channels" : "Manage Roles"}** can restore this.`, ephemeral: true });
    return;
  }
  await i.deferReply({ ephemeral: true });
  const result = await restoreThing(i.client, i.guildId!, id, i.user.id, i.user.username);
  await i.editReply({ content: result.message, allowedMentions: { parse: [] } });
  if (!result.ok && !result.message.startsWith("Already")) return;
  // Mark the log so others see it's done.
  const old = i.message.embeds[0];
  const done = (await prisma.deletedThing.findFirst({ where: { id } }))!;
  if (old && done?.restoredAt) {
    const e = EmbedBuilder.from(old).addFields({ name: "♻️ Restored", value: `By <@${done.restoredBy}> as ${done.kind === "role" ? `<@&${done.restoredId}>` : `<#${done.restoredId}>`}` });
    await i.message.edit({ embeds: [e], components: [], allowedMentions: { parse: [] } }).catch(() => null);
  }
}

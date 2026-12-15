import { Client, GuildMember, PermissionFlagsBits } from "discord.js";
import { cleanRoleIds } from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { cacheGuildInvites } from "../community/inviteTracking";
import { sendApplicationToUser } from "./applications";

// Applications › Join links: a Discord invite made for one application type
// (say, the FUBAR clan). Whoever joins with it gets the link's roles straight
// away (so they can see that clan's channels) and, if switched on, that
// application in their DMs. The invite tracker's join check says which link
// was used (inviteTracking.ts calls onJoinLinkUsed).

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/** Does this server have any join links? (Then joins are checked even with the Invite Tracker off.) */
export async function hasJoinLinks(guildId: string): Promise<boolean> {
  if (!(await isModuleEnabled(guildId, "APPLICATIONS"))) return false;
  return (await prisma.applicationJoinLink.count({ where: { guildId } })) > 0;
}

export async function guildsWithJoinLinks(): Promise<Set<string>> {
  const rows = await prisma.applicationJoinLink.findMany({ distinct: ["guildId"], select: { guildId: true } });
  return new Set(rows.map((r) => r.guildId));
}

export async function createJoinLink(
  client: Client,
  guildId: string,
  input: { typeId: string; channelId: string; label: string; roleIds: string[]; sendApp: boolean },
): Promise<Result<{ id: string; code: string }>> {
  if (!(await isModuleEnabled(guildId, "APPLICATIONS"))) return { ok: false, error: "Turn on the Applications module first." };
  const type = await prisma.applicationType.findFirst({ where: { id: input.typeId, guildId } });
  if (!type) return { ok: false, error: "Save the application first." };
  const guild = await client.guilds.fetch(guildId).catch(() => null);
  const me = guild?.members.me;
  if (!guild || !me) return { ok: false, error: "Spartacus isn't in that server." };
  // Seeing how many times each invite was used (to tell which link someone joined with) needs Manage Server.
  if (!me.permissions.has(PermissionFlagsBits.ManageGuild)) {
    return { ok: false, error: "Spartacus needs the Manage Server permission to tell which link someone joined with. Turn it on for Spartacus's role, then try again." };
  }
  const channel = await guild.channels.fetch(input.channelId).catch(() => null);
  if (!channel || !("createInvite" in channel)) return { ok: false, error: "Pick a text channel for the link to open." };
  if (!channel.permissionsFor(me)?.has(PermissionFlagsBits.CreateInstantInvite)) {
    return { ok: false, error: `Spartacus can't make invites in #${channel.name}. Give its role Create Invite there.` };
  }

  const invite = await channel
    .createInvite({ maxAge: 0, maxUses: 0, unique: true, reason: `Join link for the ${type.name} application` })
    .catch(() => null);
  if (!invite) return { ok: false, error: "Discord wouldn't make the invite. Check Spartacus can create invites in that channel." };

  const row = await prisma.applicationJoinLink.create({
    data: {
      guildId,
      typeId: type.id,
      code: invite.code,
      channelId: channel.id,
      label: input.label.trim().slice(0, 60) || type.name,
      roleIds: cleanRoleIds(input.roleIds),
      sendApp: input.sendApp,
    },
  });
  // So the very next join is matched to the right link.
  await cacheGuildInvites(guild);
  return { ok: true, value: { id: row.id, code: row.code } };
}

export async function deleteJoinLink(client: Client, guildId: string, id: string): Promise<void> {
  const row = await prisma.applicationJoinLink.findFirst({ where: { id, guildId } });
  if (!row) return;
  const guild = await client.guilds.fetch(guildId).catch(() => null);
  // Delete the invite too, so the link stops working.
  await guild?.invites.delete(row.code, "Join link removed on the dashboard").catch(() => null);
  await prisma.applicationJoinLink.delete({ where: { id: row.id } }).catch(() => null);
}

/** Someone joined with this invite code: if it's a join link, give its roles and send its application. */
export async function onJoinLinkUsed(member: GuildMember, code: string | null) {
  if (!code || member.user.bot) return;
  const link = await prisma.applicationJoinLink.findUnique({ where: { code } });
  if (!link || link.guildId !== member.guild.id) return;
  if (!(await isModuleEnabled(link.guildId, "APPLICATIONS"))) return;
  await prisma.applicationJoinLink.update({ where: { id: link.id }, data: { uses: { increment: 1 } } }).catch(() => null);

  const roles = cleanRoleIds(link.roleIds).filter((id) => {
    const role = member.guild.roles.cache.get(id);
    return role && !role.managed && role.id !== member.guild.id;
  });
  if (roles.length) await member.roles.add(roles, `Joined with the "${link.label}" join link`).catch(() => null);

  if (link.sendApp) await sendApplicationToUser(member.client, link.guildId, link.typeId, member.id).catch(() => null);
}

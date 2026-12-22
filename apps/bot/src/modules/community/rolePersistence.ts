import { GuildMember, PartialGuildMember } from "discord.js";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { assignableRoleIds } from "../../lib/memberRoles";
import { getSavedMember } from "../logging/memberStore";

export async function onLeave(member: GuildMember | PartialGuildMember) {
  const enabled = await isModuleEnabled(member.guild.id, "ROLE_PERSISTENCE");
  if (!enabled) return;

  // Not in Spartacus's memory (e.g. after a restart): use the saved copy.
  const copy = member.partial ? await getSavedMember(member.guild.id, member.id) : null;
  const roleIds = copy ? copy.roleIds : member.roles.cache.filter((r) => r.id !== member.guild.roles.everyone.id).map((r) => r.id);
  if (roleIds.length === 0) return;

  await prisma.roleSnapshot.upsert({
    where: { guildId_userId: { guildId: member.guild.id, userId: member.id } },
    create: { guildId: member.guild.id, userId: member.id, roleIds },
    update: { roleIds, savedAt: new Date() },
  });
}

export async function onRejoin(member: GuildMember) {
  const enabled = await isModuleEnabled(member.guild.id, "ROLE_PERSISTENCE");
  if (!enabled) return;

  const snapshot = await prisma.roleSnapshot.findUnique({ where: { guildId_userId: { guildId: member.guild.id, userId: member.id } } });
  if (!snapshot) return;

  await member.roles.add(assignableRoleIds(member.guild, snapshot.roleIds)).catch(() => null);
}

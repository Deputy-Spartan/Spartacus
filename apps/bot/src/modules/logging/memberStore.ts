import type { Client, Guild, GuildMember, PartialGuildMember } from "discord.js";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isLeader } from "../../lib/leader";
import { loggingConfig } from "./logSink";

// Spartacus only holds a few hundred members in memory, and none right after
// a restart, so someone leaving often showed "Roles they had: not saved".
// This keeps every member's roles in the database: all of them when
// Spartacus starts, then each join and role change.

export interface MemberCopy {
  name: string;
  nick: string | null;
  roleIds: string[];
  joinedAt: Date | null;
}

async function wanted(guildId: string) {
  const config = await loggingConfig(guildId);
  if (config?.logJoinsLeaves) return true;
  return isModuleEnabled(guildId, "ROLE_PERSISTENCE");
}

function rowOf(m: GuildMember) {
  return {
    guildId: m.guild.id,
    userId: m.id,
    name: m.user.username.slice(0, 100),
    nick: m.nickname?.slice(0, 100) ?? null,
    roleIds: m.roles.cache.filter((r) => r.id !== m.guild.id).map((r) => r.id),
    joinedAt: m.joinedAt ?? null,
    leftAt: null,
  };
}

export async function saveMember(m: GuildMember) {
  if (!(await wanted(m.guild.id))) return;
  const row = rowOf(m);
  await prisma.savedMember
    .upsert({ where: { guildId_userId: { guildId: row.guildId, userId: row.userId } }, create: row, update: row })
    .catch(() => null);
}

// Only roles and nicknames matter here; other member changes are skipped.
export async function onMemberChanged(oldMember: GuildMember | PartialGuildMember, newMember: GuildMember) {
  if (!oldMember.partial) {
    const same = oldMember.nickname === newMember.nickname && oldMember.roles.cache.size === newMember.roles.cache.size && oldMember.roles.cache.every((r) => newMember.roles.cache.has(r.id));
    if (same) return;
  }
  await saveMember(newMember);
}

export async function getSavedMember(guildId: string, userId: string): Promise<MemberCopy | null> {
  const row = await prisma.savedMember.findUnique({ where: { guildId_userId: { guildId, userId } } }).catch(() => null);
  return row ? { name: row.name, nick: row.nick, roleIds: row.roleIds, joinedAt: row.joinedAt } : null;
}

// Kept a little after they leave, for the logs; the next full save clears it.
export async function markLeft(guildId: string, userId: string) {
  await prisma.savedMember.updateMany({ where: { guildId, userId }, data: { leftAt: new Date() } }).catch(() => null);
}

async function saveWholeServer(guild: Guild) {
  if (!(await wanted(guild.id))) return;
  const members = await guild.members.fetch().catch(() => null);
  if (!members) return;
  const rows = [...members.values()].map(rowOf);
  await prisma
    .$transaction([
      prisma.savedMember.deleteMany({ where: { guildId: guild.id, OR: [{ leftAt: null }, { leftAt: { lt: new Date(Date.now() - 7 * 86_400_000) } }] } }),
      prisma.savedMember.createMany({ data: rows, skipDuplicates: true }),
    ])
    .catch((err) => console.warn(`[memberStore] full save failed for ${guild.id}:`, err?.message ?? err));
}

// A minute after start, one server at a time so it stays light.
export function startMemberSave(client: Client) {
  setTimeout(async () => {
    for (const guild of client.guilds.cache.values()) {
      if (!isLeader()) return;
      await saveWholeServer(guild).catch(() => null);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }, 60_000);
}

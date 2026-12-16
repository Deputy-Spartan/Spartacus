import cron from "node-cron";
import { AuditLogEvent, ChannelType, EmbedBuilder, PermissionFlagsBits, type Client, type Guild, type GuildBan } from "discord.js";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { logCase } from "../../lib/cases";
import { forgetBans } from "../moderation/memberFile";
import { guardConfig, sendStaffAlert } from "./config";

// Shared bans: a ban in one server goes to the other servers picked on the
// Server Guard page (and unbans too, if switched on).
// Temp bans: /ban time:7d saves a TempBan; a job lifts it when it's up.

// Bans Spartacus itself just made, so they aren't passed on again in a loop.
const ours = new Map<string, number>();
const mark = (guildId: string, userId: string) => {
  if (ours.size > 2000) ours.clear();
  ours.set(`${guildId}:${userId}`, Date.now() + 60_000);
};
const isOurs = (guildId: string, userId: string) => (ours.get(`${guildId}:${userId}`) ?? 0) > Date.now();

async function banReason(guild: Guild, userId: string, kind: AuditLogEvent.MemberBanAdd | AuditLogEvent.MemberBanRemove) {
  const logs = await guild.fetchAuditLogs({ type: kind, limit: 5 }).catch(() => null);
  const e = logs?.entries.find((x) => x.targetId === userId && Date.now() - x.createdTimestamp < 30_000);
  return { reason: e?.reason ?? null, by: e?.executorId ?? null };
}

export async function onBanAdd(ban: GuildBan) {
  const guild = ban.guild;
  forgetBans(guild.id);
  if (isOurs(guild.id, ban.user.id)) return;
  const config = await guardConfig(guild.id);
  const targets = (config?.sharedBanGuildIds ?? []).filter((id) => id !== guild.id);
  if (!targets.length) return;
  const { reason, by } = await banReason(guild, ban.user.id, AuditLogEvent.MemberBanAdd);
  const done: string[] = [];
  const failed: string[] = [];
  for (const id of targets) {
    const other = guild.client.guilds.cache.get(id);
    if (!other) {
      failed.push(`\`${id}\` (Spartacus isn't in it)`);
      continue;
    }
    if (await other.bans.fetch(ban.user.id).then(() => true).catch(() => false)) continue; // already banned there
    mark(other.id, ban.user.id);
    const ok = await other.bans
      .create(ban.user.id, { reason: `Shared ban from ${guild.name}${reason ? `: ${reason}` : ""}`.slice(0, 500) })
      .then(() => true)
      .catch(() => false);
    if (ok) {
      done.push(other.name);
      await logCase({ guildId: other.id, userId: ban.user.id, action: "BAN", reason: `Shared ban from ${guild.name}${reason ? `: ${reason}` : ""}`, moderatorId: by ?? guild.client.user.id }).catch(() => null);
    } else failed.push(`${other.name} (no Ban Members permission, or their role is above Spartacus)`);
  }
  if (done.length || failed.length) {
    await sendStaffAlert(guild.client, config, {
      embeds: [
        new EmbedBuilder()
          .setColor(0xef4444)
          .setTitle("🔗 Shared ban")
          .setDescription(
            [`<@${ban.user.id}> (${ban.user.username}) was banned here${by ? ` by <@${by}>` : ""}.`, reason ? `**Reason:** ${reason}` : "", done.length ? `**Also banned in:** ${done.join(", ")}` : "", failed.length ? `⚠️ **Couldn't ban in:** ${failed.join(", ")}` : ""]
              .filter(Boolean)
              .join("\n"),
          ),
      ],
    });
  }
}

export async function onBanRemove(ban: GuildBan) {
  const guild = ban.guild;
  forgetBans(guild.id);
  // A temp ban lifted early by hand doesn't need lifting again.
  await prisma.tempBan.deleteMany({ where: { guildId: guild.id, userId: ban.user.id } }).catch(() => null);
  if (isOurs(guild.id, ban.user.id)) return;
  const config = await guardConfig(guild.id);
  if (!config?.shareUnbans) return;
  const done: string[] = [];
  for (const id of config.sharedBanGuildIds) {
    const other = guild.client.guilds.cache.get(id);
    if (!other || other.id === guild.id) continue;
    if (!(await other.bans.fetch(ban.user.id).then(() => true).catch(() => false))) continue;
    mark(other.id, ban.user.id);
    if (await other.bans.remove(ban.user.id, `Shared unban from ${guild.name}`).then(() => true).catch(() => false)) done.push(other.name);
  }
  if (done.length) {
    await sendStaffAlert(guild.client, config, {
      embeds: [new EmbedBuilder().setColor(0x22c55e).setTitle("🔗 Shared unban").setDescription(`<@${ban.user.id}> was unbanned here, and in: ${done.join(", ")}.`)],
    });
  }
}

// ---- Temp bans ----

export async function saveTempBan(o: { guildId: string; userId: string; moderatorId: string; reason: string | null; ms: number; dmInvite: boolean }) {
  const until = new Date(Date.now() + o.ms);
  await prisma.tempBan.upsert({
    where: { guildId_userId: { guildId: o.guildId, userId: o.userId } },
    create: { guildId: o.guildId, userId: o.userId, moderatorId: o.moderatorId, reason: o.reason, until, dmInvite: o.dmInvite },
    update: { moderatorId: o.moderatorId, reason: o.reason, until, dmInvite: o.dmInvite },
  });
  return until;
}

async function inviteFor(guild: Guild) {
  const everyone = guild.roles.everyone;
  const ch =
    (guild.systemChannel && guild.systemChannel.permissionsFor(everyone)?.has(PermissionFlagsBits.ViewChannel) ? guild.systemChannel : null) ??
    [...guild.channels.cache.values()].find((c) => c.type === ChannelType.GuildText && c.permissionsFor(everyone)?.has(PermissionFlagsBits.ViewChannel));
  if (!ch || ch.type !== ChannelType.GuildText) return null;
  const inv = await ch.createInvite({ maxUses: 1, maxAge: 7 * 86400, unique: true, reason: "Temp ban ended" }).catch(() => null);
  return inv?.url ?? null;
}

export async function liftDueTempBans(client: Client) {
  const due = await prisma.tempBan.findMany({ where: { until: { lte: new Date() } }, take: 50 });
  for (const t of due) {
    const guild = client.guilds.cache.get(t.guildId);
    if (!guild) continue; // another copy of the bot may own it; try later
    await prisma.tempBan.delete({ where: { id: t.id } }).catch(() => null);
    mark(guild.id, t.userId); // don't pass this unban on
    const lifted = await guild.bans.remove(t.userId, "Temp ban is up").then(() => true).catch(() => false);
    if (!lifted) continue; // already unbanned by hand
    await logCase({ guildId: guild.id, userId: t.userId, action: "UNBAN", reason: "Temp ban ended", moderatorId: client.user!.id, client }).catch(() => null);
    let dm = "";
    if (t.dmInvite) {
      const url = await inviteFor(guild);
      const user = await client.users.fetch(t.userId).catch(() => null);
      const sent = url && user ? await user.send(`Your ban in **${guild.name}** is over. You're welcome back: ${url}`).then(() => true).catch(() => false) : false;
      dm = sent ? " and DMed them an invite back" : " (couldn't DM them an invite)";
    }
    const config = await guardConfig(guild.id);
    await sendStaffAlert(client, config, {
      embeds: [new EmbedBuilder().setColor(0x22c55e).setTitle("⏰ Temp ban ended").setDescription(`<@${t.userId}>'s ban is up, so Spartacus lifted it${dm}.${t.reason ? `\n**Original reason:** ${t.reason}` : ""}`)],
    });
  }
}

export function startTempBanJob(client: Client) {
  cron.schedule("* * * * *", () => {
    void liftDueTempBans(client).catch((err) => logError("bot", err));
  });
}

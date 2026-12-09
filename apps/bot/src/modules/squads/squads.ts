import { ButtonInteraction, ChannelType, Client, PermissionFlagsBits, type OverwriteResolvable } from "discord.js";
import { logError } from "@spartacus/db";
import { rsvpOptionName, sanitizeRsvpOptions } from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { isModuleEnabled } from "../../lib/moduleGate";
import { buildSquadPayload, takenSpots } from "../../lib/squadRender";
import { isLeader } from "../../lib/leader";

// Squad voice is removed once it's been empty this long after opening,
// and always this long after the start time.
const EMPTY_GRACE_MS = 15 * 60 * 1000;
const MAX_LIFE_MS = 12 * 60 * 60 * 1000;

const MEMBER_ALLOW = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.Speak, PermissionFlagsBits.Stream, PermissionFlagsBits.UseVAD];

// A button on a Squad Sign-up (customId squad:<postId>:<key>). One pick per
// person: another button moves them, their own button again takes them off.
// Once every spot is taken nobody new can take one, but people already in
// can still switch or drop out, which frees the spot.
export async function handleSquadButton(interaction: ButtonInteraction) {
  const [, postId, key] = interaction.customId.split(":");
  await interaction.deferUpdate(); // Discord gives up after 3 seconds

  const post = await prisma.squadPost.findUnique({ where: { id: postId } });
  if (!post) return void (await interaction.followUp({ content: "This sign-up no longer exists.", ephemeral: true }));
  const options = sanitizeRsvpOptions(post.rsvpOptions);
  const option = options.find((o) => o.key === key);
  if (!option) return void (await interaction.followUp({ content: "That button was removed from this sign-up.", ephemeral: true }));

  const userId = interaction.user.id;
  const where = { postId_userId: { postId, userId } };
  const all = await prisma.squadSignup.findMany({ where: { postId } });
  const mine = all.find((s) => s.userId === userId);
  const goingKeys = new Set(options.filter((o) => o.going).map((o) => o.key));
  const wasGoing = Boolean(mine && goingKeys.has(mine.choice));

  let note: string | null = null;
  let nowGoing = wasGoing;
  if (mine?.choice === option.key) {
    await prisma.squadSignup.delete({ where });
    nowGoing = false;
    note = `Took you off **${rsvpOptionName(option)}**.`;
  } else {
    if (option.going && !wasGoing && post.maxSignups && takenSpots(options, all).length >= post.maxSignups) {
      await interaction.followUp({ content: `🔒 This squad is full (${post.maxSignups}/${post.maxSignups}). If someone drops out, a spot opens up.`, ephemeral: true });
      return;
    }
    await prisma.squadSignup.upsert({ where, create: { postId, userId, choice: option.key }, update: { choice: option.key } });
    nowGoing = option.going;
  }

  // Keep the squad voice channel's guest list in step.
  if (post.vcChannelId && !post.vcClosedAt && wasGoing !== nowGoing) {
    const vc = await interaction.client.channels.fetch(post.vcChannelId).catch(() => null);
    if (vc && vc.type === ChannelType.GuildVoice) {
      if (nowGoing) await vc.permissionOverwrites.edit(userId, { ViewChannel: true, Connect: true, Speak: true, Stream: true, UseVAD: true }).catch(() => null);
      else await vc.permissionOverwrites.delete(userId).catch(() => null);
    }
  }

  const signups = await prisma.squadSignup.findMany({ where: { postId }, orderBy: { signedUpAt: "asc" } });
  const payload = await buildSquadPayload(post, signups);
  await interaction.editReply({ content: payload.content ?? null, embeds: payload.embeds ?? [], components: payload.components ?? [] });
  if (note) await interaction.followUp({ content: note, ephemeral: true });
}

async function syncPost(client: Client, postId: string) {
  const post = await prisma.squadPost.findUnique({ where: { id: postId } });
  if (!post) return;
  await prisma.squadPost.update({ where: { id: post.id }, data: { needsSync: false } });
  if (!(await isModuleEnabled(post.guildId, "EVENTS"))) return;
  const channel = await client.channels.fetch(post.channelId).catch(() => null);
  if (!isSendableChannel(channel)) return;
  const signups = await prisma.squadSignup.findMany({ where: { postId: post.id }, orderBy: { signedUpAt: "asc" } });
  const payload = await buildSquadPayload(post, signups);

  if (post.messageId) {
    const msg = await channel.messages.fetch(post.messageId).catch(() => null);
    if (msg) {
      await msg.edit({ content: payload.content ?? null, embeds: payload.embeds ?? [], components: payload.components ?? [] }).catch((err) => logError("bot", err, post.guildId));
      return;
    }
  }
  const sent = await channel.send(payload).catch((err) => {
    logError("bot", err, post.guildId);
    return null;
  });
  if (sent) await prisma.squadPost.update({ where: { id: post.id }, data: { messageId: sent.id } });
}

async function openVoice(client: Client, postId: string) {
  // Claim it first so two bot copies can't both make one.
  const claimed = await prisma.squadPost.updateMany({ where: { id: postId, vcCreatedAt: null }, data: { vcCreatedAt: new Date() } });
  if (claimed.count !== 1) return;
  const post = await prisma.squadPost.findUnique({ where: { id: postId } });
  if (!post || !(await isModuleEnabled(post.guildId, "EVENTS"))) return;
  const guild = client.guilds.cache.get(post.guildId);
  if (!guild) return;

  const options = sanitizeRsvpOptions(post.rsvpOptions);
  const signups = await prisma.squadSignup.findMany({ where: { postId } });
  const squad = takenSpots(options, signups).map((s) => s.userId);

  const parent = post.vcCategoryId ? guild.channels.cache.get(post.vcCategoryId) : null;
  const overwrites: OverwriteResolvable[] = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.Connect] },
    { id: client.user!.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.Connect, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.MoveMembers] },
    ...squad.map((id) => ({ id, allow: MEMBER_ALLOW })),
  ];

  // The voice channel is named after the post's first embed title.
  const design = post.creatorData as { embeds?: Array<{ title?: string }> } | null;
  // Channel names can't show server emojis, mentions or markdown, so strip them.
  const title =
    (design?.embeds?.find((e) => e.title)?.title ?? "")
      .replace(/\{[^}]+\}/g, "")
      .replace(/<a?:\w+:\d+>/g, "")
      .replace(/<(@[!&]?|#)\d+>/g, "")
      .replace(/<t:\d+(:\w)?>/g, "")
      .replace(/[*_~`|>#]/g, "")
      .replace(/\s+/g, " ")
      .trim() || "Squad";
  const vc = await guild.channels
    .create({
      name: `🔒 ${title}`.slice(0, 100),
      type: ChannelType.GuildVoice,
      parent: parent && parent.type === ChannelType.GuildCategory ? parent.id : undefined,
      userLimit: post.maxSignups && post.maxSignups <= 99 ? post.maxSignups : 0,
      permissionOverwrites: overwrites,
      reason: "Squad Sign-up starting",
    })
    .catch((err) => {
      logError("bot", err, post.guildId);
      return null;
    });
  if (!vc) {
    await prisma.squadPost.update({ where: { id: postId }, data: { vcClosedAt: new Date() } });
    const channel = await client.channels.fetch(post.channelId).catch(() => null);
    if (isSendableChannel(channel)) await channel.send("⚠️ I couldn't make the squad voice channel. Give Spartacus the **Manage Channels** permission.").catch(() => null);
    return;
  }
  await prisma.squadPost.update({ where: { id: postId }, data: { vcChannelId: vc.id, needsSync: true } });

  const channel = await client.channels.fetch(post.channelId).catch(() => null);
  if (isSendableChannel(channel) && squad.length) {
    await channel
      .send({
        content: `🔊 Squad voice is open: <#${vc.id}>\n${squad.map((id) => `<@${id}>`).join(" ")}`,
        reply: post.messageId ? { messageReference: post.messageId, failIfNotExists: false } : undefined,
      })
      .catch(() => null);
  }
}

async function closeVoiceIfDone(client: Client, post: { id: string; vcChannelId: string | null; vcCreatedAt: Date | null; startsAt: Date | null }) {
  const vc = post.vcChannelId ? await client.channels.fetch(post.vcChannelId).catch(() => null) : null;
  const now = Date.now();
  const opened = post.vcCreatedAt?.getTime() ?? now;
  const tooOld = now - (post.startsAt?.getTime() ?? opened) > MAX_LIFE_MS;
  if (vc && vc.type === ChannelType.GuildVoice) {
    const empty = vc.members.size === 0;
    if (!tooOld && !(empty && now - opened > EMPTY_GRACE_MS)) return;
    await vc.delete("Squad finished").catch(() => null);
  }
  await prisma.squadPost.update({ where: { id: post.id }, data: { vcClosedAt: new Date(), needsSync: true } });
}

let running = false;
export function startSquadJob(client: Client) {
  setInterval(async () => {
    if (running || !isLeader()) return;
    running = true;
    try {
      for (const p of await prisma.squadPost.findMany({ where: { needsSync: true }, select: { id: true }, take: 20 })) await syncPost(client, p.id);
      const due = await prisma.squadPost.findMany({
        where: { vcEnabled: true, vcCreatedAt: null, startsAt: { lte: new Date() }, messageId: { not: null } },
        select: { id: true },
        take: 10,
      });
      for (const p of due) await openVoice(client, p.id);
      const open = await prisma.squadPost.findMany({
        where: { vcChannelId: { not: null }, vcClosedAt: null },
        select: { id: true, vcChannelId: true, vcCreatedAt: true, startsAt: true },
        take: 50,
      });
      for (const p of open) await closeVoiceIfDone(client, p);
    } catch (err) {
      logError("bot", err);
    } finally {
      running = false;
    }
  }, 15_000);
}

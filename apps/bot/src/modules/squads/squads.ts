import { ButtonInteraction, Client } from "discord.js";
import { logError } from "@spartacus/db";
import { rsvpOptionName, sanitizeRsvpOptions, spotKeys } from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { isModuleEnabled } from "../../lib/moduleGate";
import { buildSquadPayload, takenSpots } from "../../lib/squadRender";
import { isLeader } from "../../lib/leader";
import { closePrivateVoiceIfDone, createPrivateVoice, setVoiceAccess, voiceChannelName } from "../../lib/privateVoice";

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
  const goingKeys = spotKeys(options);
  const wasGoing = Boolean(mine && goingKeys.has(mine.choice));
  const takesSpot = goingKeys.has(option.key);

  let note: string | null = null;
  let nowGoing = wasGoing;
  if (mine?.choice === option.key) {
    await prisma.squadSignup.delete({ where });
    nowGoing = false;
    note = `Took you off **${rsvpOptionName(option)}**.`;
  } else {
    if (takesSpot && !wasGoing && post.maxSignups && takenSpots(options, all).length >= post.maxSignups) {
      await interaction.followUp({ content: `🔒 This squad is full (${post.maxSignups}/${post.maxSignups}). If someone drops out, a spot opens up.`, ephemeral: true });
      return;
    }
    await prisma.squadSignup.upsert({ where, create: { postId, userId, choice: option.key }, update: { choice: option.key } });
    nowGoing = takesSpot;
  }

  // Keep the squad voice channel's guest list in step.
  if (post.vcChannelId && !post.vcClosedAt && wasGoing !== nowGoing) await setVoiceAccess(interaction.client, post.vcChannelId, userId, nowGoing);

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

  // The voice channel is named after the post's first embed title.
  const design = post.creatorData as { embeds?: Array<{ title?: string }> } | null;
  const vc = await createPrivateVoice(client, guild, {
    name: voiceChannelName(design?.embeds?.find((e) => e.title)?.title, "Squad"),
    categoryId: post.vcCategoryId,
    members: squad,
    userLimit: post.maxSignups,
    reason: "Squad Sign-up starting",
  });
  const channel = await client.channels.fetch(post.channelId).catch(() => null);
  if (!vc) {
    await prisma.squadPost.update({ where: { id: postId }, data: { vcClosedAt: new Date() } });
    if (isSendableChannel(channel)) await channel.send("⚠️ I couldn't make the squad voice channel. Give Spartacus the **Manage Channels** permission.").catch(() => null);
    return;
  }
  await prisma.squadPost.update({ where: { id: postId }, data: { vcChannelId: vc.id, needsSync: true } });

  if (isSendableChannel(channel) && squad.length) {
    await channel
      .send({
        content: `🔊 Squad voice is open: <#${vc.id}>\n${squad.map((id) => `<@${id}>`).join(" ")}`,
        reply: post.messageId ? { messageReference: post.messageId, failIfNotExists: false } : undefined,
      })
      .catch(() => null);
  }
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
      for (const p of open) {
        if (await closePrivateVoiceIfDone(client, p.vcChannelId!, p.vcCreatedAt, p.startsAt)) {
          await prisma.squadPost.update({ where: { id: p.id }, data: { vcClosedAt: new Date(), needsSync: true } });
        }
      }
    } catch (err) {
      logError("bot", err);
    } finally {
      running = false;
    }
  }, 15_000);
}

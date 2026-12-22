import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Interaction,
  type MessageMentionOptions,
  type ModalSubmitInteraction,
} from "discord.js";
import type { MultiPoll } from "@prisma/client";
import { cleanMpParts, mpAnswerText, mpCurrentPart, mpResultFields, mpTally, type MpAnswer, type MpPart, type MpVoteRow } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { withLock } from "../../lib/lock";
import { isLeader } from "../../lib/leader";

// Posts & Stats › Multi-part Polls. The post has a Vote button (mp:v:<id>).
// Voting is a private message that walks through the parts: each button
// (mp:o:<id>:<step>:<k>) leads to the next part its answer points to, a
// "write your own" button (mp:w:<id>:<step>) opens a pop-up (mp:m:<id>:<step>),
// and Back (mp:b:<id>:<step>) undoes the last answer. The answers so far are
// kept in memory until the last part, then saved as one vote. <step> is how
// many answers they had, so a tap on an old question is caught.

const PROGRESS_MS = 30 * 60_000;
const progress = new Map<string, { answers: MpAnswer[]; at: number }>();
const keyOf = (pollId: string, userId: string) => `${pollId}:${userId}`;
const partsOf = (p: MultiPoll): MpPart[] => cleanMpParts(p.parts);
const colorOf = (p: MultiPoll) => (/^#[0-9a-f]{6}$/i.test(p.color) ? parseInt(p.color.slice(1), 16) : 0xf2b33d);

function sweep() {
  const old = Date.now() - PROGRESS_MS;
  for (const [k, v] of progress) if (v.at < old) progress.delete(k);
}

async function votesOf(id: string): Promise<MpVoteRow[]> {
  const rows = await prisma.multiPollVote.findMany({ where: { pollId: id }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({ userId: r.userId, name: r.name, answers: Array.isArray(r.answers) ? (r.answers as unknown as MpAnswer[]) : [] }));
}

function postPayload(p: MultiPoll, votes: MpVoteRow[]) {
  const parts = partsOf(p);
  const closes = p.open && p.closesAt ? `\n\n⏰ Closes <t:${Math.floor(p.closesAt.getTime() / 1000)}:R>` : "";
  const e = new EmbedBuilder()
    .setColor(colorOf(p))
    .setTitle(`🗳️ ${p.title}`.slice(0, 256))
    .setDescription(`${p.intro ? `${p.intro}\n\n` : ""}*Tap Vote. Your answers decide the next question.*${closes}`.slice(0, 4096));
  const show = p.results === "live" || (p.results === "closed" && !p.open);
  if (show) e.addFields(mpResultFields(parts, mpTally(parts, votes)).slice(0, 25));
  else e.addFields({ name: "Results", value: p.results === "closed" ? "🔒 Results show when the vote closes." : "🔒 Results go to staff." });
  e.setFooter({ text: `${votes.length} ${votes.length === 1 ? "person" : "people"} voted · ${p.open ? (p.change ? "You can change your vote" : "One vote each") : "Closed"}` });
  const button = new ButtonBuilder()
    .setCustomId(`mp:v:${p.id}`)
    .setLabel(p.open ? "Vote" : "Voting closed")
    .setEmoji("🗳️")
    .setStyle(p.open ? ButtonStyle.Primary : ButtonStyle.Secondary)
    .setDisabled(!p.open);
  const roles = (Array.isArray(p.pingRoleIds) ? (p.pingRoleIds as string[]) : []).filter((id) => /^\d{15,25}$/.test(id));
  return {
    content: roles.map((r) => `<@&${r}>`).join(" ") || undefined,
    embeds: [e],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
    allowedMentions: { roles, parse: [] } as MessageMentionOptions,
  };
}

/** Posts the poll, or brings its message up to date. Returns an error sentence, or null when it worked. */
export async function syncMultiPoll(client: Client, id: string): Promise<string | null> {
  return withLock(`mp:${id}`, async () => {
    const p = await prisma.multiPoll.findUnique({ where: { id } });
    if (!p) return "That poll is gone.";
    const channel = await client.channels.fetch(p.channelId).catch(() => null);
    if (!isSendableChannel(channel)) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
    const body = postPayload(p, await votesOf(id));
    if (p.messageId) {
      // Edits leave the ping alone, so nobody is pinged again.
      const edited = await channel.messages.edit(p.messageId, { embeds: body.embeds, components: body.components, allowedMentions: { parse: [] } }).catch(() => null);
      if (edited) return null;
    }
    const sent = await channel.send(body).catch((e: Error) => e);
    if (sent instanceof Error) {
      if (!p.messageId) return `Discord said no: ${sent.message}`;
      logError("bot", sent, p.guildId);
      return null;
    }
    await prisma.multiPoll.update({ where: { id }, data: { messageId: sent.id } });
    return null;
  });
}

export async function removeMultiPoll(client: Client, id: string) {
  const p = await prisma.multiPoll.findUnique({ where: { id } });
  if (!p?.messageId) return;
  const channel = await client.channels.fetch(p.channelId).catch(() => null);
  if (isSendableChannel(channel)) await channel.messages.delete(p.messageId).catch(() => null);
}

/** Closes polls whose time is up, once a minute. */
export function startMultiPollCloser(client: Client) {
  setInterval(async () => {
    if (!isLeader()) return;
    sweep();
    const due = await prisma.multiPoll.findMany({ where: { open: true, closesAt: { lte: new Date() } }, select: { id: true }, take: 20 }).catch(() => []);
    for (const p of due) {
      await prisma.multiPoll.update({ where: { id: p.id }, data: { open: false } }).catch(() => null);
      await syncMultiPoll(client, p.id).catch(() => null);
    }
  }, 60_000).unref();
}

// One part as a private message: the trail so far, the question, its buttons.
function partPayload(p: MultiPoll, part: MpPart, answers: MpAnswer[]) {
  const step = answers.length;
  const trail = answers.length ? `\n-# ${answers.map(mpAnswerText).join(" → ")}`.slice(0, 600) : "";
  const buttons = part.options.map((o, k) =>
    new ButtonBuilder()
      .setCustomId(`mp:o:${p.id}:${step}:${k}`)
      .setLabel(`${o.emoji ? `${o.emoji} ` : ""}${o.label}`.slice(0, 80))
      .setStyle(ButtonStyle.Primary)
  );
  if (part.writeIn) buttons.push(new ButtonBuilder().setCustomId(`mp:w:${p.id}:${step}`).setLabel(`✏️ ${part.writeLabel}`.slice(0, 80)).setStyle(ButtonStyle.Secondary));
  const rows = [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(0, 5))];
  if (step) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`mp:b:${p.id}:${step}`).setLabel("← Back").setStyle(ButtonStyle.Secondary)));
  return { content: `**Question ${step + 1}**${trail}\n### ${part.q}`, embeds: [], components: rows };
}

function donePayload(p: MultiPoll, answers: MpAnswer[]) {
  const parts = partsOf(p);
  const lines = answers.map((a) => `• ${parts.find((x) => x.id === a.partId)?.q ?? "?"} **${mpAnswerText(a)}**`);
  const rows = p.change && p.open ? [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`mp:v:${p.id}`).setLabel("🔁 Change my vote").setStyle(ButtonStyle.Secondary))] : [];
  return { content: `✅ **Your vote is in. Thanks!**\n${lines.join("\n")}`.slice(0, 2000), embeds: [], components: rows };
}

const stale = "That question is out of date. Press 🗳️ Vote on the poll to start again.";

export async function handleMultiPoll(interaction: Interaction) {
  if (!interaction.isButton() && !interaction.isModalSubmit()) return;
  const [, kind, id, stepStr, kStr] = interaction.customId.split(":");
  const p = await prisma.multiPoll.findUnique({ where: { id } });
  if (!p) return void (await interaction.reply({ content: "This poll was deleted.", ephemeral: true }));
  if (!p.open) return void (await interaction.reply({ content: "🔒 This vote is closed.", ephemeral: true }));
  const parts = partsOf(p);
  const key = keyOf(p.id, interaction.user.id);

  if (kind === "v" && interaction.isButton()) {
    const mine = await prisma.multiPollVote.findUnique({ where: { pollId_userId: { pollId: p.id, userId: interaction.user.id } } });
    if (mine && !p.change) {
      const answers = Array.isArray(mine.answers) ? (mine.answers as unknown as MpAnswer[]) : [];
      return void (await interaction.reply({ content: `You already voted, and changing votes is off for this poll.\n-# ${answers.map(mpAnswerText).join(" → ")}`, ephemeral: true }));
    }
    sweep();
    progress.set(key, { answers: [], at: Date.now() });
    // From the "Change my vote" button the private message is reused.
    const body = partPayload(p, parts[0], []);
    if (interaction.message.flags.has("Ephemeral")) await interaction.update(body);
    else await interaction.reply({ ...body, ephemeral: true });
    return;
  }

  const state = progress.get(key);
  const step = Number(stepStr);
  if (!state || state.answers.length !== step) return void (await interaction.reply({ content: stale, ephemeral: true }));
  const part = mpCurrentPart(parts, state.answers);
  state.at = Date.now();

  if (kind === "b" && interaction.isButton()) {
    state.answers.pop();
    const back = mpCurrentPart(parts, state.answers);
    if (!back) return void (await interaction.reply({ content: stale, ephemeral: true }));
    return void (await interaction.update(partPayload(p, back, state.answers)));
  }
  if (!part) return void (await interaction.reply({ content: stale, ephemeral: true }));

  if (kind === "w" && interaction.isButton()) {
    const modal = new ModalBuilder()
      .setCustomId(`mp:m:${p.id}:${step}`)
      .setTitle(p.title.slice(0, 45))
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder().setCustomId("text").setLabel(part.q.slice(0, 45)).setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100).setPlaceholder("Type your answer")
        )
      );
    return void (await interaction.showModal(modal));
  }

  let answer: MpAnswer | null = null;
  if (kind === "o" && interaction.isButton()) {
    const o = part.options[Number(kStr)];
    if (o) answer = { partId: part.id, label: o.label };
  } else if (kind === "m" && interaction.isModalSubmit()) {
    const text = interaction.fields.getTextInputValue("text").trim();
    if (text) answer = { partId: part.id, text };
  }
  if (!answer) return void (await interaction.reply({ content: stale, ephemeral: true }));
  state.answers.push(answer);

  const next = mpCurrentPart(parts, state.answers);
  const update = (body: ReturnType<typeof partPayload>) =>
    interaction.isButton() ? interaction.update(body) : interaction.isFromMessage() ? interaction.update(body) : interaction.reply({ ...body, ephemeral: true });
  if (next) return void (await update(partPayload(p, next, state.answers)));

  // The last part: save the whole path as one vote.
  const answers = state.answers.slice();
  progress.delete(key);
  const member = interaction.member && "displayName" in interaction.member ? interaction.member.displayName : null;
  const name = (member ?? interaction.user.globalName ?? interaction.user.username).slice(0, 80);
  await prisma.multiPollVote.upsert({
    where: { pollId_userId: { pollId: p.id, userId: interaction.user.id } },
    create: { pollId: p.id, userId: interaction.user.id, name, answers: answers as unknown as object[] },
    update: { name, answers: answers as unknown as object[] },
  });
  await update(donePayload(p, answers));
  await syncMultiPoll(interaction.client, p.id).catch(() => null);
}

export type MultiPollTap = ButtonInteraction | ModalSubmitInteraction;

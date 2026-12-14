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
import type { Questionnaire } from "@prisma/client";
import { QN_LIMITS, qnAnswerFields, qnAnswersFooter, qnPingText, qnPostBody, qnPostFooter, type QnAnswerRow, type QnQuestion } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { withLock } from "../../lib/lock";

// Posts & Stats › Questionnaires. The post has the questions and an Answer
// button (qn:answer:<id>), which opens a pop-up with every question
// (qn:modal:<id>). Answers collect in one embed the bot keeps editing: under
// the post when shown to everyone, and a staff copy with names.

const questionsOf = (q: Questionnaire): QnQuestion[] =>
  (Array.isArray(q.questions) ? (q.questions as unknown as QnQuestion[]) : []).filter((x) => x && typeof x.q === "string").slice(0, 5);
const show = (q: Questionnaire) => (q.show === "hidden" ? "hidden" : "everyone") as "everyone" | "hidden";
const colorOf = (q: Questionnaire) => (/^#[0-9a-f]{6}$/i.test(q.color) ? parseInt(q.color.slice(1), 16) : 0x4a95ff);
const oneEach = (q: Questionnaire) => q.oneEach || q.locked;

async function channelOf(client: Client, id: string | null) {
  if (!id) return null;
  const channel = await client.channels.fetch(id).catch(() => null);
  return isSendableChannel(channel) ? channel : null;
}

async function answersOf(id: string): Promise<QnAnswerRow[]> {
  const rows = await prisma.questionnaireAnswer.findMany({ where: { questionnaireId: id }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({ userId: r.userId, name: r.name, texts: Array.isArray(r.texts) ? (r.texts as string[]) : [], edited: r.edited }));
}

function postPayload(q: Questionnaire, count: number) {
  const e = new EmbedBuilder().setColor(colorOf(q)).setTitle(`📋 ${q.title}`.slice(0, 256)).setDescription(qnPostBody(q.intro, questionsOf(q)).slice(0, 4096));
  const foot = qnPostFooter({ count, showCount: q.showCount, show: show(q), locked: q.locked, open: q.open });
  if (foot) e.setFooter({ text: foot });
  const button = new ButtonBuilder()
    .setCustomId(`qn:answer:${q.id}`)
    .setLabel((q.open ? q.button || "Answer" : "Closed").slice(0, 80))
    .setEmoji("✍️")
    .setStyle(q.open ? ButtonStyle.Success : ButtonStyle.Secondary)
    .setDisabled(!q.open);
  // The roles (or @everyone / @here) to ping. Only the first post pings: edits never notify.
  const roles = (Array.isArray(q.pingRoleIds) ? (q.pingRoleIds as string[]) : []).filter((id) => /^\d{15,25}$/.test(id));
  const all = q.pingAll === "everyone" || q.pingAll === "here" ? q.pingAll : null;
  const content = qnPingText({ pingRoleIds: roles, pingAll: all });
  return {
    content: content || undefined,
    embeds: [e],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
    allowedMentions: { roles, parse: all ? ["everyone"] : [] } as MessageMentionOptions,
  };
}

function answersPayload(q: Questionnaire, answers: QnAnswerRow[], staff: boolean) {
  const { fields, hidden } = qnAnswerFields(questionsOf(q), answers, staff || q.names, q.title.length);
  const e = new EmbedBuilder()
    .setColor(colorOf(q))
    .setTitle(`${staff ? "🔒 Staff copy: " : "📥 Answers: "}${q.title}`.slice(0, 256))
    .setFooter({ text: qnAnswersFooter({ count: answers.length, hidden, staff, show: show(q), locked: q.locked, open: q.open }) })
    .setTimestamp(new Date());
  if (fields.length) e.addFields(fields);
  else e.setDescription("No answers yet. This message updates as they come in.");
  return { embeds: [e], components: [], allowedMentions: { parse: [] } as MessageMentionOptions };
}

/**
 * Posts the questionnaire, or brings every message up to date: the post, the
 * public answers embed (added or removed when you show / hide answers), and
 * the staff copy. Returns an error sentence, or null when it worked.
 */
export async function syncQuestionnaire(client: Client, id: string): Promise<string | null> {
  return withLock(`qn:${id}`, async () => {
    const q = await prisma.questionnaire.findUnique({ where: { id } });
    if (!q) return "That questionnaire is gone.";
    const answers = await answersOf(id);
    const channel = await channelOf(client, q.channelId);
    if (!channel) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
    const data: Partial<Pick<Questionnaire, "messageId" | "publicMessageId" | "staffMessageId">> = {};

    // Edit a message we posted; post a new one if it was deleted.
    const put = async (ch: NonNullable<Awaited<ReturnType<typeof channelOf>>>, msgId: string | null, body: ReturnType<typeof postPayload> | ReturnType<typeof answersPayload>) => {
      if (msgId) {
        const edited = await ch.messages.edit(msgId, body).catch(() => null);
        if (edited) return msgId;
      }
      const sent = await ch.send(body).catch((e: Error) => e);
      if (sent instanceof Error) throw new Error(`Discord said no: ${sent.message}`);
      return sent.id;
    };

    try {
      data.messageId = await put(channel, q.messageId, postPayload(q, answers.length));
      if (show(q) === "everyone") data.publicMessageId = await put(channel, q.publicMessageId, answersPayload(q, answers, false));
      else if (q.publicMessageId) {
        await channel.messages.delete(q.publicMessageId).catch(() => null);
        data.publicMessageId = null;
      }
      const staff = await channelOf(client, q.staffChannelId);
      if (staff) data.staffMessageId = await put(staff, q.staffMessageId, answersPayload(q, answers, true));
    } catch (e) {
      // The first post failed: say why. Later edits failing just wait for the next change.
      if (!q.messageId) {
        for (const m of [data.messageId, data.publicMessageId]) if (m) await channel.messages.delete(m).catch(() => null);
        const where = data.messageId ? " (the staff channel)" : "";
        return `${e instanceof Error ? e.message : "Couldn't post it."}${where}`;
      }
      logError("bot", e, q.guildId);
    }
    await prisma.questionnaire.update({ where: { id }, data });
    return null;
  });
}

/** Deletes every message of a questionnaire (the row is removed by the caller). */
export async function removeQuestionnaire(client: Client, id: string): Promise<void> {
  const q = await prisma.questionnaire.findUnique({ where: { id } });
  if (!q) return;
  const channel = await channelOf(client, q.channelId);
  for (const m of [q.messageId, q.publicMessageId]) if (channel && m) await channel.messages.delete(m).catch(() => null);
  const staff = await channelOf(client, q.staffChannelId);
  if (staff && q.staffMessageId) await staff.messages.delete(q.staffMessageId).catch(() => null);
}

async function answerButton(i: ButtonInteraction, id: string) {
  const q = await prisma.questionnaire.findFirst({ where: { id, guildId: i.guildId ?? "" } });
  if (!q) return void (await i.reply({ content: "This questionnaire was removed.", ephemeral: true }));
  if (!q.open) return void (await i.reply({ content: "⛔ This questionnaire isn't taking answers right now.", ephemeral: true }));
  const mine = oneEach(q) ? await prisma.questionnaireAnswer.findFirst({ where: { questionnaireId: id, userId: i.user.id } }) : null;
  if (mine && q.locked) return void (await i.reply({ content: "🔒 You already answered, and answers are locked, so it can't be changed.", ephemeral: true }));
  const before = mine && Array.isArray(mine.texts) ? (mine.texts as string[]) : [];
  const modal = new ModalBuilder().setCustomId(`qn:modal:${id}`).setTitle((q.title.length > 45 ? q.title.slice(0, 44) + "…" : q.title) || "Questionnaire");
  questionsOf(q).forEach((x, n) => {
    const input = new TextInputBuilder()
      .setCustomId(`a${n}`)
      .setLabel(x.q.slice(0, QN_LIMITS.question))
      .setStyle(x.long ? TextInputStyle.Paragraph : TextInputStyle.Short)
      .setMaxLength(x.long ? QN_LIMITS.long : QN_LIMITS.short)
      .setRequired(true)
      .setPlaceholder(q.locked ? "Answers are locked: you can't change this after sending." : "Type your answer");
    if (before[n]) input.setValue(before[n].slice(0, x.long ? QN_LIMITS.long : QN_LIMITS.short));
    modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
  });
  await i.showModal(modal);
}

async function answerModal(i: ModalSubmitInteraction, id: string) {
  const q = await prisma.questionnaire.findFirst({ where: { id, guildId: i.guildId ?? "" } });
  if (!q) return void (await i.reply({ content: "This questionnaire was removed.", ephemeral: true }));
  if (!q.open) return void (await i.reply({ content: "⛔ It stopped taking answers before you sent yours.", ephemeral: true }));
  const texts = questionsOf(q).map((_, n) => {
    try {
      return i.fields.getTextInputValue(`a${n}`).trim();
    } catch {
      return "";
    }
  });
  const name = (i.member && "displayName" in i.member ? i.member.displayName : null) || i.user.globalName || i.user.username;
  const mine = oneEach(q) ? await prisma.questionnaireAnswer.findFirst({ where: { questionnaireId: id, userId: i.user.id } }) : null;
  if (mine && q.locked) return void (await i.reply({ content: "🔒 You already answered, and answers are locked, so it can't be changed.", ephemeral: true }));
  if (mine) await prisma.questionnaireAnswer.update({ where: { id: mine.id }, data: { texts, name, edited: true } });
  else await prisma.questionnaireAnswer.create({ data: { questionnaireId: id, userId: i.user.id, name, texts } });

  const where = show(q) === "everyone" ? " It's in the answers under the questions." : " Only staff can see it.";
  await i.reply({ content: `✅ ${mine ? "Your answer was changed." : "Got it! Your answers were sent."}${where}${q.locked ? " Answers are locked, so this is final." : ""}${q.dmCopy ? " A copy is in your DMs." : ""}`, ephemeral: true });
  // Live updates off: the answer is saved, and the embeds change when staff press Update now.
  if (q.live) await syncQuestionnaire(i.client, id).catch((e) => logError("bot", e, q.guildId));

  if (q.dmCopy) {
    const lines = questionsOf(q).map((x, n) => `**${x.q}**\n${texts[n] || "—"}`).join("\n\n");
    await i.user
      .send({ content: `📋 Your answers to **${q.title}** in **${i.guild?.name ?? "the server"}**:\n\n${lines}`.slice(0, 2000), allowedMentions: { parse: [] } })
      .catch(() => null);
  }
}

/** qn:answer:<id> (the button) and qn:modal:<id> (the pop-up). */
export async function handleQuestionnaire(i: Interaction) {
  if (!("customId" in i)) return;
  const [, kind, id] = String(i.customId).split(":");
  if (i.isButton() && kind === "answer") return answerButton(i, id);
  if (i.isModalSubmit() && kind === "modal") return answerModal(i, id);
}

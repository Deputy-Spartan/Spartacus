import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Client,
  type ForumChannel,
  type GuildForumTag,
  type Interaction,
  type ModalSubmitInteraction,
  type User,
} from "discord.js";
import type { Application, ApplicationType, ReviewPanel } from "@prisma/client";
import { cleanAppReview, cleanReviewQuestions, reviewAsks, reviewPostTitle, reviewStars, starTag, type ReviewQuestion } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { postLog } from "../logging/logSink";

// Reviews. A review panel's button (rv:open:p<panelId>) or the DM sent after
// an application decision (stars right in the DM, for a<applicationId>)
// leads to 1–5 star buttons (rv:star:<src>:<n>), then a pop-up with the
// questions (rvm:<src>:<n>). Each review becomes its own forum post.

const GOLD = 0xf2b33d;
const colorOf = (hex: string) => (/^#[0-9a-f]{6}$/i.test(hex) ? parseInt(hex.slice(1), 16) : GOLD);

interface Setup {
  guildId: string;
  source: "panel" | "app";
  sourceId: string;
  what: string; // the thing being reviewed, for the post title
  emoji: string;
  questions: ReviewQuestion[];
  forumId: string | null;
  tagStars: boolean;
  anon: boolean;
  replies: boolean;
  once: boolean;
  staffLog: boolean;
  result: "accepted" | "denied" | null; // application reviews only
  tagResult: boolean;
}

function panelSetup(p: ReviewPanel): Setup {
  return {
    guildId: p.guildId,
    source: "panel",
    sourceId: p.id,
    what: p.name,
    emoji: p.emoji || "⭐",
    questions: cleanReviewQuestions(p.questions),
    forumId: p.forumId,
    tagStars: p.tagStars,
    anon: p.anon,
    replies: p.replies,
    once: p.once,
    staffLog: p.staffLog,
    result: null,
    tagResult: false,
  };
}

function appSetup(a: Application, t: ApplicationType): Setup | null {
  const r = cleanAppReview(t.review);
  const result = a.status === "ACCEPTED" ? "accepted" : a.status === "DENIED" ? "denied" : null;
  if (!result || !reviewAsks(r, result)) return null;
  return {
    guildId: a.guildId,
    source: "app",
    sourceId: a.id,
    what: `${t.name} application`,
    emoji: t.emoji || "📝",
    questions: r.questions,
    forumId: r.forumId,
    tagStars: r.tagStars,
    anon: r.anon,
    replies: false, // staff answer applicants in tickets, not under their review
    once: true,
    staffLog: true,
    result,
    tagResult: r.tagResult,
  };
}

// src is "p<panelId>" or "a<applicationId>". Returns the setup, or a sentence saying why not.
async function setupFor(src: string, userId: string): Promise<Setup | string> {
  const id = src.slice(1);
  if (src.startsWith("p")) {
    const panel = await prisma.reviewPanel.findUnique({ where: { id } });
    return panel ? panelSetup(panel) : "These reviews were turned off.";
  }
  const app = await prisma.application.findUnique({ where: { id } });
  if (!app || app.userId !== userId) return "This review isn't for you.";
  const type = app.typeId ? await prisma.applicationType.findUnique({ where: { id: app.typeId } }) : null;
  return (type && appSetup(app, type)) || "Reviews for this application were turned off.";
}

function starRow(src: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    [1, 2, 3, 4, 5].map((n) =>
      new ButtonBuilder()
        .setCustomId(`rv:star:${src}:${n}`)
        .setLabel(`${n} ⭐`)
        .setStyle(n >= 4 ? ButtonStyle.Success : n === 3 ? ButtonStyle.Primary : ButtonStyle.Secondary)
    )
  );
}

/** The review panel: its message with the "Leave a review" button. Returns an error sentence, or null. */
export async function postReviewPanel(client: Client, id: string): Promise<string | null> {
  const p = await prisma.reviewPanel.findUnique({ where: { id } });
  if (!p) return "That review button is gone.";
  if (!p.channelId) return "Pick a channel for the button first.";
  const channel = await client.channels.fetch(p.channelId).catch(() => null);
  if (!isSendableChannel(channel)) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
  const embed = new EmbedBuilder().setColor(colorOf(p.color)).setTitle(`${p.emoji} ${p.title}`.slice(0, 256)).setDescription(p.text.slice(0, 4096) || null);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`rv:open:p${p.id}`).setLabel((p.buttonLabel || "Leave a review").slice(0, 80)).setEmoji("⭐").setStyle(ButtonStyle.Success)
  );
  const payload = { embeds: [embed], components: [row], allowedMentions: { parse: [] as [] } };
  if (p.messageId) {
    const old = await channel.messages.fetch(p.messageId).catch(() => null);
    if (old) {
      await old.edit(payload);
      return null;
    }
  }
  const sent = await channel.send(payload).catch(() => null);
  if (!sent) return "Discord wouldn't let Spartacus post there.";
  await prisma.reviewPanel.update({ where: { id }, data: { messageId: sent.id } });
  return null;
}

export async function removeReviewPanel(client: Client, p: { channelId: string | null; messageId: string | null }) {
  if (!p.channelId || !p.messageId) return;
  const channel = await client.channels.fetch(p.channelId).catch(() => null);
  if (!isSendableChannel(channel)) return;
  const msg = await channel.messages.fetch(p.messageId).catch(() => null);
  await msg?.delete().catch(() => null);
}

/** After Accept / Deny: DM the applicant the review request, when the type asks for one. */
export async function sendReviewRequest(user: User, applicationId: string) {
  const app = await prisma.application.findUnique({ where: { id: applicationId } });
  const type = app?.typeId ? await prisma.applicationType.findUnique({ where: { id: app.typeId } }) : null;
  if (!app || !type || !appSetup(app, type)) return;
  const r = cleanAppReview(type.review);
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setTitle("⭐ Leave a review")
    .setDescription(r.dm.replace(/{application}/g, type.name).replace(/{type}/g, type.name).slice(0, 4096))
    .setFooter({ text: "Tap how many stars to give. It takes a minute." });
  await user.send({ embeds: [embed], components: [starRow(`a${app.id}`)] }).catch(() => null);
}

export async function handleReview(interaction: Interaction) {
  if (interaction.isButton()) return onButton(interaction);
  if (interaction.isModalSubmit()) return onModal(interaction);
}

async function onButton(i: ButtonInteraction) {
  const [, action, src, n] = i.customId.split(":");
  const setup = await setupFor(src, i.user.id);
  if (typeof setup === "string") return void (await i.reply({ content: setup, ephemeral: true }));
  if (!setup.forumId) return void (await i.reply({ content: "Reviews don't have a forum to go to yet. Tell a staff member.", ephemeral: true }));

  if (action === "open") {
    const old = setup.once ? await prisma.review.findFirst({ where: { source: setup.source, sourceId: setup.sourceId, userId: i.user.id } }) : null;
    await i.reply({
      content: `${setup.emoji} **How many stars for ${setup.what}?**${old ? `\n-# You gave ${reviewStars(old.stars)} before. A new review replaces it.` : ""}`,
      components: [starRow(src)],
      ephemeral: true,
    });
    return;
  }

  const stars = Math.max(1, Math.min(5, Number(n) || 0));
  if (!setup.questions.length) {
    await i.deferReply({ ephemeral: true });
    return void (await i.editReply(await saveReview(i, setup, stars, [])));
  }
  const modal = new ModalBuilder().setCustomId(`rvm:${src}:${stars}`).setTitle(`${reviewStars(stars)} ${setup.what}`.slice(0, 45));
  setup.questions.forEach((q, idx) =>
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId(`q${idx}`)
          .setLabel(q.label.slice(0, 45))
          .setStyle(q.long ? TextInputStyle.Paragraph : TextInputStyle.Short)
          .setRequired(q.required)
          .setMaxLength(q.long ? 1000 : 200)
      )
    )
  );
  await i.showModal(modal);
}

async function onModal(i: ModalSubmitInteraction) {
  const [, src, n] = i.customId.split(":");
  const setup = await setupFor(src, i.user.id);
  if (typeof setup === "string") return void (await i.reply({ content: setup, ephemeral: true }));
  await i.deferReply({ ephemeral: true });
  const answers = setup.questions.map((q, idx) => ({ label: q.label, answer: (i.fields.getTextInputValue(`q${idx}`) ?? "").trim() }));
  await i.editReply(await saveReview(i, setup, Math.max(1, Math.min(5, Number(n) || 0)), answers));
}

// A forum tag by name, made if missing (Discord allows 20 per forum).
async function tagNamed(forum: ForumChannel, name: string, emoji: string): Promise<GuildForumTag | null> {
  const found = forum.availableTags.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (found) return found;
  if (forum.availableTags.length >= 20 || !forum.manageable) return null;
  const updated = await forum.setAvailableTags([...forum.availableTags, { name, emoji: { id: null, name: emoji }, moderated: true }], `Reviews: ${name} tag`).catch(() => null);
  return updated?.availableTags.find((t) => t.name === name) ?? null;
}

async function saveReview(i: ButtonInteraction | ModalSubmitInteraction, s: Setup, stars: number, answers: { label: string; answer: string }[]): Promise<string> {
  try {
    const forum = await i.client.channels.fetch(s.forumId!).catch(() => null);
    if (!forum || forum.type !== ChannelType.GuildForum) return "The reviews forum is missing. Tell a staff member.";
    const guild = forum.guild;
    const member = await guild.members.fetch(i.user.id).catch(() => null);
    const name = member?.displayName ?? i.user.globalName ?? i.user.username;
    const shownName = s.anon ? "Anonymous" : name;

    const embed = new EmbedBuilder()
      .setColor(stars >= 4 ? 0x22c55e : stars === 3 ? GOLD : 0xef4444)
      .setTitle(`${s.emoji} ${s.what}`.slice(0, 256))
      .setDescription(`## ${reviewStars(stars)}\n${stars} out of 5`)
      .setTimestamp(new Date());
    if (s.anon) embed.setAuthor({ name: "Anonymous member" });
    else embed.setAuthor({ name, iconURL: i.user.displayAvatarURL() });
    for (const a of answers) embed.addFields({ name: a.label.slice(0, 256), value: (a.answer || "*No answer*").slice(0, 1024) });
    if (s.result) embed.setFooter({ text: s.result === "accepted" ? "✅ Their application was accepted" : "❌ Their application was denied" });

    const tags: string[] = [];
    if (s.tagStars) {
      const t = await tagNamed(forum, starTag(stars), "⭐");
      if (t) tags.push(t.id);
    }
    if (s.tagResult && s.result) {
      const t = await tagNamed(forum, s.result === "accepted" ? "Accepted" : "Denied", s.result === "accepted" ? "✅" : "❌");
      if (t) tags.push(t.id);
    }
    const title = reviewPostTitle(stars, shownName, s.what);
    const content = s.anon ? undefined : `<@${i.user.id}>`;

    // One review per person: their new review replaces the old post's words.
    const old = s.once ? await prisma.review.findFirst({ where: { source: s.source, sourceId: s.sourceId, userId: i.user.id }, orderBy: { createdAt: "desc" } }) : null;
    let threadId: string | null = null;
    if (old?.threadId) {
      const thread = await forum.threads.fetch(old.threadId).catch(() => null);
      if (thread) {
        if (thread.archived) await thread.setArchived(false).catch(() => null);
        const starter = await thread.fetchStarterMessage().catch(() => null);
        await starter?.edit({ content: content ?? null, embeds: [embed], allowedMentions: { parse: [] } }).catch(() => null);
        await thread.edit({ name: title, appliedTags: tags }).catch(() => null);
        threadId = thread.id;
      }
    }
    if (!threadId) {
      const thread = await forum.threads
        .create({ name: title, message: { content, embeds: [embed], allowedMentions: { parse: [] } }, appliedTags: tags, reason: `Review by ${i.user.tag}` })
        .catch(() => null);
      if (!thread) return "Spartacus couldn't post in the reviews forum. Tell a staff member it needs Send Messages and Create Posts there.";
      threadId = thread.id;
      if (!s.replies) await thread.setLocked(true, "Reviews: replies are off").catch(() => null);
    }

    const data = { stars, answers, threadId, result: s.result };
    if (old) await prisma.review.update({ where: { id: old.id }, data });
    else await prisma.review.create({ data: { ...data, guildId: s.guildId, source: s.source, sourceId: s.sourceId, userId: i.user.id } });

    // The staff copy always names who wrote it, even for anonymous reviews.
    if (s.staffLog) {
      const log = new EmbedBuilder()
        .setColor(GOLD)
        .setTitle(`⭐ ${old ? "Review changed" : "New review"}: ${s.what}`.slice(0, 256))
        .setDescription(`${reviewStars(stars)} by <@${i.user.id}> (${i.user.tag})${s.anon ? " · posted as Anonymous" : ""}\n[Open the post](https://discord.com/channels/${guild.id}/${threadId})`)
        .addFields(answers.map((a) => ({ name: a.label.slice(0, 256), value: (a.answer || "*No answer*").slice(0, 1024) })));
      await postLog(i.client, guild.id, "logReviews", log, { aboutChannelId: forum.id });
    }
    return old ? "✅ Your review was updated. Thanks!" : `✅ Thanks for the review! It's posted here: <#${threadId}>`;
  } catch (err) {
    logError("bot", err, s.guildId);
    return "Something went wrong saving your review.";
  }
}

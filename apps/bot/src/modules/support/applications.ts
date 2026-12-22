import {
  ActionRowBuilder,
  BaseMessageOptions,
  ButtonInteraction,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  Guild,
  GuildMember,
  EmbedBuilder,
  Events,
  Message,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  StringSelectMenuInteraction,
  User,
} from "discord.js";
import {
  type AppFlow,
  type AppQuestion,
  appDefaultIntro,
  appFillTokens,
  appHowToAnswer,
  appProgressBar,
  cleanAppFlow,
  cleanAppQuestions,
  cleanIdList,
  cleanRoleIds,
  isChoiceKind,
  appWordCount,
  appWordTag,
} from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { replyBody } from "../../lib/replyEmbed";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";

export const name = Events.MessageCreate;

type Answer = { label: string; answer: string };
type TypeRow = NonNullable<Awaited<ReturnType<typeof prisma.applicationType.findUnique>>>;

// The draft sits at -1 while the opening message waits for its Start button.
const WAITING_FOR_START = -1;

const questionsOf = (type: { questions: unknown }): AppQuestion[] => cleanAppQuestions(type.questions);
const flowOf = (type: { flow?: unknown }): AppFlow => cleanAppFlow(type.flow);
const hexToInt = (hex: string) => parseInt(hex.slice(1), 16);
const answersOf = (draft: { answers: unknown }): Answer[] => (Array.isArray(draft.answers) ? (draft.answers as Answer[]) : []);

const BUTTON_STYLE = {
  primary: ButtonStyle.Primary,
  secondary: ButtonStyle.Secondary,
  success: ButtonStyle.Success,
  danger: ButtonStyle.Danger,
} as const;

// Each question goes out as its own embed: the question as the title, the
// help line under it, how to answer, and a progress bar in the footer.
// Button and drop-down questions carry their choices underneath.
function questionMessage(type: TypeRow, questions: AppQuestion[], index: number): BaseMessageOptions {
  const flow = flowOf(type);
  const q = questions[index];
  const total = questions.length;
  const embed = new EmbedBuilder().setColor(hexToInt(flow.questionColor)).setTitle(q.label.slice(0, 256));
  if (flow.showNumber) {
    // A custom server emoji would show as raw text in the author line.
    const emoji = type.emoji && !type.emoji.includes("<") ? `${type.emoji} ` : "";
    embed.setAuthor({ name: `${emoji}${type.name} · Question ${index + 1} of ${total}`.slice(0, 256) });
  }
  embed.setDescription(
    (q.hint ? `${q.hint}\n\n` : "") + `*${appHowToAnswer(q, flow)}*` + (q.required ? "" : "\n*Optional, you can skip this one.*")
  );
  if (flow.showBar) embed.setFooter({ text: `${appProgressBar(index, total)}  ${index + 1}/${total}` });

  const rows: Array<ActionRowBuilder<ButtonBuilder> | ActionRowBuilder<StringSelectMenuBuilder>> = [];
  if (q.kind === "buttons") {
    for (let r = 0; r < q.options.length; r += 5) {
      rows.push(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          q.options.slice(r, r + 5).map((label, j) =>
            new ButtonBuilder().setCustomId(`appdm:ans:${index}:${r + j}`).setLabel(label.slice(0, 80)).setStyle(BUTTON_STYLE[q.btnStyle])
          )
        )
      );
    }
  }
  if (q.kind === "menu") {
    rows.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`appdm:menu:${index}`)
          .setPlaceholder(q.multi ? "Pick one or more…" : "Pick an answer…")
          .setMinValues(1)
          .setMaxValues(q.multi ? q.options.length : 1)
          .addOptions(q.options.map((label, j) => ({ label: label.slice(0, 100), value: String(j) })))
      )
    );
  }
  const extra: ButtonBuilder[] = [];
  if (!q.required) extra.push(new ButtonBuilder().setCustomId(`appdm:skip:${index}`).setLabel("Skip").setStyle(ButtonStyle.Secondary));
  if (flow.cancelButton) extra.push(new ButtonBuilder().setCustomId("appdm:cancel").setLabel("Cancel application").setStyle(ButtonStyle.Danger));
  if (extra.length) rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(extra));

  return { embeds: [embed], components: rows.slice(0, 5) };
}

// Sends a question and stamps the draft with when it showed up, so typed
// messages from before then aren't taken as its answer. If the DM fails the
// stamp is still set, so the person isn't stuck.
async function sendQuestion(user: User, type: TypeRow, questions: AppQuestion[], index: number) {
  const sent = await user.send(questionMessage(type, questions, index)).catch(() => null);
  await prisma.applicationDraft
    .updateMany({ where: { userId: user.id, typeId: type.id, questionIndex: index }, data: { askedAt: sent?.createdAt ?? new Date() } })
    .catch(() => null);
}

// The opening DM, always on its own: the dashboard's embed for it if one was
// made, otherwise the opening text inside a simple embed. With the Start
// button turned on, questions begin only when it's tapped.
async function introMessage(type: TypeRow, guildId: string, questions: AppQuestion[]): Promise<BaseMessageOptions> {
  const flow = flowOf(type);
  const values = { type: type.name, count: questions.length, start: flow.startLabel };
  const text = appFillTokens(type.introMessage || appDefaultIntro(flow), values).slice(0, 4096);
  const body = await replyBody(guildId, type.replyEmbeds, "introMessage", text, { type: type.name, count: String(questions.length), start: flow.startLabel });

  let embeds = body.embeds ?? [];
  let content = body.content;
  if (!embeds.length) {
    const embed = new EmbedBuilder().setColor(hexToInt(flow.introColor)).setDescription(text || "​");
    const title = appFillTokens(flow.introTitle, values).trim();
    if (title) embed.setTitle(title.slice(0, 256));
    embeds = [embed];
    content = "";
  }

  const components = [...((body.components ?? []) as NonNullable<BaseMessageOptions["components"]>)];
  if (flow.introMode === "button") {
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("appdm:start").setLabel(flow.startLabel.slice(0, 80)).setStyle(ButtonStyle.Success).setEmoji("▶️")
    );
    if (flow.cancelButton) row.addComponents(new ButtonBuilder().setCustomId("appdm:cancel").setLabel("Not now").setStyle(ButtonStyle.Secondary));
    components.push(row);
  }
  return { content: content || undefined, embeds, components: components.slice(0, 5) };
}

// Applications are done over DM, one question at a time. A draft on
// ApplicationDraft tracks where in the question list a given user is.
export async function handleApplyButton(
  interaction: ButtonInteraction | StringSelectMenuInteraction,
  panelId: string,
  typeId?: string
) {
  const panel = await prisma.applicationPanel.findUnique({ where: { id: panelId } });
  if (!panel || panel.paused) {
    await interaction.reply({ content: "This application isn't accepting submissions right now.", ephemeral: true });
    return;
  }

  const resolvedTypeId = interaction.isStringSelectMenu() ? interaction.values[0] : typeId;
  const type = resolvedTypeId ? await prisma.applicationType.findUnique({ where: { id: resolvedTypeId } }) : null;
  if (!type) {
    await interaction.reply({ content: "This application type isn't configured yet.", ephemeral: true });
    return;
  }
  if (!type.enabled || cleanIdList(panel.closedTypeIds).includes(type.id)) {
    await interaction.reply({ content: `**${type.name}** applications are closed right now. Check back later.`, ephemeral: true });
    return;
  }

  const questions = questionsOf(type);
  if (questions.length === 0) {
    await interaction.reply({ content: "This application type has no questions configured yet.", ephemeral: true });
    return;
  }

  const existing = await prisma.applicationDraft.findUnique({ where: { userId: interaction.user.id } });
  if (existing) {
    await interaction.reply({
      content: existing.typeId === type.id
        ? "You already have an application in progress — check your DMs and keep answering, or ignore this to start over."
        : "You already have a different application in progress in your DMs. Finish or ignore that one first.",
      ephemeral: true,
    });
    if (existing.typeId === type.id) return;
  }

  const flow = flowOf(type);
  const sent = await interaction.user.send(await introMessage(type, panel.guildId, questions)).catch(() => null);
  if (!sent) {
    if (!interaction.replied) {
      await interaction.reply({ content: "⚠️ I couldn't DM you — please enable DMs from server members and try again.", ephemeral: true });
    }
    return;
  }

  const startAt = flow.introMode === "button" ? WAITING_FOR_START : 0;
  await prisma.applicationDraft.upsert({
    where: { userId: interaction.user.id },
    create: { guildId: panel.guildId, panelId, typeId: type.id, userId: interaction.user.id, questionIndex: startAt, answers: [], askedAt: null },
    update: { guildId: panel.guildId, panelId, typeId: type.id, questionIndex: startAt, answers: [], askedAt: null },
  });
  if (startAt === 0) await sendQuestion(interaction.user, type, questions, 0);

  if (!interaction.replied) await interaction.reply({ content: "📬 Check your DMs — I've sent you the application.", ephemeral: true });
}

// Applications sent from the dashboard straight to someone's DMs have no
// panel behind them; their drafts and submissions carry this instead.
export const DIRECT_PANEL_ID = "direct";

/** A copy of the DM as sent, so the dashboard can show staff what the person got. */
export interface DmPreview {
  content: string;
  embeds: Array<{ color: number | null; author: string | null; title: string | null; description: string | null; footer: string | null }>;
  buttons: Array<{ label: string; style: number }>;
}
type SendResult = { ok: true; tag: string; preview: DmPreview } | { ok: false; error: string };

function previewOf(m: Message): DmPreview {
  const buttons: DmPreview["buttons"] = [];
  for (const row of m.components) {
    const json = row.toJSON() as unknown as { components?: Array<{ type: number; label?: string; style?: number }> };
    for (const c of json.components ?? []) if (c.type === 2 && c.label) buttons.push({ label: c.label, style: c.style ?? 2 });
  }
  return {
    content: m.content,
    embeds: m.embeds.map((e) => ({ color: e.color, author: e.author?.name ?? null, title: e.title, description: e.description, footer: e.footer?.text ?? null })),
    buttons,
  };
}

/**
 * Dashboard › Applications › Send to DMs: starts an application in a
 * person's DMs, the same as if they had tapped Apply on a panel. They don't
 * have to be in the server, but Discord only lets a bot DM people who share a
 * server with it and allow DMs.
 */
export async function sendApplicationToUser(
  client: Client,
  guildId: string,
  typeId: string,
  who: string,
  opts: { self?: boolean; slashOnly?: boolean } = {}
): Promise<SendResult> {
  if (!(await isModuleEnabled(guildId, "APPLICATIONS"))) return { ok: false, error: "Turn on the Applications module first." };
  const type = await prisma.applicationType.findFirst({ where: { id: typeId, guildId, ...(opts.slashOnly ? { slashCommand: true } : {}) } });
  if (!type) return { ok: false, error: opts.slashOnly ? "Pick an application from the list." : "That application type is gone." };
  if (!type.enabled) return { ok: false, error: `${type.name} is switched off. Turn it on first.` };
  const questions = questionsOf(type);
  if (!questions.length) return { ok: false, error: "This application has no questions yet." };

  const guild = await client.guilds.fetch(guildId).catch(() => null);
  const raw = who.trim().replace(/^<@!?(\d+)>$/, "$1").replace(/^@/, "");
  if (!raw) return { ok: false, error: "Type their user ID or username." };
  let user: User | null = null;
  if (/^\d{15,25}$/.test(raw)) {
    user = await client.users.fetch(raw).catch(() => null);
    if (!user) return { ok: false, error: "No Discord account has that user ID." };
  } else {
    const q = raw.toLowerCase();
    const found = guild ? await guild.members.search({ query: raw, limit: 10 }).catch(() => null) : null;
    const member = found?.find((m) => [m.user.username, m.user.globalName, m.displayName].some((n) => n?.toLowerCase() === q));
    if (!member) return { ok: false, error: `Nobody named "${raw}" is in your server. For someone outside it, use their user ID.` };
    user = member.user;
  }
  if (user.bot) return { ok: false, error: "That's a bot." };
  const tag = user.globalName ? `${user.globalName} (@${user.username})` : `@${user.username}`;

  const existing = await prisma.applicationDraft.findUnique({ where: { userId: user.id } });
  if (existing && (existing.guildId !== guildId || existing.typeId !== type.id)) {
    return { ok: false, error: opts.self ? "You're in the middle of another application. Finish it in your DMs first." : `${tag} is in the middle of another application. Wait until they finish it.` };
  }

  const intro = await introMessage(type, guildId, questions);
  const from = opts.self ? "" : `📨 **${guild?.name ?? "A server"}** sent you an application.`;
  const sent = await user.send({ ...intro, content: [from, intro.content].filter(Boolean).join("\n") || undefined }).catch(() => null);
  if (!sent) {
    return {
      ok: false,
      error: opts.self
        ? "I couldn't DM you. Turn on DMs from server members (Server name › Privacy Settings) and try again."
        : `Discord wouldn't let Spartacus DM ${tag}. They need to be in a server with Spartacus and have DMs open. If they aren't, send them the server invite instead.`,
    };
  }

  const startAt = flowOf(type).introMode === "button" ? WAITING_FOR_START : 0;
  await prisma.applicationDraft.upsert({
    where: { userId: user.id },
    create: { guildId, panelId: DIRECT_PANEL_ID, typeId: type.id, userId: user.id, questionIndex: startAt, answers: [], askedAt: null },
    update: { guildId, panelId: DIRECT_PANEL_ID, typeId: type.id, questionIndex: startAt, answers: [], askedAt: null },
  });
  if (startAt === 0) await sendQuestion(user, type, questions, 0);
  return { ok: true, tag, preview: previewOf(sent) };
}

// An accepted applicant who isn't in the server yet gets a one-time invite,
// from the panel's channel when there is one, else the server's main channel.
async function inviteFor(guild: Guild, panelId: string): Promise<string | null> {
  const panel = panelId === DIRECT_PANEL_ID ? null : await prisma.applicationPanel.findUnique({ where: { id: panelId } });
  const me = guild.members.me;
  const ids = [panel?.channelId, guild.rulesChannelId, guild.systemChannelId].filter((x): x is string => !!x);
  const fallback = guild.channels.cache.find((c) => c.type === ChannelType.GuildText && !!me && c.permissionsFor(me).has(PermissionFlagsBits.CreateInstantInvite));
  if (fallback) ids.push(fallback.id);
  for (const id of ids) {
    const channel = await guild.channels.fetch(id).catch(() => null);
    if (!channel || !("createInvite" in channel)) continue;
    const invite = await channel.createInvite({ maxAge: 7 * 86_400, maxUses: 1, unique: true, reason: "Application accepted" }).catch(() => null);
    if (invite) return invite.url;
  }
  return null;
}

// Saves one answer, but only if the draft is still on that question (a
// double tap or a stale button can't answer twice). Returns what's next.
async function claimAnswer(draftId: string, index: number, answers: Answer[], total: number): Promise<"next" | "done" | null> {
  if (index + 1 < total) {
    // askedAt goes back to null until the next question is actually sent.
    const r = await prisma.applicationDraft.updateMany({ where: { id: draftId, questionIndex: index }, data: { questionIndex: index + 1, answers, askedAt: null } });
    return r.count ? "next" : null;
  }
  const r = await prisma.applicationDraft.deleteMany({ where: { id: draftId, questionIndex: index } });
  return r.count ? "done" : null;
}

// Discord can deliver two DMs from one person at the same moment. Each
// person's messages are handled one at a time, in order, so the second can't
// race ahead and answer the next question before it's even been shown.
const dmQueues = new Map<string, Promise<void>>();

// Typed answers. Every non-bot DM is checked against an in-progress draft
// (matched by userId only, since a DM channel carries no guildId).
export async function execute(message: Message) {
  if (message.author.bot || message.guild) return; // only DMs
  const userId = message.author.id;
  const run = (dmQueues.get(userId) ?? Promise.resolve()).then(() => handleDm(message)).catch(() => null);
  const queued = run.then(() => {
    if (dmQueues.get(userId) === queued) dmQueues.delete(userId);
  });
  dmQueues.set(userId, queued);
  await run;
}

// A message typed before the current question showed up (a second message for
// the last answer, or typing ahead) is added to the previous typed answer. It
// never answers a question the person hasn't seen yet.
async function addToPreviousAnswer(message: Message, draft: { id: string; questionIndex: number; answers: unknown }, questions: AppQuestion[], flow: AppFlow) {
  const text = message.content.trim();
  const prevIndex = draft.questionIndex - 1;
  const prev = questions[prevIndex];
  const answers = answersOf(draft);
  const last = answers[answers.length - 1];
  if (!text || !prev || isChoiceKind(prev.kind) || !last || last.label !== prev.label || last.answer === "(skipped)") {
    await message.reply("Hold on, that came in before the next question. Answer the question above, it's the one I'm waiting on.").catch(() => null);
    return;
  }
  const joined = last.answer === "(no answer)" ? text : `${last.answer}\n${text}`;
  const updated = [...answers.slice(0, -1), { label: last.label, answer: joined.slice(0, 1024) }];
  const r = await prisma.applicationDraft.updateMany({ where: { id: draft.id, questionIndex: draft.questionIndex }, data: { answers: updated } });
  if (r.count) {
    if (flow.wordCountDm) await stampWordCount(message, prev.label, appWordTag(appWordCount(joined), prev.minWords ?? 0, flow.wordCountStyle));
    await message
      .reply(`➕ Added that to your answer for question ${prevIndex + 1}. Answer the question above when you're ready.`)
      .catch(() => null);
  }
}

async function handleDm(message: Message) {
  const draft = await prisma.applicationDraft.findUnique({ where: { userId: message.author.id } });
  if (!draft) return;

  const enabled = await isModuleEnabled(draft.guildId, "APPLICATIONS");
  if (!enabled) {
    await prisma.applicationDraft.delete({ where: { id: draft.id } }).catch(() => null);
    await message.reply("⚠️ Applications got disabled for that server — this application has been cancelled.").catch(() => null);
    return;
  }

  const type = await prisma.applicationType.findUnique({ where: { id: draft.typeId } });
  if (!type) {
    await prisma.applicationDraft.delete({ where: { id: draft.id } }).catch(() => null);
    await message.reply("⚠️ This application type no longer exists — it's been cancelled.").catch(() => null);
    return;
  }

  if (draft.questionIndex === WAITING_FOR_START) {
    await message.reply(`Tap **${flowOf(type).startLabel}** on the message above when you're ready.`).catch(() => null);
    return;
  }

  const questions = questionsOf(type);
  const current = questions[draft.questionIndex];
  if (!current) {
    // The question list shrank mid-application; leave no dangling draft.
    await prisma.applicationDraft.delete({ where: { id: draft.id } }).catch(() => null);
    return;
  }

  // Sent before this question was on screen: it isn't this question's answer.
  if (!draft.askedAt || message.createdAt < draft.askedAt) {
    await addToPreviousAnswer(message, draft, questions, flowOf(type));
    return;
  }

  if (isChoiceKind(current.kind)) {
    await message.reply(`Use the ${current.kind === "buttons" ? "buttons" : "menu"} on the question above to answer this one.`).catch(() => null);
    return;
  }

  const answer = message.content.trim();
  if (current.required && !answer) {
    await message.reply("That question needs an answer — please reply with some text.").catch(() => null);
    return;
  }

  // Too short for this question's word minimum: ask again, don't move on
  // (unless this application lets short answers through).
  const flow = flowOf(type);
  const min = current.minWords ?? 0;
  const count = appWordCount(answer);
  if (answer && min > 0 && flow.enforceMinWords) {
    const n = count;
    if (n < min) {
      await message
        .reply(`✏️ That's **${n}** word${n === 1 ? "" : "s"}. This question needs at least **${min}**. Please write a bit more and send your whole answer again.`)
        .catch(() => null);
      return;
    }
  }

  const answers = [...answersOf(draft), { label: current.label, answer: (answer || "(no answer)").slice(0, 1024) }];
  const next = await claimAnswer(draft.id, draft.questionIndex, answers, questions.length);
  if (next && answer && flow.wordCountDm) await stampWordCount(message, current.label, appWordTag(count, min, flow.wordCountStyle));
  if (next === "next") await sendQuestion(message.author, type, questions, draft.questionIndex + 1);
  if (next === "done") await finalizeApplication(message.client, message.author, draft.guildId, draft.panelId, type, answers);
}

// "✍️ 62 words" on the answered question in their DMs, after the progress
// bar, like a timestamp. Its buttons go too, since that question is done.
const STAMP = "✍️ ";
async function stampWordCount(message: Message, label: string, tag: string) {
  const recent = await message.channel.messages.fetch({ limit: 15, before: message.id }).catch(() => null);
  const botId = message.client.user?.id;
  const asked = recent?.find((m) => m.author.id === botId && m.embeds[0]?.title === label.slice(0, 256));
  if (!asked) return;
  const old = asked.embeds[0];
  const base = (old.footer?.text ?? "").split(STAMP)[0].replace(/\s*·\s*$/, "").trim();
  const embed = EmbedBuilder.from(old).setFooter({ text: base ? `${base}  ·  ${STAMP}${tag}` : `${STAMP}${tag}` });
  await asked.edit({ embeds: [embed], components: [] }).catch(() => null);
}

// Start, Cancel, Skip, a choice button or a drop-down pick, all in the DM.
export async function handleApplicationDmComponent(interaction: ButtonInteraction | StringSelectMenuInteraction) {
  const [, action, indexStr, optionStr] = interaction.customId.split(":");
  const stale = () => interaction.reply({ content: "That question was already answered.", ephemeral: true }).catch(() => null);

  const draft = await prisma.applicationDraft.findUnique({ where: { userId: interaction.user.id } });
  if (!draft) {
    await interaction.update({ components: [] }).catch(() => null);
    await interaction.followUp({ content: "This application isn't active any more. You can apply again from the server." }).catch(() => null);
    return;
  }

  if (!(await isModuleEnabled(draft.guildId, "APPLICATIONS"))) {
    await prisma.applicationDraft.delete({ where: { id: draft.id } }).catch(() => null);
    await interaction.reply({ content: "⚠️ Applications got disabled for that server — this application has been cancelled." }).catch(() => null);
    return;
  }

  const type = await prisma.applicationType.findUnique({ where: { id: draft.typeId } });
  if (!type) {
    await prisma.applicationDraft.delete({ where: { id: draft.id } }).catch(() => null);
    await interaction.reply({ content: "⚠️ This application type no longer exists — it's been cancelled." }).catch(() => null);
    return;
  }
  const questions = questionsOf(type);

  if (action === "cancel") {
    await prisma.applicationDraft.deleteMany({ where: { id: draft.id } });
    await interaction.update({ components: [] }).catch(() => null);
    await interaction.followUp({ content: "Application cancelled." }).catch(() => null);
    return;
  }

  if (action === "start") {
    if (draft.questionIndex !== WAITING_FOR_START) return void stale();
    const r = await prisma.applicationDraft.updateMany({ where: { id: draft.id, questionIndex: WAITING_FOR_START }, data: { questionIndex: 0 } });
    if (!r.count) return void stale();
    await interaction.update({ components: [] }).catch(() => null);
    await sendQuestion(interaction.user, type, questions, 0);
    return;
  }

  const index = Number(indexStr);
  const q = questions[index];
  if (index !== draft.questionIndex || !q) return void stale();

  let answer: string | null = null;
  if (action === "ans" && interaction.isButton() && q.kind === "buttons") answer = q.options[Number(optionStr)] ?? null;
  if (action === "menu" && interaction.isStringSelectMenu() && q.kind === "menu") {
    const picked = q.options.filter((_, j) => interaction.values.includes(String(j)));
    answer = picked.length ? picked.join(", ") : null;
  }
  if (action === "skip" && !q.required) answer = "(skipped)";
  if (answer === null) return void stale();

  const answers = [...answersOf(draft), { label: q.label, answer: answer.slice(0, 1024) }];
  const next = await claimAnswer(draft.id, index, answers, questions.length);
  if (!next) return void stale();

  // Lock the answered question and show what they picked under it.
  const old = interaction.message.embeds[0];
  const embeds = old ? [EmbedBuilder.from(old).addFields({ name: "Your answer", value: answer.slice(0, 1024) })] : [];
  await interaction.update({ embeds, components: [] }).catch(() => null);

  if (next === "next") await sendQuestion(interaction.user, type, questions, index + 1);
  else await finalizeApplication(interaction.client, interaction.user, draft.guildId, draft.panelId, type, answers);
}

async function finalizeApplication(client: Client, user: User, guildId: string, panelId: string, type: TypeRow, answers: Answer[]) {
  const application = await prisma.application.create({
    data: { guildId, panelId, typeId: type.id, userId: user.id, answers },
  });

  const submittedText = (type.submittedMessage || "✅ Thanks — your application has been submitted for review!").replace(/{type}/g, type.name);
  await user.send(await replyBody(guildId, type.replyEmbeds, "submittedMessage", submittedText, { type: type.name })).catch(() => null);

  const guild = await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) return;

  const settings = await prisma.applicationSettings.findUnique({ where: { guildId } });
  const reviewChannelId = type.reviewChannelId ?? settings?.logChannelId;
  if (!reviewChannelId) return;

  const reviewChannel = await guild.channels.fetch(reviewChannelId).catch(() => null);
  if (!isSendableChannel(reviewChannel)) return;

  const staffRoleIds = Array.isArray(type.staffRoleIds) ? (type.staffRoleIds as string[]) : [];
  const settingsRoleIds = settings && Array.isArray(settings.supportRoleIds) ? (settings.supportRoleIds as string[]) : [];
  const pingRoles = [...new Set([...staffRoleIds, ...settingsRoleIds])];

  // Word counts next to each typed answer (skipped / blank ones get none).
  const flow = flowOf(type);
  const typed = new Map<string, string>();
  let typedTotal: number | null = null;
  if (flow.wordCountStaff) {
    for (const q of questionsOf(type)) {
      if (isChoiceKind(q.kind)) continue;
      const a = answers.find((x) => x.label === q.label);
      if (!a || a.answer === "(no answer)" || a.answer === "(skipped)") continue;
      const n = appWordCount(a.answer);
      typed.set(q.label, appWordTag(n, q.minWords ?? 0, flow.wordCountStyle));
      typedTotal = (typedTotal ?? 0) + n;
    }
  }

  // A Discord embed caps at 25 fields; the dashboard always has the full list.
  const embed = new EmbedBuilder()
    .setColor(0x4c8dff)
    .setTitle(`New Application — ${type.name}`)
    .setAuthor({ name: user.tag, iconURL: user.displayAvatarURL() })
    .addFields(
      answers.slice(0, 25).map((a, i) => {
        const tag = typed.get(a.label);
        // Keep the count when a long question is cut to fit Discord's 256.
        const name = tag ? `${`${i + 1}. ${a.label}`.slice(0, 256 - tag.length - 3)} · ${tag}` : `${i + 1}. ${a.label}`.slice(0, 256);
        return { name, value: a.answer.slice(0, 1024) || "​" };
      })
    )
    .setFooter({
      text: `Applicant ID: ${user.id}${typedTotal !== null ? ` · ${typedTotal} typed word${typedTotal === 1 ? "" : "s"} in all` : ""}${answers.length > 25 ? ` · ${answers.length - 25} more answer(s) on the dashboard` : ""}`,
    })
    .setTimestamp();

  const customResponses = Array.isArray(type.customResponses) ? (type.customResponses as Array<{ label: string }>) : [];

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`application:${application.id}:accept`).setLabel("Accept").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`application:${application.id}:deny`).setLabel("Deny").setStyle(ButtonStyle.Danger),
    // Extra staff-defined buttons (capped at 3 in the dashboard) — each just
    // DMs the applicant its message and doesn't touch the status.
    ...customResponses.slice(0, 3).map((r, i) =>
      new ButtonBuilder().setCustomId(`application:${application.id}:custom:${i}`).setLabel(r.label.slice(0, 80)).setStyle(ButtonStyle.Secondary)
    )
  );

  const sent = await reviewChannel
    .send({ content: pingRoles.map((r) => `<@&${r}>`).join(" ") || undefined, embeds: [embed], components: [row] })
    .catch(() => null);
  if (sent) await prisma.application.update({ where: { id: application.id }, data: { reviewMessageId: sent.id } });
}

// Gives and takes away the roles set for this type. Returns a short line for
// the review embed's footer.
async function applyAcceptRoles(interaction: ButtonInteraction, userId: string, type: TypeRow | null): Promise<string> {
  const give = cleanRoleIds(type?.acceptRoleIds);
  const take = cleanRoleIds(type?.removeRoleIds).filter((id) => !give.includes(id));
  if (!give.length && !take.length) return "";
  const guild = interaction.guild;
  const member = guild ? await guild.members.fetch(userId).catch(() => null) : null;
  if (!guild) return "";
  if (!member) return give.length ? " · Not in the server yet: roles are given when they join" : "";

  const usable = (id: string) => {
    const role = guild.roles.cache.get(id);
    return role && !role.managed && role.id !== guild.id ? role : null;
  };
  const toGive = give.map(usable).filter((r) => r !== null);
  const toTake = take.map(usable).filter((r) => r !== null && member.roles.cache.has(r.id));
  const reason = `Application accepted by ${interaction.user.tag}`;
  let failed = false;
  if (toGive.length) await member.roles.add(toGive.map((r) => r!.id), reason).catch(() => (failed = true));
  if (toTake.length) await member.roles.remove(toTake.map((r) => r!.id), reason).catch(() => (failed = true));
  if (failed) return " · Couldn't change roles (move the bot's role above them)";

  const bits: string[] = [];
  if (toGive.length) bits.push(`Gave ${toGive.map((r) => `@${r!.name}`).join(", ")}`);
  if (toTake.length) bits.push(`Took ${toTake.map((r) => `@${r!.name}`).join(", ")}`);
  return bits.length ? ` · ${bits.join(" · ")}` : "";
}

export async function handleApplicationReview(interaction: ButtonInteraction, applicationId: string, decision: "accept" | "deny") {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ content: "You don't have permission to review applications.", ephemeral: true });
    return;
  }

  const application = await prisma.application.findUnique({ where: { id: applicationId } });
  if (!application) {
    await interaction.reply({ content: "This application no longer exists.", ephemeral: true });
    return;
  }
  if (application.status !== "PENDING") {
    await interaction.reply({ content: `This application was already ${application.status.toLowerCase()}.`, ephemeral: true });
    return;
  }

  const type = application.typeId ? await prisma.applicationType.findUnique({ where: { id: application.typeId } }) : null;

  const status = decision === "accept" ? "ACCEPTED" : "DENIED";
  const claimed = await prisma.application.updateMany({ where: { id: applicationId, status: "PENDING" }, data: { status, reviewedBy: interaction.user.id } });
  if (!claimed.count) {
    await interaction.reply({ content: "Someone else just reviewed this application.", ephemeral: true });
    return;
  }

  await interaction.deferUpdate();
  const roleNote = decision === "accept" ? await applyAcceptRoles(interaction, application.userId, type) : "";

  const original = interaction.message;
  const embed = EmbedBuilder.from(original.embeds[0])
    .setColor(decision === "accept" ? 0x22c55e : 0xef4444)
    .setFooter({ text: `${decision === "accept" ? "Accepted" : "Denied"} by ${interaction.user.tag}${roleNote}`.slice(0, 2048) });
  await interaction.editReply({ embeds: [embed], components: [] }).catch(() => null);

  const template = decision === "accept" ? type?.acceptMessage : type?.denyMessage;
  const dmText = (template || (decision === "accept" ? "🎉 Your application was accepted!" : "Your application was not accepted this time.")).replace(
    /{type}/g,
    type?.name ?? "this role"
  );

  const applicant = await interaction.client.users.fetch(application.userId).catch(() => null);
  await applicant?.send(await replyBody(application.guildId, type?.replyEmbeds, decision === "accept" ? "acceptMessage" : "denyMessage", dmText, { type: type?.name ?? "this role" })).catch(() => null);

  // Accepted but not in the server (sent to their DMs from the dashboard): give them a way in.
  const guild = interaction.guild;
  if (decision === "accept" && applicant && guild && !(await guild.members.fetch(applicant.id).catch(() => null))) {
    const url = await inviteFor(guild, application.panelId);
    const note = url
      ? `📨 Join **${guild.name}** here: ${url}\n-# This invite works once and lasts 7 days.`
      : `Ask a staff member in **${guild.name}** for an invite to join.`;
    await applicant.send(note).catch(() => null);
  }

  // The review step: ask how applying went, when the type is set to.
  if (applicant) {
    const { sendReviewRequest } = await import("./reviews");
    await sendReviewRequest(applicant, application.id).catch(() => null);
  }
}

/**
 * Someone accepted by application joins (or rejoins) within 30 days: give
 * them the type's roles then, since they couldn't be given while they were
 * outside the server.
 */
export async function giveAcceptedRolesOnJoin(member: GuildMember) {
  if (!(await isModuleEnabled(member.guild.id, "APPLICATIONS"))) return;
  const app = await prisma.application.findFirst({
    where: { guildId: member.guild.id, userId: member.id, status: "ACCEPTED", createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) } },
    orderBy: { createdAt: "desc" },
  });
  if (!app?.typeId) return;
  const type = await prisma.applicationType.findUnique({ where: { id: app.typeId } });
  const roles = cleanRoleIds(type?.acceptRoleIds).filter((id) => {
    const role = member.guild.roles.cache.get(id);
    return role && !role.managed && role.id !== member.guild.id;
  });
  if (roles.length) await member.roles.add(roles, "Accepted by application before joining").catch(() => null);
}

// A staff-defined "custom response" button — DMs the applicant a canned
// message (e.g. "Waitlisted", "Need more info") without changing the
// application's status, so Accept/Deny stay usable afterward.
export async function handleApplicationCustomResponse(interaction: ButtonInteraction, applicationId: string, indexStr: string) {
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({ content: "You don't have permission to review applications.", ephemeral: true });
    return;
  }

  const application = await prisma.application.findUnique({ where: { id: applicationId } });
  if (!application) {
    await interaction.reply({ content: "This application no longer exists.", ephemeral: true });
    return;
  }

  const type = application.typeId ? await prisma.applicationType.findUnique({ where: { id: application.typeId } }) : null;
  const customResponses = Array.isArray(type?.customResponses) ? (type!.customResponses as Array<{ label: string; message: string }>) : [];
  const response = customResponses[Number(indexStr)];
  if (!response) {
    await interaction.reply({ content: "This response button is no longer configured.", ephemeral: true });
    return;
  }

  const dmText = response.message.replace(/{type}/g, type?.name ?? "this role");
  const applicant = await interaction.client.users.fetch(application.userId).catch(() => null);
  const sent = await applicant?.send(dmText).catch(() => null);

  await interaction.reply({
    content: sent ? `✅ Sent "${response.label}" to <@${application.userId}>.` : `⚠️ Couldn't DM <@${application.userId}> — they may have DMs closed.`,
    ephemeral: true,
  });
}

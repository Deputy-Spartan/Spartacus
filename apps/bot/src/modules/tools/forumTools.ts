import cron from "node-cron";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits as F,
  TextInputBuilder,
  TextInputStyle,
  ChannelFlags,
  type AnyThreadChannel,
  type ButtonInteraction,
  type ChannelSelectMenuInteraction,
  type Client,
  type ForumChannel,
  type GuildForumTag,
  type ModalSubmitInteraction,
} from "discord.js";
import { logError } from "@spartacus/db";
import { localClock, tagsFor, threadNameFrom, titleSimilarity, type ForumRule } from "@spartacus/shared";
import { guildsWith, readState, tool, writeState } from "../../lib/toolSettings";
import { isLeader } from "../../lib/leader";
import { addMessageAction } from "./messageTools";

// Forum tools: starter template, auto-tags, Solved and Claim buttons, post
// rules, duplicate finder, auto-close, weekly digest, message → forum post.

const isForum = (c: { type: ChannelType } | null | undefined): c is ForumChannel => !!c && c.type === ChannelType.GuildForum;

async function ruleFor(guildId: string, forumId: string | null): Promise<ForumRule | null> {
  if (!forumId) return null;
  const { forums } = await tool(guildId, "forumTools");
  return forums.find((f) => f.channelId === forumId) ?? null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// A forum tag by name, made if missing (Discord allows 20 per forum).
async function tagNamed(forum: ForumChannel, name: string, emoji: string): Promise<GuildForumTag | null> {
  const found = forum.availableTags.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (found) return found;
  if (forum.availableTags.length >= 20 || !forum.manageable) return null;
  const updated = await forum.setAvailableTags([...forum.availableTags, { name, emoji: { id: null, name: emoji }, moderated: true }], `Forum tools: ${name} tag`).catch(() => null);
  return updated?.availableTags.find((t) => t.name === name) ?? null;
}

function starterButtons(rule: ForumRule) {
  const row = new ActionRowBuilder<ButtonBuilder>();
  if (rule.solvedButton) row.addComponents(new ButtonBuilder().setCustomId("fpost:solved").setLabel("Mark solved").setEmoji("✅").setStyle(ButtonStyle.Success));
  if (rule.claimButton) row.addComponents(new ButtonBuilder().setCustomId("fpost:claim").setLabel("Claim (staff)").setEmoji("🙋").setStyle(ButtonStyle.Secondary));
  return row.components.length ? [row] : [];
}

export async function onForumThreadCreate(thread: AnyThreadChannel, newlyCreated: boolean) {
  if (!newlyCreated || !isLeader() || !isForum(thread.parent)) return;
  const rule = await ruleFor(thread.guildId, thread.parentId);
  if (!rule) return;
  const forum = thread.parent;
  await sleep(1500); // the first message arrives just after the post
  const starter = await thread.fetchStarterMessage().catch(() => null);
  const owner = thread.ownerId ? await thread.guild.members.fetch(thread.ownerId).catch(() => null) : null;
  const isStaff = !!owner?.permissions.has(F.ManageThreads);

  // Post rules: a tag, a long enough title, a picture.
  if (!isStaff) {
    const problems: string[] = [];
    if (rule.requireTag && !thread.appliedTags.length && forum.availableTags.length) problems.push("pick at least one tag");
    if (rule.minTitle && thread.name.trim().length < rule.minTitle) problems.push(`use a title of at least ${rule.minTitle} characters`);
    if (rule.requireImage && !starter?.attachments.some((a) => !!a.contentType?.startsWith("image/") || !!a.contentType?.startsWith("video/"))) problems.push("add a picture or video");
    if (problems.length) {
      if (owner) {
        await owner
          .send(`Your post "${thread.name}" in **${thread.guild.name}** › #${forum.name} was removed: please ${problems.join(", ")}.${starter?.content ? `\n\nHere's your text so you can post it again:\n${starter.content.slice(0, 1700)}` : ""}`)
          .catch(() => null);
      }
      await thread.delete(`Forum post rules: ${problems.join(", ")}`).catch(() => null);
      return;
    }
  }

  // Auto-tags from the title and first message.
  if (rule.autoTags.length) {
    const want = tagsFor(`${thread.name} ${starter?.content ?? ""}`, rule.autoTags).filter((id) => forum.availableTags.some((t) => t.id === id));
    const next = [...new Set([...thread.appliedTags, ...want])].slice(0, 5);
    if (next.length !== thread.appliedTags.length) await thread.setAppliedTags(next, "Auto-tag").catch(() => null);
  }

  // Starter template with the Solved / Claim buttons.
  const components = starterButtons(rule);
  if (rule.starterText.trim() || components.length) {
    await thread.send({ content: rule.starterText.trim() || "Buttons for this post:", components, allowedMentions: { parse: [] } }).catch(() => null);
  }

  // Similar posts.
  if (rule.findDuplicates) {
    const active = await forum.threads.fetchActive().catch(() => null);
    const archived = await forum.threads.fetchArchived({ limit: 100 }).catch(() => null);
    const others = [...(active?.threads.values() ?? []), ...(archived?.threads.values() ?? [])].filter((t) => t.id !== thread.id && t.parentId === forum.id);
    const similar = others
      .map((t) => ({ t, score: titleSimilarity(thread.name, t.name) }))
      .filter((x) => x.score >= 0.6)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    if (similar.length) {
      const solved = forum.availableTags.find((t) => t.name.toLowerCase() === "solved")?.id;
      await thread
        .send({ content: `🔎 These look similar. Did one already answer it?\n${similar.map((x) => `• <#${x.t.id}>${solved && x.t.appliedTags.includes(solved) ? " (Solved)" : ""}`).join("\n")}`, allowedMentions: { parse: [] } })
        .catch(() => null);
    }
  }
}

export async function handleForumPostButton(i: ButtonInteraction) {
  if (!i.inCachedGuild() || !i.channel?.isThread() || !isForum(i.channel.parent)) return;
  const thread = i.channel;
  const forum = i.channel.parent;
  const staff = i.memberPermissions.has(F.ManageThreads);
  if (i.customId === "fpost:solved") {
    if (i.user.id !== thread.ownerId && !staff) {
      await i.reply({ content: "Only the person who made this post (or staff) can mark it solved.", ephemeral: true });
      return;
    }
    const tag = await tagNamed(forum, "Solved", "✅");
    await i.reply({ content: `✅ Marked solved by <@${i.user.id}> and closed. Staff can reopen it.`, allowedMentions: { parse: [] } });
    if (tag) await thread.setAppliedTags([...new Set([tag.id, ...thread.appliedTags])].slice(0, 5), "Marked solved").catch(() => null);
    await thread.setLocked(true, "Marked solved").catch(() => null);
    await thread.setArchived(true, "Marked solved").catch(() => null);
    return;
  }
  if (i.customId === "fpost:claim") {
    if (!staff) {
      await i.reply({ content: "Only staff can claim posts.", ephemeral: true });
      return;
    }
    const tag = await tagNamed(forum, "Claimed", "🙋");
    if (tag) await thread.setAppliedTags([...new Set([tag.id, ...thread.appliedTags])].slice(0, 5), "Claimed").catch(() => null);
    const row = ActionRowBuilder.from(i.message.components[0] as never) as ActionRowBuilder<ButtonBuilder>;
    row.setComponents(row.components.map((b) => (b.data && "custom_id" in b.data && b.data.custom_id === "fpost:claim" ? ButtonBuilder.from(b.toJSON()).setDisabled(true).setLabel(`Claimed by ${i.member.displayName}`.slice(0, 80)) : b)));
    await i.update({ components: [row] });
    await thread.send({ content: `🙋 <@${i.user.id}> is handling this post.`, allowedMentions: { parse: [] } }).catch(() => null);
  }
}

// ---- Auto-close quiet posts ----

const snowflakeTime = (id: string) => Number(BigInt(id) >> 22n) + 1420070400000;

export async function runForumAutoClose(client: Client) {
  const rows = await guildsWith("forumTools");
  for (const { guildId, value } of rows) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    for (const rule of value.forums.filter((f) => f.closeDays > 0)) {
      const forum = guild.channels.cache.get(rule.channelId);
      if (!isForum(forum)) continue;
      const active = await forum.threads.fetchActive().catch(() => null);
      for (const t of active?.threads.values() ?? []) {
        if (t.parentId !== forum.id || t.flags.has(ChannelFlags.Pinned)) continue;
        const last = t.lastMessageId ? snowflakeTime(t.lastMessageId) : t.createdTimestamp ?? Date.now();
        if (Date.now() - last < rule.closeDays * 86_400_000) continue;
        await t.send({ content: `💤 Closed after ${rule.closeDays} days with no replies. Post here to reopen it.` }).catch(() => null);
        await t.setArchived(true, "No replies for a while").catch(() => null);
      }
    }
  }
}

// ---- Weekly digest ----

export async function runForumDigest(client: Client, force?: string) {
  const rows = force ? [{ guildId: force, value: await tool(force, "forumDigest") }] : await guildsWith("forumDigest");
  for (const { guildId, value } of rows) {
    const guild = client.guilds.cache.get(guildId);
    const out = value.channelId ? guild?.channels.cache.get(value.channelId) : null;
    if (!guild || !out || !("send" in out)) continue;
    if (!force) {
      const { timeZone } = await tool(guildId, "serverClock");
      const clock = localClock(new Date(), timeZone);
      const [h, m] = value.time.split(":").map(Number);
      if (clock.day !== value.day || clock.minutes !== h * 60 + m) continue;
      const done = await readState<string>(guildId, "forumDigestLast", "");
      if (done === clock.date) continue;
      await writeState(guildId, "forumDigestLast", clock.date);
    }
    const forums = [...guild.channels.cache.values()].filter(isForum).filter((f) => !value.forumIds.length || value.forumIds.includes(f.id));
    const weekAgo = Date.now() - 7 * 86_400_000;
    const embed = new EmbedBuilder().setColor(0xf97316).setTitle("🗞️ This week in the forums");
    let any = false;
    for (const f of forums.slice(0, 10)) {
      const active = await f.threads.fetchActive().catch(() => null);
      const archived = await f.threads.fetchArchived({ limit: 50 }).catch(() => null);
      const all = [...(active?.threads.values() ?? []), ...(archived?.threads.values() ?? [])].filter((t) => t.parentId === f.id);
      const fresh = all.filter((t) => (t.createdTimestamp ?? 0) > weekAgo);
      const busy = all.filter((t) => t.lastMessageId && snowflakeTime(t.lastMessageId) > weekAgo).sort((a, b) => (b.messageCount ?? 0) - (a.messageCount ?? 0));
      if (!fresh.length && !busy.length) continue;
      any = true;
      const lines = [`**${fresh.length}** new post${fresh.length === 1 ? "" : "s"}`];
      for (const t of busy.slice(0, 3)) lines.push(`• <#${t.id}> · ${t.messageCount ?? 0} replies`);
      embed.addFields({ name: `#${f.name}`, value: lines.join("\n").slice(0, 1024) });
    }
    if (!any) embed.setDescription("Quiet week: no new posts or replies.");
    await out.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => null);
  }
}

// ---- Message tools: make a forum post from a message ----

addMessageAction({
  id: "forumpost",
  label: "Make a forum post from this",
  description: "Starts a forum post with this message (and its replies)",
  emoji: "🗂️",
  needs: F.ManageMessages,
  run: async (i, message) => {
    await i.update({
      content: "Which forum should the post go in?",
      components: [
        new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
          new ChannelSelectMenuBuilder().setCustomId(`fmake:${message.channelId}:${message.id}`).setPlaceholder("Pick a forum").addChannelTypes(ChannelType.GuildForum),
        ),
      ],
    });
  },
});

export async function handleForumMake(i: ChannelSelectMenuInteraction | ModalSubmitInteraction) {
  if (!i.inCachedGuild()) return;
  if (!i.memberPermissions.has(F.ManageMessages)) {
    await i.reply({ content: "You need Manage Messages for this.", ephemeral: true });
    return;
  }
  const [, channelId, messageId, forumIdFromModal] = i.customId.split(":");
  const src = i.guild.channels.cache.get(channelId);
  const message = src && "messages" in src ? await src.messages.fetch(messageId).catch(() => null) : null;
  if (!message) {
    await i.reply({ content: "That message is gone.", ephemeral: true });
    return;
  }
  if (i.isChannelSelectMenu()) {
    const forumId = i.values[0];
    await i.showModal(
      new ModalBuilder()
        .setCustomId(`fmake:${channelId}:${messageId}:${forumId}`)
        .setTitle("New forum post")
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder().setCustomId("title").setLabel("Post title").setStyle(TextInputStyle.Short).setMaxLength(100).setRequired(true).setValue(threadNameFrom(message.content, `Post from ${message.member?.displayName ?? message.author.username}`).slice(0, 100)),
          ),
        ),
    );
    return;
  }
  const forum = i.guild.channels.cache.get(forumIdFromModal);
  if (!isForum(forum)) {
    await i.reply({ content: "That forum is gone.", ephemeral: true });
    return;
  }
  await i.deferReply({ ephemeral: true });
  const title = i.fields.getTextInputValue("title");
  // Replies to it in the last 100 messages come along too.
  const recent = await message.channel.messages.fetch({ after: message.id, limit: 100 }).catch(() => null);
  const replies = [...(recent?.values() ?? [])].filter((m) => m.reference?.messageId === message.id && !m.system).sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const as = (m: typeof message) => ({ username: (m.member?.displayName ?? m.author.username).slice(0, 80), avatarURL: m.member?.displayAvatarURL() ?? m.author.displayAvatarURL() });
  const files = (m: typeof message) => [...m.attachments.values()].map((a) => ({ attachment: a.url, name: a.name }));
  // The post is made by Spartacus and names who wrote each message.
  const thread = await forum.threads
    .create({
      name: title,
      message: { content: `**${as(message).username}** wrote:\n${message.content}`.slice(0, 2000), files: files(message), embeds: message.embeds.filter((e) => e.data.type === "rich").slice(0, 10), allowedMentions: { parse: [] } },
      reason: `Made from a message by ${i.user.tag}`,
    })
    .catch(() => null);
  if (!thread) {
    await i.editReply("Couldn't make the post. Spartacus needs Send Messages and Create Posts in that forum.");
    return;
  }
  for (const r of replies.slice(0, 20)) {
    await thread.send({ content: `**${as(r).username}**: ${r.content}`.slice(0, 2000), files: files(r), allowedMentions: { parse: [] } }).catch(() => null);
  }
  await message.reply({ content: `🗂️ Continued as a forum post: ${thread}`, allowedMentions: { parse: [] } }).catch(() => null);
  await i.editReply(`Made ${thread} in ${forum}${replies.length ? ` with ${Math.min(20, replies.length)} replies` : ""}.`);
}

// ---- Tag manager (dashboard) ----

export function forumList(client: Client, guildId: string) {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return null;
  return [...guild.channels.cache.values()].filter(isForum).map((f) => ({
    id: f.id,
    name: f.name,
    manageable: f.manageable,
    tags: f.availableTags.map((t) => ({ id: t.id, name: t.name, emoji: t.emoji?.name ?? null, moderated: t.moderated })),
    // Read-only posts: can Spartacus delete replies here, and the open posts to pick from.
    canDelete: !!guild.members.me && f.permissionsFor(guild.members.me).has([F.ViewChannel, F.ManageMessages, F.SendMessagesInThreads]),
    posts: [...f.threads.cache.values()]
      .filter((t) => !t.archived)
      .sort((a, b) => Number(b.flags.has(ChannelFlags.Pinned)) - Number(a.flags.has(ChannelFlags.Pinned)) || (b.createdTimestamp ?? 0) - (a.createdTimestamp ?? 0))
      .slice(0, 50)
      .map((t) => ({ id: t.id, name: t.name, pinned: t.flags.has(ChannelFlags.Pinned), byBot: t.ownerId === client.user?.id })),
  }));
}

export async function saveForumTags(client: Client, guildId: string, forumId: string, tags: { id?: string; name: string; emoji: string | null; moderated: boolean }[]) {
  const forum = client.guilds.cache.get(guildId)?.channels.cache.get(forumId);
  if (!isForum(forum)) return { ok: false, error: "That forum is gone." };
  const clean = tags
    .filter((t) => t.name.trim())
    .slice(0, 20)
    .map((t) => ({ ...(t.id && forum.availableTags.some((x) => x.id === t.id) ? { id: t.id } : {}), name: t.name.trim().slice(0, 20), moderated: !!t.moderated, emoji: t.emoji ? { id: null, name: t.emoji } : null }));
  const ok = await forum.setAvailableTags(clean, "Tag manager (dashboard)").then(() => true).catch((e: Error) => e.message);
  return ok === true ? { ok: true } : { ok: false, error: `Discord said no: ${ok}. Spartacus needs Manage Channels on that forum, and emoji must be normal emoji.` };
}

// ---- Jobs ----

let started = false;
export function startForumToolJobs(client: Client) {
  if (started) return;
  started = true;
  cron.schedule("* * * * *", () => {
    if (!isLeader()) return;
    void runForumDigest(client).catch((e) => logError("bot", e));
  });
  cron.schedule("41 * * * *", () => {
    if (!isLeader()) return;
    void runForumAutoClose(client).catch((e) => logError("bot", e));
  });
}

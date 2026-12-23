import cron from "node-cron";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelFlags,
  ChannelType,
  EmbedBuilder,
  MessageType,
  type Message,
  type MessageCreateOptions,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Client,
  type ModalSubmitInteraction,
} from "discord.js";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { isLeader } from "../../lib/leader";

// ROB RUN Tool update posts. When a new version is uploaded to the GitHub
// release, Spartacus posts it in the channel picked in the control hub, with a
// Download button and a "Suggest an idea" button that opens a form. Ideas go
// to the suggestions channel with 👍/👎 votes.
// Buttons: rrt:sug  ·  form: rrt:sugm

const RELEASE = "https://github.com/Deputy-Spartan/Spartacus/releases/download/collection-check/latest.yml";
const RELEASE_API = "https://api.github.com/repos/Deputy-Spartan/Spartacus/releases/tags/collection-check";
const PAGE = "https://spartc.us/rob-run-tool";
const LOGO = "https://spartc.us/rob-run-tool.png";
const GOLD = 0xf2b33d;

export function cmpVersion(a: string, b: string) {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

let versionCache: { at: number; v: string | null } | null = null;
async function latestVersion(fresh: boolean) {
  if (!fresh && versionCache && Date.now() - versionCache.at < 4 * 60e3) return versionCache.v;
  const t = await fetch(RELEASE, { headers: { "User-Agent": "Spartacus" }, signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.text() : "")).catch(() => "");
  const v = /^version:\s*['"]?(\d+\.\d+\.\d+)/m.exec(t)?.[1] ?? null;
  versionCache = { at: Date.now(), v: v ?? versionCache?.v ?? null };
  return versionCache.v;
}

// Notes written on the GitHub release itself (used when the control hub box is empty).
async function releaseNotes() {
  const j = (await fetch(RELEASE_API, { headers: { "User-Agent": "Spartacus", Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as { body?: string | null } | null;
  return j?.body?.trim() || null;
}

export function updatePost(version: string, notes: string | null, pingRoleId: string | null, suggestChannelId: string | null = null) {
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setTitle(`🚀 ROB RUN Tool v${version} is out`)
    .setThumbnail(LOGO)
    .setDescription(
      [
        "**What's new**",
        (notes || "Fixes and improvements.").slice(0, 3000),
        "",
        "**Already have it?** It updates by itself. Open the app and restart it when it asks.",
        "**New here?** Press **Download** below. It's free while it's in testing.",
        "",
        "**💡 Got an idea or found a problem?**",
        `Press **Suggest an idea** below, fill in the short form and send it. Your idea is posted${suggestChannelId ? ` in <#${suggestChannelId}>` : ""} where everyone can vote 👍 or 👎. The most-wanted ideas get built first.`,
      ].join("\n"),
    )
    .setFooter({ text: "ROB RUN Tool · fan-made helper for ROB RUN" })
    .setTimestamp(new Date());
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Download").setEmoji("⬇️").setURL(PAGE),
    new ButtonBuilder().setStyle(ButtonStyle.Primary).setLabel("Suggest an idea").setEmoji("💡").setCustomId("rrt:sug"),
  );
  return {
    content: pingRoleId ? `<@&${pingRoleId}>` : undefined,
    embeds: [embed],
    components: [row],
    allowedMentions: { roles: pingRoleId ? [pingRoleId] : [] },
  };
}

// Posts in a text/announcement channel, or as a new post in a forum channel.
export async function postIn(client: Client, channelId: string, payload: MessageCreateOptions, title: string): Promise<{ message: Message | null; where: string; error?: string }> {
  let fetchErr = "";
  const ch = await client.channels.fetch(channelId).catch((e: unknown) => {
    fetchErr = e instanceof Error ? e.message : String(e);
    return null;
  });
  if (!ch) return { message: null, where: channelId, error: `Spartacus can't open that channel (${fetchErr || "not found"}). Check Spartacus is in that server and has View Channel there.` };
  const msgErr = (e: unknown) => (e instanceof Error ? e.message : String(e));
  if (ch.type === ChannelType.GuildForum || ch.type === ChannelType.GuildMedia) {
    let err = "";
    const t = await ch.threads.create({ name: title.slice(0, 100), message: payload as never }).catch((e) => ((err = msgErr(e)), null));
    if (!t) return { message: null, where: channelId, error: `Discord refused the forum post: ${err}` };
    return { message: await t.fetchStarterMessage().catch(() => null), where: t.id };
  }
  if (!isSendableChannel(ch)) return { message: null, where: channelId, error: "That kind of channel can't take posts. Pick a text, announcement or forum channel." };
  // Inside an existing forum post: reopen it if Discord archived it for being quiet.
  if (ch.isThread() && ch.archived) {
    let aerr = "";
    await ch.setArchived(false, "ROB RUN Tool update post").catch((e) => (aerr = msgErr(e)));
    if (aerr) return { message: null, where: channelId, error: `That forum post is archived and Spartacus couldn't reopen it (give it Manage Threads): ${aerr}` };
  }
  let err = "";
  const m = await ch.send(payload).catch((e) => ((err = msgErr(e)), null));
  return m ? { message: m, where: ch.id } : { message: null, where: channelId, error: `Discord refused the post: ${err}` };
}

// After an update post: forum posts are locked (only staff reply, buttons still
// work). With "pin" on, the newest update is pinned and the last one unpinned.
// A forum holds one pinned post, so another pinned post (like a how-to) is left
// alone and the update isn't pinned. Returns a note for the hub, or null.
async function afterPost(client: Client, forumPost: boolean, id: string, message: Message | null, pin: boolean, lastPostId: string | null) {
  const msgErr = (e: unknown) => (e instanceof Error ? e.message : String(e));
  if (forumPost) {
    const thread = await client.channels.fetch(id).catch(() => null);
    if (!thread?.isThread()) return null;
    let note: string | null = null;
    // Never lock: Discord switches off buttons in a locked post for everyone but moderators.
    if (thread.locked) await thread.setLocked(false, "ROB RUN Tool update post: buttons must work").catch((e) => (note = `Posted, but couldn't unlock it, so members can't press the buttons (give Spartacus Manage Threads): ${msgErr(e)}`));
    if (!pin || !thread.parent) return note;
    const active = await thread.parent.threads.fetchActive().catch(() => null);
    const pinned = active?.threads.find((t) => t.id !== thread.id && t.flags.has(ChannelFlags.Pinned));
    if (pinned && pinned.id !== lastPostId) return `Posted, but not pinned: "${pinned.name}" is already pinned in that forum and Discord allows only one.`;
    if (pinned) await pinned.unpin("Newer ROB RUN Tool update").catch(() => null);
    await thread.pin("Newest ROB RUN Tool update").catch((e) => (note = `Posted, but couldn't pin it (give Spartacus Manage Threads): ${msgErr(e)}`));
    return note;
  }
  if (!pin || !message) return null;
  let note: string | null = null;
  await message.pin("Newest ROB RUN Tool update").catch((e) => (note = `Posted, but couldn't pin it (give Spartacus Manage Messages / Pin Messages): ${msgErr(e)}`));
  if (lastPostId && lastPostId !== message.id) {
    const old = await message.channel.messages.fetch(lastPostId).catch(() => null);
    await old?.unpin("Newer ROB RUN Tool update").catch(() => null);
  }
  return note;
}

// In a forum, keep ONE ROB RUN Tool post: edit it to the new version and rename it.
// No reply is sent, and our own clutter in it (the "changed the post title" lines
// and the old "vX is out" replies) is deleted, so the post is just the post.
// Returns null when there's no earlier post of ours to reuse.
async function reuseForumPost(client: Client, threadId: string, forumId: string, version: string, payload: ReturnType<typeof updatePost>) {
  const thread = await client.channels.fetch(threadId).catch(() => null);
  if (!thread?.isThread() || thread.parentId !== forumId) return null;
  if (thread.archived) await thread.setArchived(false, "ROB RUN Tool update").catch(() => null);
  const starter = await thread.fetchStarterMessage().catch(() => null);
  if (!starter || starter.author.id !== client.user?.id) return null;
  const edited = await starter.edit({ content: null, embeds: payload.embeds, components: payload.components }).catch(() => null);
  if (!edited) return null;
  const name = `ROB RUN Tool v${version} is out`.slice(0, 100);
  if (thread.name !== name) await thread.setName(name, "ROB RUN Tool update").catch(() => null);
  await new Promise((r) => setTimeout(r, 1500)); // (the rename line shows up a moment later)
  const recent = await thread.messages.fetch({ limit: 100 }).catch(() => null);
  for (const m of recent?.values() ?? [])
    if (m.id !== starter.id && m.author.id === client.user?.id && (m.type === MessageType.ChannelNameChange || /^🚀 \*\*v[\d.]+ is out\.\*\*/.test(m.content)))
      await m.delete().catch(() => null);
  return { message: edited, where: thread.id } as { message: Message | null; where: string; error?: string };
}

// Our own ROB RUN Tool post in a forum (for posts made before we remembered the id).
async function findOurForumPost(client: Client, forumId: string) {
  const forum = await client.channels.fetch(forumId).catch(() => null);
  if (!forum || (forum.type !== ChannelType.GuildForum && forum.type !== ChannelType.GuildMedia)) return null;
  const ours = (t: { ownerId: string | null; name: string }) => t.ownerId === client.user?.id && t.name.startsWith("ROB RUN Tool");
  const active = await forum.threads.fetchActive().catch(() => null);
  const hit = active?.threads.find(ours);
  if (hit) return hit.id;
  const archived = await forum.threads.fetchArchived({ limit: 50 }).catch(() => null);
  return archived?.threads.find(ours)?.id ?? null;
}

let running = false;
export async function checkForUpdatePost(client: Client) {
  if (running || !isLeader()) return;
  running = true;
  try {
    const s = await prisma.ccSetting.findUnique({ where: { id: "main" } });
    if (!s || !s.announceChannelId || (!s.announceOn && !s.announceNow)) return;
    const fail = (why: string) => prisma.ccSetting.update({ where: { id: "main" }, data: { announceNow: false, announceError: why } });
    const version = await latestVersion(s.announceNow);
    if (!version) {
      if (s.announceNow) await fail("Couldn't read the newest version from GitHub. Try again in a minute.");
      return;
    }
    const isNew = s.announceOn && (!s.lastAnnounced || cmpVersion(version, s.lastAnnounced) > 0);
    if (!isNew && !s.announceNow) return;

    // A new version uses the hub's notes, else the GitHub release notes; a repost reuses the last notes.
    const notes = isNew ? s.whatsNew || (await releaseNotes()) : s.whatsNew || s.lastNotes;
    const payload = updatePost(version, notes, s.announcePingRoleId, s.suggestChannelId);
    const lastId = s.announcePostLink ? null : s.lastPostId || (await findOurForumPost(client, s.announceChannelId));
    const reused = lastId ? await reuseForumPost(client, lastId, s.announceChannelId, version, payload) : null;
    const r = reused ?? (await postIn(client, s.announceChannelId, payload, `ROB RUN Tool v${version} is out`));
    if (r.error) logError("bot", new Error(`ROB RUN Tool update post: ${r.error}`), s.announceGuildId ?? undefined);
    const forumPost = r.where !== s.announceChannelId;
    const note = r.error ? null : await afterPost(client, forumPost, r.where, r.message, s.announcePin, s.lastPostId).catch(() => null);
    await prisma.ccSetting.update({
      where: { id: "main" },
      data: r.error
        ? { announceNow: false, announceError: r.error.slice(0, 300) }
        : { announceNow: false, announceError: note?.slice(0, 300) ?? null, lastPostId: forumPost ? r.where : (r.message?.id ?? null), lastAnnounced: version, lastAnnouncedAt: new Date(), lastNotes: notes, ...(isNew ? { whatsNew: null } : {}) },
    });
  } catch (err) {
    logError("bot", err);
  } finally {
    running = false;
  }
}

export function startRobRunToolPostJob(client: Client) {
  cron.schedule("*/2 * * * *", () => void checkForUpdatePost(client));
}

// ---- No replies in the update post ----
// The post stays unlocked (locked posts switch off the buttons for members),
// so when the switch is on, members' replies are deleted. Staff (Manage
// Messages) and bots stay. Settings are cached so normal chat costs nothing.

let guardCache: { at: number; ids: Set<string>; dm: boolean; suggest: string | null } | null = null;
const lastReplyDm = new Map<string, number>();
let lastDeleteWarn = 0;

async function guardSettings() {
  if (guardCache && Date.now() - guardCache.at < 60e3) return guardCache;
  const s = await prisma.ccSetting.findUnique({ where: { id: "main" } }).catch(() => null);
  const ids = new Set<string>();
  if (s?.announceNoReplies) {
    if (s.lastPostId) ids.add(s.lastPostId);
    if (s.announcePostLink && s.announceChannelId) ids.add(s.announceChannelId);
  }
  guardCache = { at: Date.now(), ids, dm: s?.announceReplyDm ?? true, suggest: s?.suggestChannelId ?? null };
  return guardCache;
}

/** True when the message was a member's reply in the update post and got deleted. */
export async function guardUpdatePostReply(message: Message) {
  if (message.author.bot || !message.inGuild() || !message.channel.isThread()) return false;
  const g = await guardSettings();
  if (!g.ids.has(message.channelId)) return false;
  if (!isLeader()) return true; // the active copy deletes it
  const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
  if (member?.permissionsIn(message.channel).has(PermissionFlagsBits.ManageMessages)) return false;
  const gone = await message.delete().then(() => true).catch(() => false);
  if (!gone) {
    if (Date.now() - lastDeleteWarn > 3600e3) {
      lastDeleteWarn = Date.now();
      await prisma.ccSetting.update({ where: { id: "main" }, data: { announceError: "Couldn't delete a member's reply in the update post. Give Spartacus Manage Messages in that forum." } }).catch(() => null);
    }
    return false;
  }
  if (g.dm && Date.now() - (lastReplyDm.get(message.author.id) ?? 0) > 24 * 3600e3) {
    lastReplyDm.set(message.author.id, Date.now());
    await message.author
      .send(`Replies are turned off in the **ROB RUN Tool** update post. Press **💡 Suggest an idea** on that post to send an idea${g.suggest ? `, or post it in <#${g.suggest}>` : ""}. Thanks!`)
      .catch(() => null);
  }
  return true;
}

// ---- Suggest an idea ----

const lastIdea = new Map<string, number>();

export async function handleRobRunToolButton(i: ButtonInteraction) {
  const modal = new ModalBuilder()
    .setCustomId("rrt:sugm")
    .setTitle("Suggest an idea for ROB RUN Tool")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("idea").setLabel("Your idea or problem").setStyle(TextInputStyle.Paragraph).setMinLength(5).setMaxLength(1000).setRequired(true).setPlaceholder("What should it do, or what went wrong?"),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("part").setLabel("Which part? (optional)").setStyle(TextInputStyle.Short).setMaxLength(60).setRequired(false).setPlaceholder("Collection Check, Prison Years, Unlocks…"),
      ),
    );
  await i.showModal(modal).catch(() => null);
}

export async function handleRobRunToolModal(i: ModalSubmitInteraction) {
  if (!i.inCachedGuild()) return;
  const wait = (lastIdea.get(i.user.id) ?? 0) + 60e3 - Date.now();
  if (wait > 0) {
    await i.reply({ content: `Give it ${Math.ceil(wait / 1000)} seconds before sending another idea.`, ephemeral: true });
    return;
  }
  const idea = i.fields.getTextInputValue("idea").trim();
  const part = i.fields.getTextInputValue("part").trim();
  const s = await prisma.ccSetting.findUnique({ where: { id: "main" } });
  const channelId = s?.suggestChannelId || s?.announceChannelId || i.channelId;
  const channel = channelId ? await i.client.channels.fetch(channelId).catch(() => null) : null;
  if (!channel || !("guildId" in channel) || channel.guildId !== i.guildId) {
    await i.reply({ content: "Suggestions aren't set up here yet. Let the staff know.", ephemeral: true });
    return;
  }
  lastIdea.set(i.user.id, Date.now());
  if (lastIdea.size > 2000) lastIdea.clear();

  const suggestion = await prisma.suggestion.create({
    data: { guildId: i.guildId, channelId: channel.id, userId: i.user.id, content: part ? `[ROB RUN Tool · ${part}] ${idea}` : `[ROB RUN Tool] ${idea}` },
  });
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setAuthor({ name: i.user.username, iconURL: i.user.displayAvatarURL() })
    .setTitle("💡 ROB RUN Tool idea")
    .setDescription(idea)
    .setFooter({ text: `Suggestion #${suggestion.id.slice(0, 8)} · Pending` });
  if (part) embed.addFields({ name: "Part of the tool", value: part });
  const r = await postIn(i.client, channel.id, { embeds: [embed], allowedMentions: { parse: [] } }, `💡 ${idea}`);
  const msg = r.message;
  if (!msg) {
    if (r.error) logError("bot", new Error(`ROB RUN Tool idea: ${r.error}`), i.guildId);
    await prisma.suggestion.delete({ where: { id: suggestion.id } }).catch(() => null);
    await i.reply({ content: "Spartacus couldn't post your idea. Let the staff know.", ephemeral: true });
    return;
  }
  await msg.react("👍").catch(() => null);
  await msg.react("👎").catch(() => null);
  await prisma.suggestion.update({ where: { id: suggestion.id }, data: { messageId: msg.id } }).catch(() => null);
  await i.reply({ content: `✅ Thanks! Your idea is posted in <#${channel.id}> for people to vote on.`, ephemeral: true });
}

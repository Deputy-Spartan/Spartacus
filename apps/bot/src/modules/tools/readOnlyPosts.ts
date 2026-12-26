import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelFlags,
  ChannelType,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits as F,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Message,
  type ModalSubmitInteraction,
} from "discord.js";
import { tool } from "../../lib/toolSettings";
import { isLeader } from "../../lib/leader";

// Read-only forum posts. A post stays unlocked (Discord switches off a locked
// post's buttons for everyone but moderators), so instead Spartacus deletes
// anything typed in it, tells the person why, and offers a button that makes
// a new post in the same forum.
// Buttons: rop:new:<forumId>  ·  form: rop:m:<forumId>

const noticeAt = new Map<string, number>(); // user:thread → last in-post notice
const dmAt = new Map<string, number>(); // user → last DM
const ideaAt = new Map<string, number>(); // user → last post made with the form

const trim = (m: Map<string, number>) => {
  if (m.size > 3000) m.clear();
};

function newPostRow(forumId: string, label: string) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`rop:new:${forumId}`).setStyle(ButtonStyle.Primary).setEmoji("💡").setLabel(label.slice(0, 80)),
  );
}

// Who made a post. Posts made through our form belong to Spartacus, so the
// first line of their starter message names the member.
async function postMaker(message: Message<true>): Promise<string | null> {
  const thread = message.channel;
  if (!thread.isThread()) return null;
  if (thread.ownerId !== message.client.user.id) return thread.ownerId;
  const starter = await thread.fetchStarterMessage().catch(() => null);
  return /^\*\*From <@(\d+)>\*\*/.exec(starter?.content ?? "")?.[1] ?? null;
}

/** True when the message was typed in a read-only post and has been dealt with. */
export async function guardReadOnlyPost(message: Message) {
  if (message.author.bot || message.system || !message.inGuild()) return false;
  const thread = message.channel;
  if (!thread.isThread() || !thread.parentId) return false;
  if (message.id === thread.id) return false; // a brand-new post: always allowed
  const parent = thread.parent;
  if (!parent || (parent.type !== ChannelType.GuildForum && parent.type !== ChannelType.GuildMedia)) return false;

  const s = await tool(message.guildId, "readOnlyPosts");
  if (!s.enabled) return false;
  const rule = s.forums.find((f) => f.channelId === thread.parentId && f.on);
  if (!rule) return false;
  const locked =
    rule.mode === "all" ? true : rule.mode === "pinned" ? thread.flags.has(ChannelFlags.Pinned) : rule.postIds.includes(thread.id);
  if (!locked) return false;
  if (!isLeader()) return true; // the active copy deals with it

  const member = message.member ?? (await message.guild.members.fetch(message.author.id).catch(() => null));
  if (s.allowMods && member?.permissionsIn(thread).has(F.ManageMessages)) return false;
  if (s.roleIds.length && member?.roles.cache.hasAny(...s.roleIds)) return false;
  if (s.allowOwner && (await postMaker(message)) === message.author.id) return false;

  const text = message.content;
  const files = [...message.attachments.values()].map((a) => a.url);
  const gone = await message.delete().then(() => true).catch(() => false);
  if (!gone) return false; // no Manage Messages here: leave it (the setup-problem log says why)

  const uid = message.author.id;
  const row = newPostRow(parent.id, s.buttonText);

  // In the post, then it deletes itself. Once per person per post every 15 seconds.
  if (s.where !== "dm") {
    const k = `${uid}:${thread.id}`;
    if (Date.now() - (noticeAt.get(k) ?? 0) > 15e3) {
      noticeAt.set(k, Date.now());
      trim(noticeAt);
      const note = await thread.send({ content: `<@${uid}> ${s.notice}`.slice(0, 2000), components: [row], allowedMentions: { users: [uid] } }).catch(() => null);
      if (note) setTimeout(() => void note.delete().catch(() => null), s.seconds * 1000);
    }
  }

  // DM: the notice (when picked) and/or a copy of what they wrote.
  const wantDm = s.where !== "post" || (s.sendCopy && !!(text || files.length));
  if (wantDm && Date.now() - (dmAt.get(uid) ?? 0) > 20e3) {
    dmAt.set(uid, Date.now());
    trim(dmAt);
    const lines = [`Your message in **${thread.name}** (${message.guild.name}) was removed.`];
    if (s.where !== "post") lines.push(s.notice);
    if (s.sendCopy && text) lines.push("", "Here's what you wrote, so you can use it in a new post:", `>>> ${text.slice(0, 1500)}`);
    if (s.sendCopy && files.length) lines.push("", ...files.slice(0, 5));
    await message.author.send({ content: lines.join("\n").slice(0, 2000), components: [row] }).catch(() => null);
  }

  if (s.logChannelId) {
    const log = await message.client.channels.fetch(s.logChannelId).catch(() => null);
    if (log?.isSendable()) {
      const embed = new EmbedBuilder()
        .setColor(0xed4245)
        .setAuthor({ name: message.author.username, iconURL: message.author.displayAvatarURL() })
        .setTitle("🔒 Removed from a read-only post")
        .setDescription(`<@${uid}> in ${thread}\n\n${text ? text.slice(0, 1800) : "(no text)"}`)
        .setTimestamp(new Date());
      if (files.length) embed.addFields({ name: "Files", value: files.slice(0, 5).join("\n").slice(0, 1000) });
      await log.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => null);
    }
  }
  return true;
}

// ---- "Make a suggestion post" button and form ----

export async function handleReadOnlyButton(i: ButtonInteraction) {
  const forumId = i.customId.split(":")[2];
  const modal = new ModalBuilder()
    .setCustomId(`rop:m:${forumId}`)
    .setTitle("Make a new post")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("title").setLabel("Title").setStyle(TextInputStyle.Short).setMinLength(3).setMaxLength(90).setRequired(true).setPlaceholder("A short name for your idea or problem"),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("body").setLabel("Tell us about it").setStyle(TextInputStyle.Paragraph).setMinLength(5).setMaxLength(1800).setRequired(true),
      ),
    );
  await i.showModal(modal).catch(() => null);
}

export async function handleReadOnlyModal(i: ModalSubmitInteraction) {
  const forumId = i.customId.split(":")[2];
  const wait = (ideaAt.get(i.user.id) ?? 0) + 60e3 - Date.now();
  if (wait > 0) {
    await i.reply({ content: `Give it ${Math.ceil(wait / 1000)} seconds before making another post.`, ephemeral: true });
    return;
  }
  const forum = await i.client.channels.fetch(forumId).catch(() => null);
  if (!forum || (forum.type !== ChannelType.GuildForum && forum.type !== ChannelType.GuildMedia)) {
    await i.reply({ content: "That forum is gone. Let the staff know.", ephemeral: true });
    return;
  }
  // From a DM the button still works, but only for members of that server.
  const member = await forum.guild.members.fetch(i.user.id).catch(() => null);
  if (!member || !member.permissionsIn(forum).has(F.ViewChannel)) {
    await i.reply({ content: "You can't see that forum.", ephemeral: true });
    return;
  }
  const title = i.fields.getTextInputValue("title").trim();
  const body = i.fields.getTextInputValue("body").trim();
  await i.deferReply({ ephemeral: true });
  let err = "";
  const post = await forum.threads
    .create({ name: title.slice(0, 100), message: { content: `**From <@${i.user.id}>**\n${body}`.slice(0, 2000), allowedMentions: { parse: [] } } })
    .catch((e: Error) => ((err = e.message), null));
  if (!post) {
    await i.editReply(`Spartacus couldn't make the post (${err || "Discord said no"}). You can press **New Post** in <#${forum.id}> yourself.`);
    return;
  }
  ideaAt.set(i.user.id, Date.now());
  trim(ideaAt);
  await i.editReply(`✅ Your post is up: ${post}`);
}

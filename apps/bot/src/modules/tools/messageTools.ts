import {
  ActionRowBuilder,
  ApplicationCommandType,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  ContextMenuCommandBuilder,
  PermissionFlagsBits as F,
  StringSelectMenuBuilder,
  type ButtonInteraction,
  type ChannelSelectMenuInteraction,
  type GuildBasedChannel,
  type Message,
  type MessageActionRowComponentBuilder,
  type MessageContextMenuCommandInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import { moverHook } from "../../lib/webhooks";

// "Message tools": long-press / right-click a message → Apps → Message tools.
// One menu for all the per-message tools, because Discord only allows a few
// right-click commands per bot.

export const MESSAGE_TOOLS = "Message tools";

export const messageToolsCommand = new ContextMenuCommandBuilder()
  .setName(MESSAGE_TOOLS)
  .setType(ApplicationCommandType.Message)
  .setDefaultMemberPermissions(F.ManageMessages)
  .setDMPermission(false);

interface MessageAction {
  id: string;
  label: string;
  description: string;
  emoji: string;
  needs: bigint; // what the person using it needs
  // Runs straight away (no channel to pick).
  run?: (i: StringSelectMenuInteraction<"cached">, message: Message<true>) => Promise<void>;
}

// Other tools add their own actions here (forum post, quick poll…).
export const MESSAGE_ACTIONS: MessageAction[] = [
  { id: "move", label: "Move to another channel", description: "Reposts it there with the same name and picture, then deletes it here", emoji: "📦", needs: F.ManageMessages },
  { id: "copy", label: "Copy to another channel", description: "Posts a copy there and leaves this one alone", emoji: "📄", needs: F.ManageMessages },
];

export function addMessageAction(a: MessageAction) {
  if (!MESSAGE_ACTIONS.some((x) => x.id === a.id)) MESSAGE_ACTIONS.push(a);
}

export async function handleMessageTools(i: MessageContextMenuCommandInteraction) {
  if (!i.inCachedGuild()) return;
  const allowed = MESSAGE_ACTIONS.filter((a) => i.memberPermissions.has(a.needs));
  if (!allowed.length) {
    await i.reply({ content: "You don't have permission for any message tools here.", ephemeral: true });
    return;
  }
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`mtx:pick:${i.targetMessage.channelId}:${i.targetId}`)
    .setPlaceholder("What do you want to do with this message?")
    .addOptions(allowed.slice(0, 25).map((a) => ({ label: a.label, description: a.description.slice(0, 100), value: a.id, emoji: a.emoji })));
  await i.reply({ content: `Message from **${i.targetMessage.member?.displayName ?? i.targetMessage.author.username}**`, components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)], ephemeral: true, allowedMentions: { parse: [] } });
}

const COUNTS = [1, 5, 10, 25];

function targetPicker(action: "move" | "copy", count: number, channelId: string, messageId: string) {
  const rows: ActionRowBuilder<MessageActionRowComponentBuilder>[] = [];
  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      COUNTS.map((n) =>
        new ButtonBuilder()
          .setCustomId(`mtx:n:${action}:${n}:${channelId}:${messageId}`)
          .setLabel(n === 1 ? "Just this one" : `This + next ${n - 1}`)
          .setStyle(n === count ? ButtonStyle.Primary : ButtonStyle.Secondary),
      ),
    ),
  );
  rows.push(
    new ActionRowBuilder<ChannelSelectMenuBuilder>().addComponents(
      new ChannelSelectMenuBuilder()
        .setCustomId(`mtx:to:${action}:${count}:${channelId}:${messageId}`)
        .setPlaceholder(`${action === "move" ? "Move" : "Copy"} to which channel?`)
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread, ChannelType.PrivateThread, ChannelType.GuildVoice),
    ),
  );
  return { content: `${action === "move" ? "📦 Move" : "📄 Copy"} ${count === 1 ? "this message" : `this message and the ${count - 1} after it`}. Pick a channel:`, components: rows };
}

async function relay(messages: Message[], target: GuildBasedChannel) {
  const h = await moverHook(target);
  if (!h) return { sent: 0, sentIds: [] as string[], error: "Spartacus needs Manage Webhooks in that channel." };
  let sent = 0;
  const sentIds: string[] = [];
  for (const m of messages) {
    const sticker = m.stickers.size ? `\n*[sticker: ${m.stickers.first()!.name}]*` : "";
    const content = (m.content + sticker).slice(0, 2000);
    const files = [...m.attachments.values()].map((a) => ({ attachment: a.url, name: a.name }));
    const embeds = m.embeds.filter((e) => e.data.type === "rich").slice(0, 10);
    if (!content && !files.length && !embeds.length) continue;
    const ok = await h.hook
      .send({
        content: content || undefined,
        files,
        embeds,
        username: (m.member?.displayName ?? m.author.username).slice(0, 80),
        avatarURL: m.member?.displayAvatarURL() ?? m.author.displayAvatarURL(),
        threadId: h.threadId,
        allowedMentions: { parse: [] },
      })
      .then(() => true)
      .catch(() => false);
    if (ok) {
      sent++;
      sentIds.push(m.id);
    }
  }
  return { sent, sentIds, error: null };
}

async function gather(source: Message<true>, count: number) {
  const list = [source];
  if (count > 1) {
    const after = await source.channel.messages.fetch({ after: source.id, limit: count - 1 }).catch(() => null);
    if (after) list.push(...[...after.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp));
  }
  return list.filter((m) => !m.system);
}

export async function handleMessageToolComponent(i: StringSelectMenuInteraction | ButtonInteraction | ChannelSelectMenuInteraction) {
  if (!i.inCachedGuild()) return;
  const parts = i.customId.split(":");
  const kind = parts[1];

  if (kind === "pick" && i.isStringSelectMenu()) {
    const [, , channelId, messageId] = parts;
    const action = MESSAGE_ACTIONS.find((a) => a.id === i.values[0]);
    if (!action || !i.memberPermissions.has(action.needs)) {
      await i.update({ content: "You can't do that.", components: [] });
      return;
    }
    if (action.id === "move" || action.id === "copy") {
      await i.update(targetPicker(action.id, 1, channelId, messageId));
      return;
    }
    const ch = i.guild.channels.cache.get(channelId) ?? (i.channel?.id === channelId ? i.channel : null);
    const message = ch && "messages" in ch ? await ch.messages.fetch(messageId).catch(() => null) : null;
    if (!message) {
      await i.update({ content: "That message is gone.", components: [] });
      return;
    }
    await action.run?.(i, message as Message<true>);
    return;
  }

  const [, , action, countText, channelId, messageId] = parts;
  if (action !== "move" && action !== "copy") return;
  if (!i.memberPermissions.has(F.ManageMessages)) {
    await i.reply({ content: "You need Manage Messages to do that.", ephemeral: true });
    return;
  }
  const count = COUNTS.includes(Number(countText)) ? Number(countText) : 1;
  if (kind === "n") {
    await i.update(targetPicker(action, count, channelId, messageId));
    return;
  }
  if (kind !== "to" || !i.isChannelSelectMenu()) return;
  const target = i.guild.channels.cache.get(i.values[0]) ?? (await i.guild.channels.fetch(i.values[0]).catch(() => null));
  const src = i.guild.channels.cache.get(channelId) ?? (await i.guild.channels.fetch(channelId).catch(() => null));
  if (!target || !src || !("messages" in src)) {
    await i.update({ content: "Couldn't find that channel.", components: [] });
    return;
  }
  if (target.id === src.id) {
    await i.update({ ...targetPicker(action, count, channelId, messageId), content: "That's the same channel. Pick a different one:" });
    return;
  }
  if (!target.permissionsFor(i.member).has(F.SendMessages)) {
    await i.update({ content: `You can't post in ${target}.`, components: [] });
    return;
  }
  const first = await src.messages.fetch(messageId).catch(() => null);
  if (!first) {
    await i.update({ content: "That message is gone.", components: [] });
    return;
  }
  await i.update({ content: `${action === "move" ? "Moving" : "Copying"}…`, components: [] });
  const messages = await gather(first as Message<true>, count);
  const r = await relay(messages, target);
  if (r.error) {
    await i.editReply(r.error);
    return;
  }
  if (action === "copy") {
    await i.editReply(`📄 Copied ${r.sent} message(s) to ${target}.`);
    return;
  }
  // Only the ones that made it are removed here.
  const gone = messages.filter((m) => r.sentIds.includes(m.id));
  const recent = gone.filter((m) => Date.now() - m.createdTimestamp < 13 * 86_400_000);
  if (recent.length > 1 && "bulkDelete" in src) await src.bulkDelete(recent.map((m) => m.id)).catch(() => null);
  else for (const m of recent) await m.delete().catch(() => null);
  for (const m of gone.filter((x) => !recent.includes(x))) await m.delete().catch(() => null);
  if ("send" in src) await src.send({ content: `📦 Moved ${r.sent} message${r.sent === 1 ? "" : "s"} to ${target} by staff.`, allowedMentions: { parse: [] } }).catch(() => null);
  await i.editReply(`📦 Moved ${r.sent} message(s) to ${target}.`);
}

import {
  ApplicationCommandType,
  ComponentType,
  ContextMenuCommandBuilder,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type Message,
  type MessageContextMenuCommandInteraction,
} from "discord.js";
import { Prisma } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import type { SavedEmbedData } from "../../lib/savedEmbedRender";

// "Make Sticky": long-press / right-click any message → Apps → Make Sticky.
// The message becomes that channel's sticky (replacing any old one). It's
// stored as the sticky's own built embed, so the dashboard's Sticky Messages
// page can edit it like any other.
export const MAKE_STICKY = "Make Sticky";

export const makeStickyCommand = new ContextMenuCommandBuilder()
  .setName(MAKE_STICKY)
  .setType(ApplicationCommandType.Message)
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .setDMPermission(false);

const hex = (n: number | null | undefined) => (typeof n === "number" ? `#${n.toString(16).padStart(6, "0")}` : undefined);

// A message with its own working buttons or menus (a poll, an event, a
// ticket panel) can't be copied: the copy's buttons would do nothing. Those
// become a short "jump to it" sticky instead, and the original keeps working.
function parts(message: Message) {
  return message.components.flatMap((row) => ("components" in row ? (row.components as Array<{ type: ComponentType; url?: string | null; label?: string | null }>) : []));
}

function isLive(message: Message): boolean {
  if (message.poll) return true;
  return parts(message).some((c) => c.type !== ComponentType.Button || !c.url);
}

function headline(message: Message): string {
  const e = message.embeds[0];
  const text = e?.title || e?.description || message.content || message.poll?.question.text || "";
  const first = text.split("\n").find((l) => l.trim()) ?? "";
  return first.replace(/\*\*/g, "").trim().slice(0, 200) || "Pinned message";
}

export function linkPayload(message: Message): SavedEmbedData {
  return {
    content: "",
    embeds: [{ description: `📌 **${headline(message)}**\nTap below to jump to it.`, color: hex(message.embeds[0]?.color) ?? "#5865f2" }],
    components: [{ type: "buttons", items: [{ kind: "link", label: "Jump to it", url: message.url }] }],
  };
}

export function copyPayload(message: Message): SavedEmbedData {
  const links = parts(message)
    .filter((c) => c.type === ComponentType.Button && c.url)
    .slice(0, 5)
    .map((c) => ({ kind: "link" as const, label: c.label || "Link", url: c.url! }));
  return {
    content: message.content.slice(0, 2000),
    embeds: message.embeds.slice(0, 10).map((e) => ({
      authorName: e.author?.name,
      authorIconUrl: e.author?.iconURL,
      authorUrl: e.author?.url,
      title: e.title ?? undefined,
      titleUrl: e.url ?? undefined,
      description: e.description ?? undefined,
      color: hex(e.color),
      thumbnailUrl: e.thumbnail?.url,
      imageUrl: e.image?.url,
      fields: e.fields.map((f) => ({ name: f.name, value: f.value, inline: f.inline })),
      footerText: e.footer?.text,
      footerIconUrl: e.footer?.iconURL,
      timestamp: !!e.timestamp,
    })),
    components: links.length ? [{ type: "buttons", items: links }] : [],
  };
}

export async function handleMakeSticky(interaction: MessageContextMenuCommandInteraction) {
  await makeStickyFrom(interaction, interaction.targetMessage);
}

// Shared by the "Make Sticky" menu and `/sticky make`. Every reply is
// ephemeral, so only the person using it sees anything but the sticky itself.
export async function makeStickyFrom(
  interaction: MessageContextMenuCommandInteraction | ChatInputCommandInteraction,
  message: Message,
  // repostAfter: undefined keeps the channel's setting. stopAt: null = never.
  opts: { repostAfter?: number; stopAt?: Date | null } = {}
) {
  const guildId = interaction.guildId!;
  if (!(await isModuleEnabled(guildId, "STICKY_MESSAGES"))) {
    await interaction.reply({ content: "⚠️ Sticky Messages is turned off for this server. Turn it on in the dashboard first.", ephemeral: true });
    return;
  }
  const live = isLive(message);
  const data = live ? linkPayload(message) : copyPayload(message);
  if (!live && !data.content && !data.embeds?.length) {
    await interaction.reply({ content: "That message has no text or embed to copy (pictures and files can't be stickied).", ephemeral: true });
    return;
  }
  await interaction.deferReply({ ephemeral: true });

  const channelId = message.channelId;
  const existing = await prisma.stickyMessage.findUnique({ where: { channelId } });
  const sticky = existing
    ? existing
    : await prisma.stickyMessage.create({ data: { guildId, channelId, content: "" } });

  // The sticky's own built embed ("Build here" on the dashboard), so it can be edited there.
  const ownerKey = `sticky:${sticky.id}`;
  const own = await prisma.embedCreatorPreset.findUnique({ where: { guildId_ownerKey: { guildId, ownerKey } } });
  const json = data as unknown as Prisma.InputJsonValue;
  let presetId: string;
  if (own) {
    presetId = (await prisma.embedCreatorPreset.update({ where: { id: own.id }, data: { data: json } })).id;
  } else {
    const base = `Sticky message${"name" in message.channel && message.channel.name ? ` #${message.channel.name}` : ""}`.slice(0, 90);
    let name = base;
    for (let n = 2; await prisma.embedCreatorPreset.findUnique({ where: { guildId_name: { guildId, name } } }); n++) name = `${base} (${n})`;
    presetId = (await prisma.embedCreatorPreset.create({ data: { guildId, name, ownerKey, data: json } })).id;
  }

  await prisma.stickyMessage.update({
    where: { id: sticky.id },
    data: {
      label: sticky.label || headline(message).slice(0, 80),
      repostAfter: opts.repostAfter ?? undefined,
      stopAt: opts.stopAt ?? null, // a new sticky starts with no old stop time
      content: data.content ?? "",
      embedEnabled: false,
      embedTitle: null,
      embedDescription: null,
      embedColor: null,
      buttons: [],
      savedEmbedId: presetId,
    },
  });

  // Post it at the bottom right away (and remove the old sticky post).
  const { forceRepost } = await import("./stickyMessages");
  await forceRepost(interaction.client, sticky.id);

  await interaction.editReply(
    (live
      ? "📌 Done. That message has its own buttons, so the sticky is a short **Jump to it** link. The original keeps working."
      : "📌 Done. A copy of that message is now the sticky here and stays at the bottom.") +
      (existing ? " It replaced this channel's old sticky." : "") +
      (opts.stopAt ? `\n⏱️ It stops <t:${Math.floor(opts.stopAt.getTime() / 1000)}:R>.` : "") +
      "\nChange how often it reposts or when it stops in Dashboard → Sticky Messages."
  );
}

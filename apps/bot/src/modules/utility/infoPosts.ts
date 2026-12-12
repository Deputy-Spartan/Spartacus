import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Client,
  type ModalSubmitInteraction,
} from "discord.js";
import type { InfoPost } from "@prisma/client";
import { INFO_FIELDS_MAX, infoFieldInline, infoFieldValue, type InfoField } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { NOT_ALLOWED, mayUpdate } from "../../lib/canUpdate";

// Server info posts (Game Intel page): a big heading, then an embed of
// headings and the words under them, with an ✏️ Update button. The button
// opens a pop-up with one box per heading; only the words change.
// Button ids: ipost:edit:<id>  Pop-up: ipost:save:<id>

const fieldsOf = (p: InfoPost) => ((Array.isArray(p.fields) ? p.fields : []) as unknown as InfoField[]).slice(0, INFO_FIELDS_MAX);

export function infoPostBody(p: InfoPost) {
  const embed = new EmbedBuilder()
    .setColor(parseInt((p.color || "#5865f2").slice(1), 16))
    .addFields(fieldsOf(p).map((f) => ({ name: `__${f.name}__`.slice(0, 256), value: infoFieldValue(f.value), inline: infoFieldInline(f.value) })))
    .setFooter({ text: p.footer ? `${p.footer} · Updated` : "Updated" })
    .setTimestamp(p.updatedAt);
  if (p.logoUrl) embed.setThumbnail(p.logoUrl);
  if (p.bannerUrl) embed.setImage(p.bannerUrl);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`ipost:edit:${p.id}`).setLabel("Update").setEmoji("✏️").setStyle(ButtonStyle.Secondary));
  return { content: p.title ? `# ${p.title}` : "", embeds: [embed], components: [row], allowedMentions: { parse: [] as [] } };
}

/** Posts the info post, or edits the one already posted. Returns a problem, or null. */
export async function syncInfoPost(client: Client, id: string): Promise<string | null> {
  const p = await prisma.infoPost.findUnique({ where: { id } });
  if (!p) return "That post is gone.";
  const channel = await client.channels.fetch(p.channelId).catch(() => null);
  if (!isSendableChannel(channel)) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
  const body = infoPostBody(p);
  if (p.messageId) {
    const ok = await channel.messages.edit(p.messageId, body).then(() => true).catch(() => false);
    if (ok) return null;
  }
  const sent = await channel.send(body).catch((e: Error) => e);
  if (sent instanceof Error) return `Discord said no: ${sent.message}`;
  await prisma.infoPost.update({ where: { id }, data: { messageId: sent.id } });
  return null;
}

/** Takes the post down from Discord (the dashboard deletes the row). */
export async function removeInfoPost(client: Client, id: string): Promise<void> {
  const p = await prisma.infoPost.findUnique({ where: { id } });
  if (!p?.messageId) return;
  const channel = await client.channels.fetch(p.channelId).catch(() => null);
  if (isSendableChannel(channel)) await channel.messages.delete(p.messageId).catch(() => null);
}

export async function handleInfoPost(i: ButtonInteraction | ModalSubmitInteraction) {
  const [, what, id] = i.customId.split(":");
  const p = id ? await prisma.infoPost.findUnique({ where: { id } }) : null;
  if (!p || p.guildId !== i.guildId) return void (await i.reply({ content: "This post isn't set up anymore.", ephemeral: true }));
  if (!mayUpdate(i, p.editRoleIds)) return void (await i.reply({ content: NOT_ALLOWED, ephemeral: true }));
  const fields = fieldsOf(p);

  if (what === "edit" && i.isButton()) {
    const modal = new ModalBuilder()
      .setCustomId(`ipost:save:${p.id}`)
      .setTitle((p.title ? `Update ${p.title}` : "Update the post").slice(0, 45))
      .addComponents(
        fields.map((f, n) => {
          const box = new TextInputBuilder()
            .setCustomId(`f${n}`)
            .setLabel(f.name.slice(0, 45))
            .setStyle(f.value.includes("\n") || f.value.length > 60 ? TextInputStyle.Paragraph : TextInputStyle.Short)
            .setRequired(false)
            .setMaxLength(1000);
          if (f.value) box.setValue(f.value.slice(0, 1000));
          return new ActionRowBuilder<TextInputBuilder>().addComponents(box);
        }),
      );
    return void (await i.showModal(modal));
  }

  if (what === "save" && i.isModalSubmit()) {
    await i.deferReply({ ephemeral: true });
    const next = fields.map((f, n) => ({ name: f.name, value: (i.fields.getTextInputValue(`f${n}`) ?? "").replace(/\r/g, "").trim().slice(0, 1000) }));
    await prisma.infoPost.update({ where: { id: p.id }, data: { fields: next as unknown as object, updatedAt: new Date() } });
    const problem = await syncInfoPost(i.client, p.id).catch((e) => {
      logError("bot", e, p.guildId);
      return "Something went wrong updating the post.";
    });
    return void (await i.editReply({ content: problem ? `⚠️ Saved, but ${problem}` : "✅ Updated. Only the words under each heading changed." }));
  }
}

import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { purgeMatches, type PurgeFilter } from "@spartacus/shared";
import type { CommandModule } from "../types";

const MAX_TOTAL = 1000;
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

const command: CommandModule = {
  moduleKey: "MODERATION",
  data: new SlashCommandBuilder()
    .setName("purge")
    .setDescription("Bulk delete recent messages in this channel")
    .addIntegerOption((o) =>
      o.setName("amount").setDescription("How many messages to delete (max 1000)").setRequired(true).setMinValue(1).setMaxValue(MAX_TOTAL)
    )
    .addUserOption((o) => o.setName("user").setDescription("Only delete messages from this member"))
    .addStringOption((o) => o.setName("contains").setDescription("Only messages with these words").setMaxLength(100))
    .addBooleanOption((o) => o.setName("links").setDescription("Only messages with links"))
    .addBooleanOption((o) => o.setName("images").setDescription("Only messages with pictures or files"))
    .addBooleanOption((o) => o.setName("bots").setDescription("Only messages from bots"))
    .addStringOption((o) => o.setName("after").setDescription("Only messages after this message (paste its link or ID)"))
    .addBooleanOption((o) => o.setName("preview").setDescription("Just count what would be deleted, delete nothing"))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages) as SlashCommandBuilder,

  async execute(interaction) {
    const amount = interaction.options.getInteger("amount", true);
    const targetUser = interaction.options.getUser("user");
    const filter: PurgeFilter = {
      userId: targetUser?.id ?? null,
      contains: interaction.options.getString("contains"),
      links: interaction.options.getBoolean("links") ?? false,
      images: interaction.options.getBoolean("images") ?? false,
      bots: interaction.options.getBoolean("bots") ?? false,
    };
    const afterId = interaction.options.getString("after")?.match(/(\d{15,21})\s*$/)?.[1];
    const preview = interaction.options.getBoolean("preview") ?? false;
    const filtered = !!(filter.contains || filter.links || filter.images || filter.bots);

    const channel = interaction.channel;
    if (!channel || !channel.isTextBased() || channel.isDMBased() || !("bulkDelete" in channel)) {
      await interaction.reply({ content: "This command only works in server text channels.", ephemeral: true });
      return;
    }

    await interaction.deferReply({ ephemeral: true });

    let remaining = amount;
    let totalDeleted = 0;
    let lastId: string | undefined;

    // Discord only lets us fetch/bulk-delete 100 messages per call and won't
    // bulk-delete anything older than 14 days, so this pages backward through
    // history until it hits either the requested amount or the channel's start.
    while (remaining > 0) {
      const messages = await channel.messages.fetch({ limit: 100, before: lastId }).catch(() => null);
      if (!messages || messages.size === 0) break;
      lastId = messages.last()?.id;

      const candidates = [...messages.values()].filter(
        (m) =>
          (!afterId || BigInt(m.id) > BigInt(afterId)) &&
          (filtered || targetUser
            ? purgeMatches({ authorId: m.author.id, bot: m.author.bot, content: m.content, hasImage: m.attachments.size > 0 || m.embeds.some((e) => !!e.image), pinned: m.pinned }, filter)
            : !m.pinned)
      );
      const batch = candidates.slice(0, remaining);

      if (preview) {
        totalDeleted += batch.length;
        remaining -= batch.length;
      } else if (batch.length === 1) {
        await batch[0].delete().catch(() => null);
        totalDeleted += 1;
        remaining -= 1;
      } else if (batch.length > 1) {
        const deleted = await channel.bulkDelete(batch, true).catch(() => null);
        totalDeleted += deleted?.size ?? 0;
        remaining -= batch.length;
      }

      if (messages.size < 100) break; // reached the start of the channel's history
      if (afterId && messages.some((m) => BigInt(m.id) <= BigInt(afterId))) break; // went past the "after" message
      // Nothing past this point can be bulk-deleted, so don't page the rest of the channel.
      if (Date.now() - (messages.last()?.createdTimestamp ?? 0) >= FOURTEEN_DAYS_MS) break;
    }

    if (preview) {
      await interaction.editReply(`👀 Preview: **${totalDeleted}** message${totalDeleted === 1 ? "" : "s"} would be deleted (pinned messages are always kept). Run it again without **preview** to delete them.`);
      return;
    }
    await interaction.editReply(
      `🧹 Deleted **${totalDeleted}** message${totalDeleted === 1 ? "" : "s"}${targetUser ? ` from **${targetUser.tag}**` : ""}.` +
        (totalDeleted < amount ? " (ran out of messages, or hit Discord's 14-day bulk-delete limit)" : "")
    );
  },
};

export default command;

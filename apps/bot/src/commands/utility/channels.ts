import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  PermissionFlagsBits as F,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  type ButtonInteraction,
  type Guild,
  type GuildBasedChannel,
  type NonThreadGuildBasedChannel,
  type StringSelectMenuInteraction,
} from "discord.js";
import type { CommandModule } from "../types";
import { exportChannelHtml } from "../../modules/tools/channelExport";

// /channels: clone a channel, make many at once, find permission drift, export history.

const TYPES: Record<string, ChannelType.GuildText | ChannelType.GuildVoice | ChannelType.GuildAnnouncement | ChannelType.GuildForum> = {
  text: ChannelType.GuildText,
  voice: ChannelType.GuildVoice,
  announcement: ChannelType.GuildAnnouncement,
  forum: ChannelType.GuildForum,
};

// Channels in a category whose permissions no longer match it.
export function driftedChannels(guild: Guild) {
  return [...guild.channels.cache.values()].filter(
    (c): c is NonThreadGuildBasedChannel => !c.isThread() && c.type !== ChannelType.GuildCategory && !!c.parent && c.permissionsLocked === false,
  );
}

function differences(ch: NonThreadGuildBasedChannel) {
  const parent = ch.parent!;
  const out: string[] = [];
  const who = (id: string) => (id === ch.guild.id ? "@everyone" : ch.guild.roles.cache.has(id) ? `<@&${id}>` : `<@${id}>`);
  for (const o of ch.permissionOverwrites.cache.values()) {
    const p = parent.permissionOverwrites.cache.get(o.id);
    if (!p) out.push(`extra rule for ${who(o.id)}`);
    else if (p.allow.bitfield !== o.allow.bitfield || p.deny.bitfield !== o.deny.bitfield) out.push(`different rule for ${who(o.id)}`);
  }
  for (const p of parent.permissionOverwrites.cache.values()) if (!ch.permissionOverwrites.cache.has(p.id)) out.push(`missing rule for ${who(p.id)}`);
  return out.slice(0, 3).join(", ") + (out.length > 3 ? "…" : "");
}

function driftView(guild: Guild, showDiffs: boolean) {
  const list = driftedChannels(guild);
  if (!list.length) return { content: "✅ Every channel matches its category's permissions.", components: [] };
  const lines = list.slice(0, 20).map((c) => `• ${c} in **${c.parent!.name}**${showDiffs ? ` — ${differences(c) || "different"}` : ""}`);
  const rows = [
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId("chtool:syncall").setLabel(`Sync all ${list.length}`).setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId(showDiffs ? "chtool:list" : "chtool:diffs").setLabel(showDiffs ? "Hide differences" : "Show differences").setStyle(ButtonStyle.Secondary),
    ),
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId("chtool:sync")
        .setPlaceholder("Or pick which ones to sync…")
        .setMinValues(1)
        .setMaxValues(Math.min(25, list.length))
        .addOptions(list.slice(0, 25).map((c) => ({ label: `#${c.name}`.slice(0, 100), description: `in ${c.parent!.name}`.slice(0, 100), value: c.id }))),
    ),
  ];
  return {
    content: `⚠️ **${list.length} channel${list.length === 1 ? "" : "s"} don't match their category.** Some may be on purpose (like a staff channel in a public category).\n${lines.join("\n")}${list.length > 20 ? `\n…and ${list.length - 20} more` : ""}`,
    components: rows,
  };
}

export async function handleChannelToolComponent(i: ButtonInteraction | StringSelectMenuInteraction) {
  if (!i.inCachedGuild()) return;
  if (!i.memberPermissions.has(F.ManageChannels)) {
    await i.reply({ content: "You need Manage Channels to do that.", ephemeral: true });
    return;
  }
  const guild = i.guild;
  if (i.customId === "chtool:diffs" || i.customId === "chtool:list") {
    await i.update({ ...driftView(guild, i.customId === "chtool:diffs"), allowedMentions: { parse: [] } });
    return;
  }
  const targets = i.isStringSelectMenu() ? i.values.map((id) => guild.channels.cache.get(id)).filter((c): c is GuildBasedChannel => !!c) : driftedChannels(guild);
  await i.deferUpdate();
  let done = 0;
  for (const c of targets) if (!c.isThread() && c.parent && (await c.lockPermissions().then(() => true).catch(() => false))) done++;
  await i.editReply({ content: `🔄 Synced ${done} of ${targets.length} channel(s) to their category.\n\n${driftView(guild, false).content}`, components: driftView(guild, false).components, allowedMentions: { parse: [] } });
}

const command: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("channels")
    .setDescription("Channel tools: clone, make many at once, check permissions, export history")
    .addSubcommand((s) =>
      s
        .setName("clone")
        .setDescription("Copy a channel with its topic, slow mode and permissions")
        .addChannelOption((o) => o.setName("channel").setDescription("The channel to copy").setRequired(true).addChannelTypes(ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildStageVoice))
        .addStringOption((o) => o.setName("name").setDescription("Name for the copy").setRequired(true).setMaxLength(100)),
    )
    .addSubcommand((s) =>
      s
        .setName("bulk")
        .setDescription("Make many channels at once in one category")
        .addStringOption((o) => o.setName("names").setDescription('Names split by commas, e.g. "apex, cod, r6"').setRequired(true).setMaxLength(1500))
        .addChannelOption((o) => o.setName("category").setDescription("Category to put them in (they copy its permissions)").addChannelTypes(ChannelType.GuildCategory))
        .addStringOption((o) =>
          o.setName("type").setDescription("Kind of channel (default text)").addChoices({ name: "Text", value: "text" }, { name: "Voice", value: "voice" }, { name: "Announcement", value: "announcement" }, { name: "Forum", value: "forum" }),
        ),
    )
    .addSubcommand((s) => s.setName("check").setDescription("Find channels whose permissions don't match their category"))
    .addSubcommand((s) =>
      s
        .setName("export")
        .setDescription("Save a channel's messages as a file you can open in a browser")
        .addChannelOption((o) => o.setName("channel").setDescription("Channel to save (default: this one)").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.PublicThread, ChannelType.PrivateThread, ChannelType.GuildVoice))
        .addIntegerOption((o) => o.setName("messages").setDescription("How many of the newest messages (default 1000, up to 10000)").setMinValue(10).setMaxValue(10000)),
    )
    .setDefaultMemberPermissions(F.ManageChannels) as unknown as SlashCommandBuilder,

  async execute(i) {
    if (!i.inCachedGuild()) return;
    const guild = i.guild;
    const sub = i.options.getSubcommand();
    const me = guild.members.me;
    if (sub !== "export" && !me?.permissions.has(F.ManageChannels)) {
      await i.reply({ content: "Spartacus needs the Manage Channels permission for this.", ephemeral: true });
      return;
    }

    if (sub === "clone") {
      const src = i.options.getChannel("channel", true);
      const ch = guild.channels.cache.get(src.id);
      if (!ch || ch.isThread() || ch.type === ChannelType.GuildCategory) {
        await i.reply({ content: "Pick a normal channel to copy.", ephemeral: true });
        return;
      }
      await i.deferReply({ ephemeral: true });
      const copy = await ch.clone({ name: i.options.getString("name", true), reason: `Cloned by ${i.user.tag}` }).catch(() => null);
      if (!copy) {
        await i.editReply("Couldn't copy it. Spartacus needs Manage Channels and Manage Roles, with its role above any roles in that channel's permissions.");
        return;
      }
      await copy.setPosition(ch.position + 1).catch(() => null);
      await i.editReply(`✅ Made ${copy} with the same settings and permissions as ${ch}, right under it.`);
      return;
    }

    if (sub === "bulk") {
      const names = [...new Set(i.options.getString("names", true).split(/[,\n]/).map((n) => n.trim()).filter(Boolean))].slice(0, 25);
      if (!names.length) {
        await i.reply({ content: "Type at least one name.", ephemeral: true });
        return;
      }
      const cat = i.options.getChannel("category");
      const parent = cat ? guild.channels.cache.get(cat.id) : null;
      if (parent && parent.type === ChannelType.GuildCategory && parent.children.cache.size + names.length > 50) {
        await i.reply({ content: `That category has ${parent.children.cache.size} channels. Discord allows 50 per category.`, ephemeral: true });
        return;
      }
      await i.deferReply({ ephemeral: true });
      const type = TYPES[i.options.getString("type") ?? "text"];
      const made: string[] = [];
      for (const name of names) {
        const ch = await guild.channels
          .create({
            name,
            type,
            parent: parent?.id,
            permissionOverwrites: parent && parent.type === ChannelType.GuildCategory ? [...parent.permissionOverwrites.cache.values()].map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield })) : undefined,
            reason: `Bulk channel maker (${i.user.tag})`,
          })
          .catch(() => null);
        if (ch) made.push(`${ch}`);
      }
      await i.editReply(made.length ? `✅ Made ${made.length} channel(s)${parent ? ` in **${parent.name}**` : ""}: ${made.join(", ")}${made.length < names.length ? `\n${names.length - made.length} couldn't be made.` : ""}` : "Couldn't make any. Check Spartacus has Manage Channels.");
      return;
    }

    if (sub === "check") {
      await i.reply({ ...driftView(guild, false), ephemeral: true, allowedMentions: { parse: [] } });
      return;
    }

    // export
    const picked = i.options.getChannel("channel") ?? i.channel;
    const ch = picked ? guild.channels.cache.get(picked.id) ?? (picked.id === i.channelId ? i.channel : null) : null;
    if (!ch || !("messages" in ch)) {
      await i.reply({ content: "Pick a text channel or thread.", ephemeral: true });
      return;
    }
    if (!ch.permissionsFor(i.member).has(F.ReadMessageHistory) || !ch.permissionsFor(i.member).has(F.ViewChannel)) {
      await i.reply({ content: "You can only export channels you can read.", ephemeral: true });
      return;
    }
    await i.deferReply({ ephemeral: true });
    const r = await exportChannelHtml(ch, i.options.getInteger("messages") ?? 1000);
    if (!r) {
      await i.editReply("Spartacus can't read that channel's history.");
      return;
    }
    await i.editReply({
      content: `💾 Saved ${r.count.toLocaleString()} message(s) from ${ch}${r.cut ? " (cut short to fit Discord's file size limit)" : ""}. Open the file in any browser.`,
      files: [new AttachmentBuilder(r.file, { name: r.name })],
    });
  },
};

export default command;

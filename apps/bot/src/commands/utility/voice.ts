import { ChannelType, PermissionFlagsBits as F, SlashCommandBuilder, type VoiceBasedChannel } from "discord.js";
import type { CommandModule } from "../types";
import { tool } from "../../lib/toolSettings";
import { queueView, rememberVote, saveQueue, setVoiceStatus, startVoteKick } from "../../modules/tools/voiceTools";

const VOICE = [ChannelType.GuildVoice, ChannelType.GuildStageVoice] as const;

const command: CommandModule = {
  data: new SlashCommandBuilder()
    .setName("voice")
    .setDescription("Voice channel tools")
    .addSubcommand((s) =>
      s
        .setName("status")
        .setDescription("Set the status line under a voice channel's name")
        .addStringOption((o) => o.setName("text").setDescription('e.g. "Ranked grind, mics on" (empty clears it)').setMaxLength(500))
        .addChannelOption((o) => o.setName("channel").setDescription("Voice channel (default: the one you're in)").addChannelTypes(ChannelType.GuildVoice)),
    )
    .addSubcommand((s) =>
      s
        .setName("moveall")
        .setDescription("Move everyone from one voice channel to another (staff)")
        .addChannelOption((o) => o.setName("from").setDescription("Move people out of").setRequired(true).addChannelTypes(...VOICE))
        .addChannelOption((o) => o.setName("to").setDescription("Into").setRequired(true).addChannelTypes(...VOICE)),
    )
    .addSubcommand((s) =>
      s
        .setName("endall")
        .setDescription("Disconnect everyone from a voice channel, like when an event ends (staff)")
        .addChannelOption((o) => o.setName("channel").setDescription("The voice channel").setRequired(true).addChannelTypes(...VOICE)),
    )
    .addSubcommand((s) =>
      s
        .setName("join")
        .setDescription("VIP pass: get moved into a voice channel even when it's full")
        .addChannelOption((o) => o.setName("channel").setDescription("The full channel").setRequired(true).addChannelTypes(ChannelType.GuildVoice)),
    )
    .addSubcommand((s) =>
      s
        .setName("votekick")
        .setDescription("Start a vote to remove someone from your voice channel")
        .addUserOption((o) => o.setName("user").setDescription("Who to vote on").setRequired(true)),
    )
    .addSubcommand((s) => s.setName("queue").setDescription("Start a raise-hand talk queue for the voice channel you're in")) as unknown as SlashCommandBuilder,

  async execute(i) {
    if (!i.inCachedGuild()) return;
    const guild = i.guild;
    const sub = i.options.getSubcommand();
    const me = guild.members.me!;

    if (sub === "status") {
      const picked = i.options.getChannel("channel");
      const ch = (picked ? guild.channels.cache.get(picked.id) : i.member.voice.channel) as VoiceBasedChannel | undefined | null;
      if (!ch) {
        await i.reply({ content: "Join a voice channel or pick one.", ephemeral: true });
        return;
      }
      const inside = i.member.voice.channelId === ch.id;
      if (!inside && !ch.permissionsFor(i.member).has(F.ManageChannels)) {
        await i.reply({ content: "You can only set the status of the voice channel you're in.", ephemeral: true });
        return;
      }
      const text = i.options.getString("text") ?? "";
      const ok = await setVoiceStatus(i.client, ch.id, text)
        .then(() => true)
        .catch(() => false);
      await i.reply({ content: ok ? (text ? `🔊 ${ch} status: "${text}"` : `Cleared ${ch}'s status.`) : "Couldn't set it. Spartacus needs Manage Channels or Set Voice Channel Status there.", ephemeral: true, allowedMentions: { parse: [] } });
      return;
    }

    if (sub === "moveall" || sub === "endall") {
      if (!i.memberPermissions.has(F.MoveMembers)) {
        await i.reply({ content: "You need Move Members for this.", ephemeral: true });
        return;
      }
      if (!me.permissions.has(F.MoveMembers)) {
        await i.reply({ content: "Spartacus needs the Move Members permission.", ephemeral: true });
        return;
      }
      const from = guild.channels.cache.get((sub === "moveall" ? i.options.getChannel("from", true) : i.options.getChannel("channel", true)).id) as VoiceBasedChannel;
      const to = sub === "moveall" ? (guild.channels.cache.get(i.options.getChannel("to", true).id) as VoiceBasedChannel) : null;
      if (to && to.id === from.id) {
        await i.reply({ content: "Pick two different channels.", ephemeral: true });
        return;
      }
      await i.deferReply({ ephemeral: true });
      let n = 0;
      for (const m of [...from.members.values()]) {
        const ok = to ? await m.voice.setChannel(to, `Moved by ${i.user.tag}`).then(() => true).catch(() => false) : await m.voice.disconnect(`Ended by ${i.user.tag}`).then(() => true).catch(() => false);
        if (ok) n++;
      }
      await i.editReply(to ? `🔀 Moved ${n} people from ${from} to ${to}.` : `👋 Disconnected ${n} people from ${from}.`);
      return;
    }

    if (sub === "join") {
      const cfg = await tool(guild.id, "vipPass");
      if (!cfg.enabled || !cfg.roleIds.some((r) => i.member.roles.cache.has(r))) {
        await i.reply({ content: "The VIP pass is only for members with a VIP role here.", ephemeral: true });
        return;
      }
      const ch = guild.channels.cache.get(i.options.getChannel("channel", true).id) as VoiceBasedChannel;
      if (!i.member.voice.channel) {
        await i.reply({ content: "Join any voice channel first, then Spartacus can move you in.", ephemeral: true });
        return;
      }
      if (!ch.permissionsFor(i.member).has(F.Connect)) {
        await i.reply({ content: `You don't have access to ${ch}.`, ephemeral: true });
        return;
      }
      const ok = await i.member.voice.setChannel(ch, "VIP pass").then(() => true).catch(() => false);
      await i.reply({ content: ok ? `⭐ VIP pass: you're in ${ch}.` : "Couldn't move you. Spartacus needs Move Members.", ephemeral: true });
      return;
    }

    if (sub === "votekick") {
      const target = i.options.getMember("user");
      if (!target) {
        await i.reply({ content: "That person isn't in this server.", ephemeral: true });
        return;
      }
      const r = await startVoteKick(i.member, target);
      if (r.error || !r.view) {
        await i.reply({ content: r.error ?? "Couldn't start a vote.", ephemeral: true });
        return;
      }
      const { vote, ...view } = r.view;
      const msg = await i.reply({ ...view, fetchReply: true });
      rememberVote(msg.id, vote);
      return;
    }

    // queue
    const ch = i.member.voice.channel;
    if (!ch) {
      await i.reply({ content: "Join the voice or stage channel first.", ephemeral: true });
      return;
    }
    const q = { channelId: ch.id, hostId: i.user.id, line: [] as string[], speaking: null };
    const msg = await i.reply({ ...queueView(q), fetchReply: true });
    await saveQueue(guild.id, msg.id, q);
  },
};

export default command;

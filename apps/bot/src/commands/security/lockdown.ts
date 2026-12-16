import { ChannelType, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import type { CommandModule } from "../types";
import { endLockdown, lockdownState, startLockdown } from "../../modules/security/lockdown";

const command: CommandModule = {
  moduleKey: "MODERATION",
  data: new SlashCommandBuilder()
    .setName("lockdown")
    .setDescription("Stop members posting during a raid or spam wave; staff can still talk")
    .addSubcommand((s) =>
      s
        .setName("start")
        .setDescription("Lock the whole server, or just one channel")
        .addStringOption((o) => o.setName("reason").setDescription("Shown to members, e.g. 'Dealing with a raid'").setMaxLength(300))
        .addChannelOption((o) =>
          o
            .setName("channel")
            .setDescription("Only lock this channel (leave empty for the whole server)")
            .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement, ChannelType.GuildForum, ChannelType.GuildVoice),
        )
        .addBooleanOption((o) => o.setName("pause_invites").setDescription("Stop new people joining too (default: on for the whole server)")),
    )
    .addSubcommand((s) => s.setName("end").setDescription("Unlock and put every channel back exactly how it was"))
    .addSubcommand((s) => s.setName("status").setDescription("Is the server locked right now?"))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels) as unknown as SlashCommandBuilder,

  async execute(i) {
    const guild = i.guild!;
    const sub = i.options.getSubcommand();
    if (sub === "status") {
      const st = await lockdownState(guild.id);
      await i.reply({
        content: st
          ? `🔒 Locked ${st.scope === "server" ? "server-wide" : `in ${Object.keys(st.channels).length} channel(s)`} since <t:${Math.floor(Date.parse(st.at) / 1000)}:R>${st.by ? ` by <@${st.by}>` : ""}.${st.reason ? `\n**Reason:** ${st.reason}` : ""}`
          : "🔓 The server isn't locked.",
        ephemeral: true,
        allowedMentions: { parse: [] },
      });
      return;
    }
    await i.deferReply({ ephemeral: true });
    if (sub === "end") {
      const r = await endLockdown(guild, i.user.id);
      await i.editReply(r.message);
      return;
    }
    const channel = i.options.getChannel("channel");
    const r = await startLockdown(guild, {
      byUserId: i.user.id,
      reason: i.options.getString("reason") ?? "",
      channelIds: channel ? [channel.id] : [],
      pauseInvites: i.options.getBoolean("pause_invites") ?? !channel,
      noticeChannelId: i.channelId,
    });
    await i.editReply(r.message);
  },
};

export default command;

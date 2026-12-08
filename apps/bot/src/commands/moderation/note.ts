import { PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { STAFF_NOTE_MAX } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { addNote, notesList } from "../../modules/moderation/staffTools";

const command: CommandModule = {
  moduleKey: "STAFF_TOOLS",
  data: new SlashCommandBuilder()
    .setName("note")
    .setDescription("Private staff notes on members")
    .addSubcommand((s) =>
      s
        .setName("add")
        .setDescription("Save a private note on a member")
        .addUserOption((o) => o.setName("member").setDescription("Who the note is about").setRequired(true))
        .addStringOption((o) => o.setName("text").setDescription("The note (only staff can see it)").setRequired(true).setMaxLength(STAFF_NOTE_MAX)),
    )
    .addSubcommand((s) =>
      s
        .setName("list")
        .setDescription("See the notes on a member")
        .addUserOption((o) => o.setName("member").setDescription("Whose notes").setRequired(true)),
    )
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers) as unknown as SlashCommandBuilder,

  async execute(i) {
    const guildId = i.guildId!;
    const user = i.options.getUser("member", true);
    if (i.options.getSubcommand() === "add") {
      await addNote(guildId, user.id, i.user.id, i.options.getString("text", true));
      await i.reply({ ...(await notesList(guildId, user.id)), content: "✅ Note saved. Only staff can see it.", ephemeral: true });
      return;
    }
    await i.reply({ ...(await notesList(guildId, user.id)), ephemeral: true });
  },
};

export default command;

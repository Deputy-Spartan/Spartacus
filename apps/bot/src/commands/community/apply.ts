import { AutocompleteInteraction, ChatInputCommandInteraction, GuildMember, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { cleanRoleIds } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { prisma } from "../../lib/prisma";
import { sendApplicationToUser } from "../../modules/support/applications";

// /apply: start an application in DMs, for yourself or (staff) for someone
// else. Only application types switched to "Show in /apply" on the dashboard
// are listed while typing.

async function autocomplete(i: AutocompleteInteraction) {
  const typed = i.options.getFocused().toLowerCase();
  const rows = await prisma.applicationType.findMany({
    where: { guildId: i.guildId!, enabled: true, slashCommand: true },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, emoji: true },
  });
  const label = (t: { name: string; emoji: string | null }) => `${t.emoji && !t.emoji.includes("<") ? `${t.emoji} ` : ""}${t.name}`.slice(0, 100);
  await i.respond(rows.filter((t) => t.name.toLowerCase().includes(typed)).slice(0, 25).map((t) => ({ name: label(t), value: t.id }))).catch(() => null);
}

async function execute(i: ChatInputCommandInteraction) {
  const typeId = i.options.getString("application", true);
  const target = i.options.getUser("user");
  const self = !target || target.id === i.user.id;

  if (!self) {
    const type = await prisma.applicationType.findFirst({ where: { id: typeId, guildId: i.guildId! } });
    const settings = await prisma.applicationSettings.findUnique({ where: { guildId: i.guildId! } });
    const staffRoles = [...cleanRoleIds(type?.staffRoleIds), ...cleanRoleIds(settings?.supportRoleIds)];
    const member = i.member as GuildMember | null;
    const allowed = i.memberPermissions?.has(PermissionFlagsBits.ManageGuild) || staffRoles.some((r) => member?.roles.cache.has(r));
    if (!allowed) {
      return void (await i.reply({ content: "Only staff can send an application to someone else. Leave **user** empty to apply yourself.", ephemeral: true }));
    }
  }

  await i.deferReply({ ephemeral: true });
  const r = await sendApplicationToUser(i.client, i.guildId!, typeId, (target ?? i.user).id, { self, slashOnly: true });
  if (!r.ok) {
    const none = !(await prisma.applicationType.count({ where: { guildId: i.guildId!, enabled: true, slashCommand: true } }));
    return void (await i.editReply(none ? "No applications are linked to /apply yet. Staff can turn it on in Dashboard › Applications." : `⚠️ ${r.error}`));
  }
  await i.editReply(self ? "📬 Check your DMs. I sent you the application." : `📨 Sent to ${r.tag}. Their answers go to the review channel.`);
}

const command: CommandModule = {
  moduleKey: "APPLICATIONS",
  data: new SlashCommandBuilder()
    .setName("apply")
    .setDescription("Start an application in your DMs, or send one to someone")
    .addStringOption((o) => o.setName("application").setDescription("Which application").setRequired(true).setAutocomplete(true))
    .addUserOption((o) => o.setName("user").setDescription("Staff: send it to this person instead (paste a user ID for someone outside the server)")) as SlashCommandBuilder,
  execute,
  autocomplete,
};

export default command;

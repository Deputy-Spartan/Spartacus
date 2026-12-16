import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  type ButtonInteraction,
  type GuildMember,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import { altChecks } from "../moderation/memberFile";
import { logCase } from "../../lib/cases";
import { guardConfig, sendStaffAlert } from "./config";

// Alt and ban-dodge alerts: a new member who looks tied to someone you
// banned (same picture, look-alike name, or joined right after a ban)
// gets reported to staff with Ban / Timeout + watch / Not an alt.
// Buttons: galt:<ban|watch|ok>:<userId>

export async function onMemberJoinAlt(member: GuildMember) {
  if (member.user.bot) return;
  const config = await guardConfig(member.guild.id);
  if (!config?.altAlerts || !config.staffChannelId) return;
  const checks = await altChecks(member.guild, member.user, member.joinedAt ?? new Date());
  const strong = checks.filter((c) => c.strong);
  if (!strong.length) return;
  const embed = new EmbedBuilder()
    .setColor(0xf0b232)
    .setTitle(`🚩 Possible ban dodger: ${member.user.username}`)
    .setThumbnail(member.user.displayAvatarURL({ size: 128 }))
    .setDescription([`<@${member.id}> just joined.`, "", ...checks.map((c) => `• ${c.text}`), "", `-# Match: ${strong.length >= 2 ? "strong" : "possible"} (${strong.length} of 3 ban checks)`].join("\n"))
    .setTimestamp();
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`galt:ban:${member.id}`).setLabel("Ban").setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`galt:watch:${member.id}`).setLabel("Timeout 1h + watch").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`galt:ok:${member.id}`).setLabel("Not an alt").setStyle(ButtonStyle.Secondary),
  );
  await sendStaffAlert(member.client, config, { embeds: [embed], components: [row] });
}

export async function handleAltButton(i: ButtonInteraction) {
  const [, action, userId] = i.customId.split(":");
  const guild = i.guild!;
  const need = action === "ban" ? PermissionFlagsBits.BanMembers : PermissionFlagsBits.ModerateMembers;
  if (!i.memberPermissions?.has(need)) {
    await i.reply({ content: `🔒 You need **${action === "ban" ? "Ban Members" : "Timeout Members"}** for this.`, ephemeral: true });
    return;
  }
  let said = "";
  if (action === "ok") said = `✅ <@${i.user.id}> marked this as **not an alt**.`;
  else {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (action === "ban") {
      if (member && !member.bannable) return void (await i.reply({ content: "Spartacus can't ban them. Move its role above theirs.", ephemeral: true }));
      const ok = await guild.bans.create(userId, { reason: `Ban dodger (by ${i.user.username})` }).then(() => true).catch(() => false);
      if (!ok) return void (await i.reply({ content: "Discord refused the ban. Check Spartacus has Ban Members.", ephemeral: true }));
      await logCase({ guildId: guild.id, userId, action: "BAN", reason: "Ban dodger (alt alert)", moderatorId: i.user.id, client: i.client });
      said = `🔨 <@${i.user.id}> banned them as a ban dodger.`;
    } else {
      if (!member) return void (await i.reply({ content: "They already left the server.", ephemeral: true }));
      if (!member.moderatable) return void (await i.reply({ content: "Spartacus can't time them out. Move its role above theirs.", ephemeral: true }));
      await member.timeout(3600_000, `Possible alt, watching (by ${i.user.username})`);
      await logCase({ guildId: guild.id, userId, action: "MUTE", reason: "Possible alt: timed out 1h to watch (60m)", moderatorId: i.user.id, client: i.client });
      said = `⏳ <@${i.user.id}> timed them out for 1 hour to keep an eye on them.`;
    }
  }
  const old = i.message.embeds[0];
  const embed = old ? EmbedBuilder.from(old).addFields({ name: "Handled", value: said }) : new EmbedBuilder().setDescription(said);
  await i.update({ embeds: [embed], components: [], allowedMentions: { parse: [] } });
}

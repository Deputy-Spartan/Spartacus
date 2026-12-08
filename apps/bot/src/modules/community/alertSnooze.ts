import cron from "node-cron";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type GuildMember,
  type MessageActionRowComponentBuilder,
} from "discord.js";
import { SNOOZE_CHOICES, alertRowsFromConfig, snoozeUntil, type SnoozeChoice } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";

// Snooze pings (Alert Buttons): Discord can't skip one person when a role is
// pinged, so snoozing takes the member's alert ping roles off and gives them
// back when the time is up (or when they tap Wake me now).
// Buttons: raid:snooze (on the panel), raid:snz:<2h|8h|tomorrow|wake>.

const roleIds = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

// Every role any Alert Buttons row in this server pings.
async function pingRoles(guildId: string): Promise<string[]> {
  const panels = await prisma.raidAlertConfig.findMany({ where: { guildId } });
  const ids = panels.flatMap((p) => alertRowsFromConfig(p as unknown as Record<string, unknown>).map((r) => r.roleId));
  return [...new Set(ids.filter((x): x is string => !!x))];
}

export function snoozeButtons(snoozed: boolean) {
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    SNOOZE_CHOICES.map((c) => new ButtonBuilder().setCustomId(`raid:snz:${c.id}`).setLabel(c.label).setStyle(ButtonStyle.Secondary)),
  );
  if (snoozed) row.addComponents(new ButtonBuilder().setCustomId("raid:snz:wake").setLabel("Wake me now").setEmoji("🔔").setStyle(ButtonStyle.Success));
  return [row];
}

const at = (d: Date) => `<t:${Math.floor(d.getTime() / 1000)}:t> (<t:${Math.floor(d.getTime() / 1000)}:R>)`;

// What the snooze menu says right now.
export async function snoozeStatus(member: GuildMember) {
  const row = await prisma.alertSnooze.findUnique({ where: { guildId_userId: { guildId: member.guild.id, userId: member.id } } });
  const content = row
    ? `😴 Your alert pings are snoozed until ${at(row.until)}.\nSnooze longer, or wake up now.`
    : "😴 **Snooze alert pings?** You won't be pinged by the alert buttons until the time is up. Your roles come back by themselves.";
  return { content, components: snoozeButtons(!!row) };
}

// Takes the ping roles off and remembers them. Returns what to tell the member.
export async function snooze(member: GuildMember, choice: SnoozeChoice): Promise<string> {
  const guildId = member.guild.id;
  const existing = await prisma.alertSnooze.findUnique({ where: { guildId_userId: { guildId, userId: member.id } } });
  const have = (await pingRoles(guildId)).filter((id) => member.roles.cache.has(id));
  const taken: string[] = [];
  for (const id of have) if (await member.roles.remove(id, "Snoozed alert pings").then(() => true).catch(() => false)) taken.push(id);
  const all = [...new Set([...roleIds(existing?.roleIds), ...taken])];
  if (!all.length) {
    return have.length
      ? "⚠️ Spartacus couldn't take your ping role off. Ask staff to move Spartacus's role above the ping roles."
      : "You don't have any alert ping roles right now, so there's nothing to snooze.";
  }
  const until = snoozeUntil(choice);
  await prisma.alertSnooze.upsert({
    where: { guildId_userId: { guildId, userId: member.id } },
    create: { guildId, userId: member.id, roleIds: all, until },
    update: { roleIds: all, until },
  });
  return `😴 Snoozed. You won't be pinged until ${at(until)}.`;
}

// Gives the roles back. Returns what to tell the member.
export async function wake(member: GuildMember): Promise<string> {
  const row = await prisma.alertSnooze.findUnique({ where: { guildId_userId: { guildId: member.guild.id, userId: member.id } } });
  if (!row) return "🔔 You weren't snoozed. You'll get alert pings as normal.";
  await giveBack(member, roleIds(row.roleIds));
  await prisma.alertSnooze.delete({ where: { id: row.id } }).catch(() => null);
  return "🔔 You're awake. You'll get alert pings again.";
}

async function giveBack(member: GuildMember, ids: string[]) {
  for (const id of ids) if (member.guild.roles.cache.has(id)) await member.roles.add(id, "Snooze ended").catch(() => null);
}

// The panel button and the menu's buttons.
export async function handleSnoozeButton(i: ButtonInteraction) {
  const member = await i.guild?.members.fetch(i.user.id).catch(() => null);
  if (!member) return void (await i.reply({ content: "Couldn't find you in this server.", ephemeral: true }));
  const choice = i.customId.split(":")[2];
  if (i.customId === "raid:snooze") return void (await i.reply({ ...(await snoozeStatus(member)), ephemeral: true }));
  const isMenu = i.message.flags.has("Ephemeral");
  if (isMenu) await i.deferUpdate();
  else await i.deferReply({ ephemeral: true });
  const said = choice === "wake" ? await wake(member) : await snooze(member, choice as SnoozeChoice);
  const status = await snoozeStatus(member);
  await i.editReply({ content: said, components: status.components });
}

// /snooze
export async function snoozeCommand(i: ChatInputCommandInteraction) {
  const member = await i.guild?.members.fetch(i.user.id).catch(() => null);
  if (!member) return void (await i.reply({ content: "Couldn't find you in this server.", ephemeral: true }));
  const choice = i.options.getString("for");
  if (!choice) return void (await i.reply({ ...(await snoozeStatus(member)), ephemeral: true }));
  await i.deferReply({ ephemeral: true });
  const said = choice === "wake" ? await wake(member) : await snooze(member, choice as SnoozeChoice);
  await i.editReply({ content: said, components: (await snoozeStatus(member)).components });
}

// Every minute: give roles back to anyone whose snooze ran out.
export function startSnoozeJob(client: Client) {
  cron.schedule("* * * * *", async () => {
    const due = await prisma.alertSnooze.findMany({ where: { until: { lte: new Date() } }, take: 50 }).catch(() => []);
    for (const row of due) {
      try {
        const guild = client.guilds.cache.get(row.guildId);
        const member = guild ? await guild.members.fetch(row.userId).catch(() => null) : null;
        // Left the server or the server is gone: nothing to give back.
        if (member) await giveBack(member, roleIds(row.roleIds));
        await prisma.alertSnooze.delete({ where: { id: row.id } }).catch(() => null);
      } catch (err) {
        logError("bot", err, row.guildId);
      }
    }
  });
}

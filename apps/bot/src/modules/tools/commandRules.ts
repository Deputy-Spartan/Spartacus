import {
  ActionRowBuilder,
  ApplicationCommandOptionType,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits as F,
  PermissionsBitField,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Client,
  type CommandInteractionOption,
  type Guild,
  type GuildBasedChannel,
  type GuildMember,
  type Role,
} from "discord.js";
import cron from "node-cron";
import { cooldownFor, TEMP_POWERS } from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { guildsWith, readState, tool, writeState } from "../../lib/toolSettings";
import { isLeader } from "../../lib/leader";
import { commands } from "../../commands";
import type { CommandModule } from "../../commands/types";
import { sectionOfCommand } from "../utility/commandList";

const isStaff = (i: ChatInputCommandInteraction) => !!i.memberPermissions?.has(F.ManageGuild) || i.guild?.ownerId === i.user.id;
const memberRoles = (i: ChatInputCommandInteraction) => (i.inCachedGuild() ? [...i.member.roles.cache.keys()] : []);

// ---- Short names ----

export async function resolveAlias(i: ChatInputCommandInteraction): Promise<string> {
  if (commands.has(i.commandName) || !i.guildId) return i.commandName;
  const { aliases } = await tool(i.guildId, "cmdAliases");
  return aliases.find((a) => a.alias === i.commandName)?.command ?? i.commandName;
}

// Each short name is a server command with the same options as the real one.
export async function syncAliases(guild: Guild): Promise<string[]> {
  const { aliases } = await tool(guild.id, "cmdAliases");
  const made = await readState<Record<string, string>>(guild.id, "aliasIds", {});
  const problems: string[] = [];
  const next: Record<string, string> = {};
  for (const a of aliases) {
    const target = commands.get(a.command);
    if (!target) {
      problems.push(`/${a.command} isn't a Spartacus command`);
      continue;
    }
    if (commands.has(a.alias)) {
      problems.push(`/${a.alias} is already a command`);
      continue;
    }
    const data = { ...target.data.toJSON(), name: a.alias, description: `Shortcut for /${a.command}`.slice(0, 100) };
    const old = made[a.alias];
    const cmd = old ? await guild.commands.edit(old, data).catch(() => null) : null;
    const done = cmd ?? (await guild.commands.create(data).catch(() => null));
    if (done) next[a.alias] = done.id;
    else problems.push(`Couldn't make /${a.alias}`);
  }
  for (const [alias, cid] of Object.entries(made)) if (!next[alias]) await guild.commands.delete(cid).catch(() => null);
  await writeState(guild.id, "aliasIds", next);
  return problems;
}

// ---- Usage stats ----

export function recordUse(guildId: string, command: string, userId: string) {
  const day = new Date().toISOString().slice(0, 10);
  void prisma.commandUse
    .upsert({ where: { guildId_day_command_userId: { guildId, day, command, userId } }, create: { guildId, day, command, userId }, update: { count: { increment: 1 } } })
    .catch(() => null);
}

// ---- The gate: pause, command channels, cooldowns, two-person approval ----

const lastUse = new Map<string, number>();

interface Pending {
  interaction: ChatInputCommandInteraction;
  command: CommandModule;
  requesterId: string;
  approvalMessage?: { channelId: string; messageId: string };
  expires: number;
}
const pending = new Map<string, Pending>();

function describeOptions(opts: readonly CommandInteractionOption[]): string {
  return opts
    .map((o) => {
      if (o.type === ApplicationCommandOptionType.Subcommand || o.type === ApplicationCommandOptionType.SubcommandGroup) return `${o.name} ${describeOptions(o.options ?? [])}`.trim();
      const v = o.type === ApplicationCommandOptionType.User ? `<@${o.value}>` : o.type === ApplicationCommandOptionType.Role ? `<@&${o.value}>` : o.type === ApplicationCommandOptionType.Channel ? `<#${o.value}>` : String(o.value);
      return `${o.name}: ${v}`;
    })
    .join(" ");
}

// Returns true when the command must not run now (a reply has been sent).
export async function commandGate(i: ChatInputCommandInteraction, name: string, command: CommandModule | undefined): Promise<boolean> {
  if (!i.guildId || !i.inCachedGuild()) return false;
  const staff = isStaff(i);
  const staffCommand = command ? command.data.toJSON().default_member_permissions != null : false;

  const pause = await tool(i.guildId, "cmdPause");
  if (pause.paused && !staff && (pause.sections.includes(sectionOfCommand(name).name) || pause.commands.includes(name))) {
    await i.reply({ content: pause.message || "⏸️ Fun commands are paused right now. Try again later!", ephemeral: true });
    return true;
  }

  const where = await tool(i.guildId, "cmdChannels");
  if (where.enabled && where.channelIds.length && !(staff && where.staffBypass)) {
    const limited = where.commands.length ? where.commands.includes(name) : !staffCommand;
    const ch = i.channel;
    const here = ch && (where.channelIds.includes(ch.id) || (ch.isThread() && !!ch.parentId && where.channelIds.includes(ch.parentId)));
    if (limited && !here) {
      await i.reply({ content: `Use this in ${where.channelIds.map((c) => `<#${c}>`).join(" or ")} so chat stays clean. 🙂`, ephemeral: true });
      return true;
    }
  }

  const cd = await tool(i.guildId, "cmdCooldowns");
  if (cd.enabled && !staff) {
    const seconds = cooldownFor(cd.rules, name, memberRoles(i));
    if (seconds) {
      const key = `${i.guildId}:${i.user.id}:${name}`;
      const wait = (lastUse.get(key) ?? 0) + seconds * 1000 - Date.now();
      if (wait > 0) {
        await i.reply({ content: `Slow down: you can use /${name} again <t:${Math.ceil((Date.now() + wait) / 1000)}:R>.`, ephemeral: true });
        return true;
      }
      lastUse.set(key, Date.now());
      if (lastUse.size > 20_000) lastUse.clear();
    }
  }

  const ap = await tool(i.guildId, "cmdApprovals");
  if (ap.enabled && command && ap.commands.includes(name) && !(ap.ownerSkips && i.guild.ownerId === i.user.id)) {
    const id = i.id;
    await i.deferReply({ ephemeral: true });
    pending.set(id, { interaction: i, command, requesterId: i.user.id, expires: Date.now() + 13 * 60_000 });
    const target = (ap.channelId ? i.guild.channels.cache.get(ap.channelId) : null) ?? i.channel;
    const who = ap.approverRoleIds.length ? ap.approverRoleIds.map((r) => `<@&${r}>`).join(" ") : "Staff";
    const msg =
      target && "send" in target
        ? await target
            .send({
              content: `🛂 ${who}: <@${i.user.id}> wants to run \`/${name} ${describeOptions(i.options.data)}\`. A second staff member must approve (within 13 minutes).`.slice(0, 2000),
              components: [
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                  new ButtonBuilder().setCustomId(`cmdok:ok:${id}`).setLabel("Approve").setStyle(ButtonStyle.Success),
                  new ButtonBuilder().setCustomId(`cmdok:no:${id}`).setLabel("Deny").setStyle(ButtonStyle.Danger),
                ),
              ],
              allowedMentions: { roles: ap.approverRoleIds },
            })
            .catch(() => null)
        : null;
    if (!msg) {
      pending.delete(id);
      await i.editReply("This command needs a second staff approval, but I couldn't post the request. Check the approvals channel on the Command Rules page.");
      return true;
    }
    pending.get(id)!.approvalMessage = { channelId: msg.channelId, messageId: msg.id };
    await i.editReply(`🛂 \`/${name}\` needs a second staff member to approve it. I asked in <#${msg.channelId}>. It runs as soon as someone approves.`);
    return true;
  }
  return false;
}

// After approval the command runs on the original interaction, which already has a reply.
function afterApproval(i: ChatInputCommandInteraction): ChatInputCommandInteraction {
  return new Proxy(i, {
    get(t, p) {
      if (p === "reply") return (o: Parameters<typeof t.followUp>[0]) => t.followUp(o);
      if (p === "deferReply") return async () => undefined;
      if (p === "deferred") return true;
      const v = Reflect.get(t, p, t);
      return typeof v === "function" ? v.bind(t) : v;
    },
  });
}

export async function handleApprovalButton(b: ButtonInteraction) {
  if (!b.inCachedGuild()) return;
  const [, act, id] = b.customId.split(":");
  const p = pending.get(id);
  if (!p || p.expires < Date.now()) {
    pending.delete(id);
    await b.update({ content: `${b.message.content}\n\n⌛ This request ran out.`, components: [] });
    return;
  }
  const ap = await tool(b.guildId, "cmdApprovals");
  const can = b.memberPermissions.has(F.ManageGuild) || ap.approverRoleIds.some((r) => b.member.roles.cache.has(r));
  if (!can) {
    await b.reply({ content: "Only approvers can answer this.", ephemeral: true });
    return;
  }
  if (b.user.id === p.requesterId) {
    await b.reply({ content: "A different staff member has to approve it.", ephemeral: true });
    return;
  }
  pending.delete(id);
  if (act === "no") {
    await b.update({ content: `${b.message.content}\n\n❌ Denied by <@${b.user.id}>.`, components: [], allowedMentions: { parse: [] } });
    await p.interaction.editReply(`❌ <@${b.user.id}> denied it, so it didn't run.`).catch(() => null);
    return;
  }
  await b.update({ content: `${b.message.content}\n\n✅ Approved by <@${b.user.id}>.`, components: [], allowedMentions: { parse: [] } });
  await p.interaction.editReply(`✅ Approved by <@${b.user.id}>. Running it now…`).catch(() => null);
  try {
    await p.command.execute(afterApproval(p.interaction));
  } catch (err) {
    console.error("[approval] command failed", err);
    await p.interaction.followUp({ content: "Something went wrong running that command.", ephemeral: true }).catch(() => null);
  }
}

// ---- /whocan ----

const CHECK = [
  ["ViewChannel", "see the channel"],
  ["SendMessages", "send messages"],
  ["ReadMessageHistory", "read old messages"],
  ["AttachFiles", "post files"],
  ["EmbedLinks", "post link previews"],
  ["AddReactions", "react"],
  ["MentionEveryone", "ping @everyone"],
  ["ManageMessages", "delete others' messages"],
  ["Connect", "join voice"],
  ["Speak", "talk"],
  ["Stream", "stream"],
  ["MoveMembers", "move people"],
] as const;

export function whoCan(target: GuildMember | Role, channel: GuildBasedChannel): EmbedBuilder {
  const guild = channel.guild;
  const isVoice = channel.type === ChannelType.GuildVoice || channel.type === ChannelType.GuildStageVoice;
  const checks = CHECK.filter(([perm]) => (isVoice ? true : !["Connect", "Speak", "Stream", "MoveMembers"].includes(perm)));
  const perms = channel.permissionsFor(target);
  const name = "displayName" in target ? target.displayName : `@${target.name}`;
  const roleIds = "roles" in target ? [...target.roles.cache.keys()] : [target.id, guild.id];
  const overwrites = "permissionOverwrites" in channel ? [...channel.permissionOverwrites.cache.values()] : [];
  const admin = perms?.has(F.Administrator);

  const why = (perm: (typeof CHECK)[number][0]) => {
    const bit = PermissionsBitField.Flags[perm];
    if (admin) return "has Administrator";
    if ("id" in target && "user" in target && guild.ownerId === target.id) return "owns the server";
    const hit = (oid: string) => overwrites.find((o) => o.id === oid);
    const own = "user" in target ? hit(target.id) : undefined;
    if (own?.deny.has(bit)) return "denied for them on this channel";
    if (own?.allow.has(bit)) return "allowed for them on this channel";
    const roleDeny = roleIds.filter((r) => r !== guild.id).map(hit).filter((o) => o?.deny.has(bit));
    const roleAllow = roleIds.filter((r) => r !== guild.id).map(hit).filter((o) => o?.allow.has(bit));
    if (roleAllow.length) return `allowed for ${roleAllow.map((o) => `<@&${o!.id}>`).join(", ")} here`;
    if (roleDeny.length) return `denied for ${roleDeny.map((o) => `<@&${o!.id}>`).join(", ")} here`;
    const everyone = hit(guild.id);
    if (everyone?.deny.has(bit)) return "@everyone is denied here";
    if (everyone?.allow.has(bit)) return "@everyone is allowed here";
    const parentNote = channel.parent && "permissionsLocked" in channel && channel.permissionsLocked ? " (synced with the category)" : "";
    return `${perms?.has(bit) ? "server role permissions allow it" : "no role gives it"}${parentNote}`;
  };

  const can = checks.filter(([p]) => perms?.has(p));
  const cant = checks.filter(([p]) => !perms?.has(p));
  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(`What ${name} can do in #${channel.name}`.slice(0, 256))
    .addFields(
      { name: `✅ Can (${can.length})`, value: can.map(([p, w]) => `${w} · *${why(p)}*`).join("\n").slice(0, 1024) || "Nothing" },
      { name: `❌ Can't (${cant.length})`, value: cant.map(([p, w]) => `${w} · *${why(p)}*`).join("\n").slice(0, 1024) || "Nothing" },
    );
}

// ---- On duty and temporary powers ----

export async function setDuty(member: GuildMember, on: boolean): Promise<string> {
  const cfg = await tool(member.guild.id, "dutyMode");
  if (!cfg.enabled || !cfg.roleId) return "On-duty mode isn't set up. An admin can turn it on on the Command Rules page.";
  const allowed = member.permissions.has(F.ManageGuild) || cfg.allowedRoleIds.some((r) => member.roles.cache.has(r));
  if (!allowed) return "Only staff can go on duty.";
  const key = `duty:${member.id}`;
  if (on) {
    const ok = await member.roles.add(cfg.roleId, "On duty").then(() => true, () => false);
    if (!ok) return "Couldn't give the on-duty role. Drag Spartacus's role above it.";
    const until = Date.now() + cfg.hours * 3600_000;
    await writeState(member.guild.id, key, until);
    await dutyLog(member, `🟢 <@${member.id}> is on duty until <t:${Math.floor(until / 1000)}:t>.`);
    return `✅ You're on duty: you got <@&${cfg.roleId}>. Auto-off <t:${Math.floor(until / 1000)}:R>.`;
  }
  await member.roles.remove(cfg.roleId, "Off duty").catch(() => null);
  await writeState(member.guild.id, key, 0);
  await dutyLog(member, `⚪ <@${member.id}> went off duty.`);
  return "👋 You're off duty.";
}

async function dutyLog(member: GuildMember, text: string) {
  const { logChannelId } = await tool(member.guild.id, "dutyMode");
  const ch = logChannelId ? member.guild.channels.cache.get(logChannelId) : null;
  if (ch && "send" in ch) await ch.send({ content: text, allowedMentions: { parse: [] } }).catch(() => null);
}

interface Grant {
  userId: string;
  roleId: string;
  power: string;
  until: number;
  by: string;
}

export async function grantPower(by: GuildMember, member: GuildMember, power: string, hours: number): Promise<string> {
  const cfg = await tool(by.guild.id, "tempPowers");
  if (!cfg.enabled) return "Temporary powers are off. An admin can turn them on on the Command Rules page.";
  const p = TEMP_POWERS[power];
  if (!p) return "Pick a power from the list.";
  const canGrant = by.permissions.has(F.ManageGuild) || cfg.allowedRoleIds.some((r) => by.roles.cache.has(r));
  if (!canGrant || !by.permissions.has(p.bit)) return `You can only hand out powers you have yourself (${p.label}).`;
  if (hours > cfg.maxHours) return `The most is ${cfg.maxHours} hours.`;
  const guild = by.guild;
  const roleName = `⏱ ${p.label}`;
  const role =
    guild.roles.cache.find((r) => r.name === roleName) ??
    (await guild.roles.create({ name: roleName, permissions: [p.bit], reason: "Temporary powers", mentionable: false }).catch(() => null));
  if (!role) return "Couldn't make the power role. Spartacus needs Manage Roles and that permission itself.";
  const ok = await member.roles.add(role, `Temporary ${p.label} from ${by.user.username}`).then(() => true, () => false);
  if (!ok) return "Couldn't give the role. Drag Spartacus's role higher.";
  const until = Date.now() + hours * 3600_000;
  const list = (await readState<Grant[]>(guild.id, "tempPowers", [])).filter((g) => !(g.userId === member.id && g.power === power));
  list.push({ userId: member.id, roleId: role.id, power, until, by: by.id });
  await writeState(guild.id, "tempPowers", list);
  return `✅ <@${member.id}> can ${p.label.toLowerCase()} until <t:${Math.floor(until / 1000)}:t> (<t:${Math.floor(until / 1000)}:R>).`;
}

export async function listPowers(guild: Guild) {
  return (await readState<Grant[]>(guild.id, "tempPowers", [])).filter((g) => g.until > Date.now());
}

export async function endPower(guild: Guild, userId: string, power?: string) {
  const list = await readState<Grant[]>(guild.id, "tempPowers", []);
  const ending = list.filter((g) => g.userId === userId && (!power || g.power === power));
  for (const g of ending) {
    const m = await guild.members.fetch(g.userId).catch(() => null);
    await m?.roles.remove(g.roleId, "Temporary power ended").catch(() => null);
  }
  await writeState(guild.id, "tempPowers", list.filter((g) => !ending.includes(g)));
  return ending.length;
}

async function expireAll(client: Client) {
  const now = Date.now();
  for (const row of await guildsWith("tempPowers")) {
    const guild = client.guilds.cache.get(row.guildId);
    if (!guild) continue;
    const list = await readState<Grant[]>(guild.id, "tempPowers", []);
    const done = list.filter((g) => g.until <= now);
    if (!done.length) continue;
    for (const g of done) {
      const m = await guild.members.fetch(g.userId).catch(() => null);
      await m?.roles.remove(g.roleId, "Temporary power ended").catch(() => null);
    }
    await writeState(guild.id, "tempPowers", list.filter((g) => g.until > now));
  }
  for (const row of await guildsWith("dutyMode")) {
    const guild = client.guilds.cache.get(row.guildId);
    if (!guild || !row.value.roleId) continue;
    const role = guild.roles.cache.get(row.value.roleId);
    for (const m of role?.members.values() ?? []) {
      const until = await readState<number>(guild.id, `duty:${m.id}`, 0);
      if (until && until <= now) {
        await m.roles.remove(role!.id, "Duty time ended").catch(() => null);
        await writeState(guild.id, `duty:${m.id}`, 0);
        await dutyLog(m, `⚪ <@${m.id}> went off duty (time ran out).`);
      }
    }
  }
}

export function startCommandRuleJobs(client: Client) {
  cron.schedule("* * * * *", () => {
    if (isLeader()) void expireAll(client).catch(() => null);
  });
  // Usage stats keep 90 days.
  cron.schedule("17 4 * * *", () => {
    if (!isLeader()) return;
    const cutoff = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
    void prisma.commandUse.deleteMany({ where: { day: { lt: cutoff } } }).catch(() => null);
  });
}

// ---- Usage report (dashboard) ----

export async function usageReport(guildId: string, days: number) {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const rows = await prisma.commandUse.findMany({ where: { guildId, day: { gte: since } }, select: { command: true, userId: true, count: true } });
  const byCmd = new Map<string, { uses: number; users: Map<string, number> }>();
  for (const r of rows) {
    const c = byCmd.get(r.command) ?? { uses: 0, users: new Map() };
    c.uses += r.count;
    c.users.set(r.userId, (c.users.get(r.userId) ?? 0) + r.count);
    byCmd.set(r.command, c);
  }
  const used = [...byCmd.entries()]
    .map(([command, c]) => ({ command, uses: c.uses, people: c.users.size, top: [...c.users.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([userId, n]) => ({ userId, n })) }))
    .sort((a, b) => b.uses - a.uses);
  const never = [...commands.keys()].filter((n) => !byCmd.has(n)).sort();
  return { used, never, total: rows.reduce((a, r) => a + r.count, 0) };
}

// Every Spartacus command with its section, for the dashboard pickers.
export function commandCatalog() {
  return [...commands.values()]
    .map((c) => {
      const j = c.data.toJSON();
      return { name: j.name, section: sectionOfCommand(j.name).name, staff: j.default_member_permissions != null };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

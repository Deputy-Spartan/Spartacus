import cron from "node-cron";
import {
  ActionRowBuilder,
  AuditLogEvent,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits as F,
  type ButtonInteraction,
  type Client,
  type Guild,
  type GuildMember,
  type PartialGuildMember,
  type Role,
} from "discord.js";
import { logError } from "@spartacus/db";
import { linkedChanges, missingFor, pickOneRemovals } from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { guildsWith, readState, tool, writeState } from "../../lib/toolSettings";
import { isLeader } from "../../lib/leader";

// Role tools: requirements for self-picked roles, linked roles, pick-one
// groups, custom color roles, ping requests and time-in-server roles.

const DAY = 86_400_000;
const daysIn = (m: GuildMember) => Math.floor((Date.now() - (m.joinedTimestamp ?? Date.now())) / DAY);

// Who changed a member's roles just now (staff by hand, or a bot / the member).
async function addedByStaff(member: GuildMember, roleId: string): Promise<boolean | null> {
  const me = member.guild.members.me;
  if (!me?.permissions.has(F.ViewAuditLog)) return null;
  const logs = await member.guild.fetchAuditLogs({ type: AuditLogEvent.MemberRoleUpdate, limit: 6 }).catch(() => null);
  const entry = logs?.entries.find((e) => e.targetId === member.id && Date.now() - e.createdTimestamp < 15_000 && e.changes.some((c) => c.key === "$add" && Array.isArray(c.new) && c.new.some((r) => (r as { id: string }).id === roleId)));
  if (!entry?.executorId) return null;
  if (entry.executorId === member.id || entry.executor?.bot) return false;
  const exec = await member.guild.members.fetch(entry.executorId).catch(() => null);
  return !!exec?.permissions.has(F.ManageRoles);
}

export async function onRolesChanged(oldMember: GuildMember | PartialGuildMember, member: GuildMember) {
  if (oldMember.partial || member.user.bot || !isLeader()) return;
  const before = [...oldMember.roles.cache.keys()];
  const after = [...member.roles.cache.keys()];
  const boostLost = !!oldMember.premiumSince && !member.premiumSince;
  if (before.length === after.length && before.every((r) => member.roles.cache.has(r)) && !boostLost) return;
  const guildId = member.guild.id;
  const editable = (id: string) => !!member.guild.roles.cache.get(id)?.editable;

  // Role requirements: a self-picked role they don't qualify for is taken back.
  const req = await tool(guildId, "roleRequirements");
  if (req.enabled) {
    for (const r of req.rules) {
      if (before.includes(r.roleId) || !after.includes(r.roleId) || !editable(r.roleId)) continue;
      const xp = r.minLevel ? await prisma.memberXp.findUnique({ where: { guildId_userId: { guildId, userId: member.id } } }).catch(() => null) : null;
      const missing = missingFor(r, { level: xp?.level ?? 0, days: daysIn(member), roleIds: after }, (id) => member.guild.roles.cache.get(id)?.name ?? "needed");
      if (!missing.length) continue;
      if ((await addedByStaff(member, r.roleId)) === true) continue; // staff gave it on purpose
      await member.roles.remove(r.roleId, `Role requirements: needs ${missing.join(", ")}`).catch(() => null);
      const name = member.guild.roles.cache.get(r.roleId)?.name ?? "that role";
      await member.send(`🔒 In **${member.guild.name}**, **${name}** needs ${missing.join(" and ")}. It was taken back for now; you can pick it again once you qualify.`).catch(() => null);
      return; // the removal fires another update that carries on from here
    }
  }

  // Pick-one groups.
  const groups = await tool(guildId, "pickOneGroups");
  if (groups.enabled) {
    const remove = pickOneRemovals(groups.groups, before, after).filter(editable);
    if (remove.length) {
      await member.roles.remove(remove, "Pick-one role group").catch(() => null);
      return;
    }
  }

  // Linked roles.
  const linked = await tool(guildId, "linkedRoles");
  if (linked.enabled) {
    const { add, remove } = linkedChanges(linked.rules, before, after);
    const a = add.filter(editable);
    const r = remove.filter(editable);
    if (a.length) await member.roles.add(a, "Linked roles").catch(() => null);
    if (r.length) await member.roles.remove(r, "Linked roles").catch(() => null);
  }

  // Custom color role: gone when they're no longer allowed one.
  const colors = await tool(guildId, "colorRoles");
  if (colors.enabled && !(await allowedColor(member, colors.allowedRoleIds))) await removeColorRole(member);
}

// ---- Custom color roles ----

async function allowedColor(member: GuildMember, allowedRoleIds: string[]) {
  if (member.permissions.has(F.ManageRoles)) return true;
  return allowedRoleIds.length ? allowedRoleIds.some((r) => member.roles.cache.has(r)) : !!member.premiumSince;
}

type ColorState = Record<string, string>; // member → their color role

export async function setColorRole(member: GuildMember, color: number): Promise<string> {
  const guild = member.guild;
  const cfg = await tool(guild.id, "colorRoles");
  if (!cfg.enabled) return "Custom colors are switched off in this server.";
  if (!(await allowedColor(member, cfg.allowedRoleIds))) return cfg.allowedRoleIds.length ? `Custom colors are for ${cfg.allowedRoleIds.map((r) => `<@&${r}>`).join(", ")}.` : "Custom colors are a server booster perk.";
  const me = guild.members.me;
  if (!me?.permissions.has(F.ManageRoles)) return "Spartacus needs the Manage Roles permission.";
  const state = await readState<ColorState>(guild.id, "colorRoles", {});
  let role: Role | null | undefined = state[member.id] ? guild.roles.cache.get(state[member.id]) : null;
  if (!role) {
    role = await guild.roles.create({ name: `🎨 ${member.user.username}`.slice(0, 100), colors: { primaryColor: color }, permissions: [], reason: "Custom color role" }).catch(() => null);
    if (!role) return "Couldn't make the role. Is the server at Discord's role limit?";
    state[member.id] = role.id;
    await writeState(guild.id, "colorRoles", state);
    // As high as Spartacus can put it, so the color shows over other roles.
    await role.setPosition(Math.max(1, me.roles.highest.position - 1)).catch(() => null);
  } else await role.setColors({ primaryColor: color }, "Custom color changed").catch(() => null);
  if (!member.roles.cache.has(role.id)) await member.roles.add(role, "Custom color role").catch(() => null);
  return `🎨 Your name color is now **#${color.toString(16).padStart(6, "0").toUpperCase()}**.`;
}

export async function removeColorRole(member: GuildMember) {
  const state = await readState<ColorState>(member.guild.id, "colorRoles", {});
  const id = state[member.id];
  if (!id) return false;
  await member.guild.roles.cache.get(id)?.delete("Custom color removed").catch(() => null);
  delete state[member.id];
  await writeState(member.guild.id, "colorRoles", state);
  return true;
}

// ---- Ping requests ----

type PingTimes = Record<string, number>;

export async function requestPing(member: GuildMember, roleId: string, text: string, channelId: string): Promise<string> {
  const guild = member.guild;
  const cfg = await tool(guild.id, "pingRequests");
  const rule = cfg.enabled ? cfg.roles.find((r) => r.roleId === roleId) : null;
  if (!rule) return "That role can't be pinged with /ping here.";
  const channel = guild.channels.cache.get(channelId);
  if (!channel || !("send" in channel)) return "Can't post here.";
  const times = await readState<PingTimes>(guild.id, "pingRequests", {});
  const left = rule.cooldownMinutes * 60_000 - (Date.now() - (times[roleId] ?? 0));
  if (left > 0) return `⏳ <@&${roleId}> was pinged recently. Next ping allowed <t:${Math.floor((Date.now() + left) / 1000)}:R>.`;
  if (rule.needsApproval) {
    const staff = cfg.approvalChannelId ? guild.channels.cache.get(cfg.approvalChannelId) : null;
    if (!staff || !("send" in staff)) return "Pings for that role need approval, but no approval channel is set.";
    const key = `${Date.now().toString(36)}${member.id.slice(-4)}`;
    await writeState(guild.id, `pingReq:${key}`, { roleId, text, channelId, userId: member.id });
    await staff.send({
      embeds: [new EmbedBuilder().setColor(0xf1c40f).setTitle("📣 Ping request").setDescription(`<@${member.id}> wants to ping <@&${roleId}> in <#${channelId}>:\n> ${text.replace(/\n/g, "\n> ")}`)],
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId(`pingreq:ok:${key}`).setLabel("Send the ping").setStyle(ButtonStyle.Success),
          new ButtonBuilder().setCustomId(`pingreq:no:${key}`).setLabel("Say no").setStyle(ButtonStyle.Secondary),
        ),
      ],
      allowedMentions: { parse: [] },
    });
    return "📨 Sent to staff for approval. You'll be told when it goes out.";
  }
  await channel.send({ content: `<@&${roleId}> ${text}\n-# Ping from <@${member.id}>`, allowedMentions: { roles: [roleId] } });
  times[roleId] = Date.now();
  await writeState(guild.id, "pingRequests", times);
  return `✅ Pinged <@&${roleId}>.`;
}

export async function handlePingRequestButton(i: ButtonInteraction) {
  if (!i.inCachedGuild()) return;
  if (!i.memberPermissions.has(F.ManageMessages)) {
    await i.reply({ content: "Only staff can answer ping requests.", ephemeral: true });
    return;
  }
  const [, action, key] = i.customId.split(":");
  const req = await readState<{ roleId: string; text: string; channelId: string; userId: string } | null>(i.guildId, `pingReq:${key}`, null);
  if (!req) {
    await i.reply({ content: "This request was already answered.", ephemeral: true });
    return;
  }
  const { deleteState } = await import("../../lib/toolSettings");
  await deleteState(i.guildId, `pingReq:${key}`);
  const user = await i.client.users.fetch(req.userId).catch(() => null);
  if (action === "ok") {
    const ch = i.guild.channels.cache.get(req.channelId);
    if (ch && "send" in ch) await ch.send({ content: `<@&${req.roleId}> ${req.text}\n-# Ping from <@${req.userId}>`, allowedMentions: { roles: [req.roleId] } }).catch(() => null);
    const times = await readState<PingTimes>(i.guildId, "pingRequests", {});
    times[req.roleId] = Date.now();
    await writeState(i.guildId, "pingRequests", times);
    await user?.send(`✅ Your ping in **${i.guild.name}** was approved and sent.`).catch(() => null);
  } else await user?.send(`Your ping request in **${i.guild.name}** wasn't approved this time.`).catch(() => null);
  await i.update({ components: [], content: action === "ok" ? `✅ Sent by <@${i.user.id}>.` : `✋ Turned down by <@${i.user.id}>.`, allowedMentions: { parse: [] } });
}

// ---- Time-in-server roles ----

export async function runTimeRoles(client: Client) {
  for (const { guildId, value } of await guildsWith("timeRoles")) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild || !value.rules.length) continue;
    const members = await guild.members.fetch().catch(() => null);
    if (!members) continue;
    for (const rule of value.rules) {
      const role = guild.roles.cache.get(rule.roleId);
      if (!role?.editable) continue;
      let given = 0;
      for (const m of members.values()) {
        if (m.user.bot || m.roles.cache.has(role.id) || daysIn(m) < rule.days) continue;
        if (await m.roles.add(role, `${rule.days} days in the server`).then(() => true).catch(() => false)) given++;
        if (given >= 200) break; // the rest next hour
      }
    }
  }
}

// ---- Reports for /roles ----

export async function roleCleanupReport(guild: Guild) {
  await guild.members.fetch().catch(() => null);
  const roles = [...guild.roles.cache.values()].filter((r) => r.id !== guild.id && !r.managed);
  const empty = roles.filter((r) => r.members.size === 0);
  const key = (r: Role) => r.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/s$/, "");
  const byName = new Map<string, Role[]>();
  for (const r of roles) byName.set(key(r), [...(byName.get(key(r)) ?? []), r]);
  const twins: Role[][] = [...byName.values()].filter((g) => g.length > 1);
  // Same permissions and color with names like "Mod" / "Moderator".
  for (let a = 0; a < roles.length; a++)
    for (let b = a + 1; b < roles.length; b++) {
      const x = roles[a];
      const y = roles[b];
      if (x.permissions.bitfield === y.permissions.bitfield && x.color === y.color && x.permissions.bitfield !== 0n && (key(x).startsWith(key(y)) || key(y).startsWith(key(x))) && !twins.some((g) => g.includes(x) && g.includes(y))) twins.push([x, y]);
    }
  return { empty, twins: twins.slice(0, 10) };
}

const DANGER: [bigint, string][] = [
  [F.Administrator, "Administrator"],
  [F.ManageGuild, "Manage Server"],
  [F.ManageRoles, "Manage Roles"],
  [F.ManageChannels, "Manage Channels"],
  [F.BanMembers, "Ban"],
  [F.KickMembers, "Kick"],
  [F.ManageWebhooks, "Manage Webhooks"],
  [F.MentionEveryone, "Mention @everyone"],
  [F.ModerateMembers, "Timeout"],
];

export async function dangerReport(guild: Guild) {
  await guild.members.fetch().catch(() => null);
  return DANGER.map(([bit, name]) => {
    const roles = [...guild.roles.cache.values()].filter((r) => !r.managed && r.permissions.has(bit, false));
    const people = new Set<string>();
    for (const r of roles) for (const m of r.members.values()) if (!m.user.bot) people.add(m.id);
    if (bit !== F.Administrator) for (const r of guild.roles.cache.values()) if (r.permissions.has(F.Administrator) && !r.managed) for (const m of r.members.values()) if (!m.user.bot) people.add(m.id);
    return { name, roles, people: people.size };
  });
}

export function comparePermissions(a: Role, b: Role) {
  const names = (bits: bigint) =>
    Object.entries(F)
      .filter(([, v]) => (bits & v) === v && v !== 0n)
      .map(([k]) => k.replace(/([a-z])([A-Z])/g, "$1 $2"));
  const onlyA = names(a.permissions.bitfield & ~b.permissions.bitfield);
  const onlyB = names(b.permissions.bitfield & ~a.permissions.bitfield);
  return { onlyA, onlyB };
}

// ---- Drag-to-order (dashboard) ----

export function roleOrder(client: Client, guildId: string) {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return null;
  const top = guild.members.me?.roles.highest.position ?? 0;
  return [...guild.roles.cache.values()]
    .filter((r) => r.id !== guild.id)
    .sort((a, b) => b.position - a.position)
    .map((r) => ({ id: r.id, name: r.name, color: r.hexColor, members: r.members.size, managed: r.managed, movable: !r.managed && r.position < top }));
}

export async function saveRoleOrder(client: Client, guildId: string, ids: string[]) {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return { ok: false, error: "The bot is restarting. Try again in a minute." };
  const top = guild.members.me?.roles.highest.position ?? 0;
  const movable = [...guild.roles.cache.values()].filter((r) => r.id !== guild.id && !r.managed && r.position < top);
  const set = new Set(movable.map((r) => r.id));
  const wanted = ids.filter((id) => set.has(id));
  if (wanted.length !== movable.length) return { ok: false, error: "The role list changed. Reload the page and try again." };
  // The movable roles keep the same slots, in the new order (top first).
  const slots = movable.map((r) => r.position).sort((a, b) => b - a);
  const ok = await guild.roles
    .setPositions(wanted.map((id, n) => ({ role: id, position: slots[n] })))
    .then(() => true)
    .catch((e: Error) => e.message);
  return ok === true ? { ok: true } : { ok: false, error: `Discord said no: ${ok}` };
}

// ---- Jobs ----

let started = false;
export function startRoleToolJobs(client: Client) {
  if (started) return;
  started = true;
  cron.schedule("7 * * * *", () => {
    if (!isLeader()) return;
    void runTimeRoles(client).catch((e) => logError("bot", e));
  });
}

import cron from "node-cron";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  OverwriteType,
  PermissionFlagsBits as F,
  type ButtonInteraction,
  type Client,
  type Guild,
  type GuildMember,
  type VoiceBasedChannel,
  type VoiceState,
} from "discord.js";
import { logError } from "@spartacus/db";
import { inWindow, localClock, voteKickPasses } from "@spartacus/shared";
import { guildsWith, readState, tool, writeState } from "../../lib/toolSettings";
import { isLeader } from "../../lib/leader";
import { prisma } from "../../lib/prisma";

// Voice tools: join log in each voice channel's chat, AFK auto-move, the
// in-voice role, open hours, the talk queue, vote kick and voice status.

const isVoice = (c: { type: ChannelType } | null | undefined): c is VoiceBasedChannel => !!c && (c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice);
const people = (ch: VoiceBasedChannel) => ch.members.filter((m) => !m.user.bot);
const shortTime = (tz: string) => new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });

// ---- Join log in the voice channel's own chat ----

async function postJoinLog(member: GuildMember, ch: VoiceBasedChannel, joined: boolean) {
  const cfg = await tool(member.guild.id, "voiceJoinLog");
  if (!cfg.enabled || (!joined && !cfg.showLeaves)) return;
  if (cfg.channelIds.length && !cfg.channelIds.includes(ch.id)) return;
  if (ch.type !== ChannelType.GuildVoice || !ch.permissionsFor(member.guild.members.me!)?.has(F.SendMessages)) return;
  const { timeZone } = await tool(member.guild.id, "serverClock");
  const count = people(ch).size;
  const limit = ch.userLimit ? `/${ch.userLimit}` : "";
  await ch
    .send({ content: `${joined ? "→" : "←"} **${member.displayName.replace(/[*_~`|]/g, "")}** ${joined ? "joined" : "left"} (${count}${limit}) · ${shortTime(timeZone)}`, allowedMentions: { parse: [] } })
    .catch(() => null);
}

// ---- In-voice role ----

async function syncVoiceRole(member: GuildMember, inChannel: VoiceBasedChannel | null) {
  const cfg = await tool(member.guild.id, "inVoiceRole");
  if (!cfg.enabled || !cfg.roleId || member.user.bot) return;
  const role = member.guild.roles.cache.get(cfg.roleId);
  if (!role || !role.editable) return;
  const counts = !!inChannel && inChannel.id !== member.guild.afkChannelId && (!cfg.channelIds.length || cfg.channelIds.includes(inChannel.id));
  if (counts && !member.roles.cache.has(role.id)) await member.roles.add(role, "In voice").catch(() => null);
  if (!counts && member.roles.cache.has(role.id)) await member.roles.remove(role, "Left voice").catch(() => null);
}

// Members who still have the role but left voice while the bot was offline.
export async function cleanVoiceRoles(client: Client) {
  for (const { guildId, value } of await guildsWith("inVoiceRole")) {
    const guild = client.guilds.cache.get(guildId);
    const role = value.roleId ? guild?.roles.cache.get(value.roleId) : null;
    if (!guild || !role?.editable) continue;
    for (const m of role.members.values()) await syncVoiceRole(m, m.voice.channel);
  }
}

// ---- AFK auto-move ----

const idleSince = new Map<string, number>(); // guild:member → when they went muted + deafened

export async function onVoiceTools(oldState: VoiceState, state: VoiceState) {
  const member = state.member ?? oldState.member;
  if (!member || member.user.bot || !isLeader()) return;
  const before = oldState.channel;
  const after = state.channel;
  if (before?.id !== after?.id) {
    if (before && isVoice(before)) await postJoinLog(member, before, false);
    if (after && isVoice(after)) await postJoinLog(member, after, true);
    await syncVoiceRole(member, after);
  }
  const key = `${member.guild.id}:${member.id}`;
  if (after && (state.selfDeaf || state.serverDeaf)) {
    if (!idleSince.has(key) || before?.id !== after.id) idleSince.set(key, Date.now());
  } else idleSince.delete(key);
}

export async function runAfkMove(client: Client) {
  for (const { guildId, value } of await guildsWith("afkMove")) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    const afk = guild.channels.cache.get(value.afkChannelId ?? guild.afkChannelId ?? "");
    if (!isVoice(afk)) continue;
    for (const [key, since] of idleSince) {
      if (!key.startsWith(`${guildId}:`) || Date.now() - since < value.minutes * 60_000) continue;
      const member = guild.members.cache.get(key.split(":")[1]);
      const ch = member?.voice.channel;
      if (!member || !ch || ch.id === afk.id) {
        idleSince.delete(key);
        continue;
      }
      if (!(member.voice.selfMute || member.voice.serverMute) || !(member.voice.selfDeaf || member.voice.serverDeaf)) continue;
      if (value.onlyAlone && people(ch).size > 1) continue;
      await member.voice.setChannel(afk, `AFK: muted and deafened for ${value.minutes} minutes`).catch(() => null);
      idleSince.delete(key);
    }
  }
}

// ---- Open hours ----

type HoursState = Record<string, { closed: boolean; had: { allow: boolean; deny: boolean; existed: boolean } }>;

export async function runVoiceHours(client: Client) {
  for (const { guildId, value } of await guildsWith("voiceHours")) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    const { timeZone } = await tool(guildId, "serverClock");
    const clock = localClock(new Date(), timeZone);
    const state = await readState<HoursState>(guildId, "voiceHours", {});
    let changed = false;
    const ruled = new Set(value.rules.map((r) => r.channelId));
    for (const r of value.rules) {
      const ch = guild.channels.cache.get(r.channelId);
      if (!isVoice(ch) || !ch.manageable) continue;
      const open = inWindow(clock, r.start, r.end, r.days);
      const s = state[ch.id];
      if (!open && !s?.closed) {
        const o = ch.permissionOverwrites.cache.get(guild.id);
        state[ch.id] = { closed: true, had: { allow: !!o?.allow.has(F.Connect), deny: !!o?.deny.has(F.Connect), existed: !!o } };
        await ch.permissionOverwrites.edit(guild.id, { Connect: false }, { reason: "Voice open hours: closed", type: OverwriteType.Role }).catch(() => null);
        if (r.clearAtClose) for (const m of people(ch).values()) await m.voice.disconnect("Voice channel closed for the day").catch(() => null);
        changed = true;
      } else if (open && s?.closed) {
        await reopen(guild, ch, s);
        delete state[ch.id];
        changed = true;
      }
    }
    // A channel taken off the list is opened again.
    for (const [channelId, s] of Object.entries(state)) {
      if (ruled.has(channelId)) continue;
      const ch = guild.channels.cache.get(channelId);
      if (isVoice(ch) && s.closed) await reopen(guild, ch, s);
      delete state[channelId];
      changed = true;
    }
    if (changed) await writeState(guildId, "voiceHours", state);
  }
}

async function reopen(guild: Guild, ch: VoiceBasedChannel, s: HoursState[string]) {
  const was = s.had.allow ? true : s.had.deny ? false : null;
  await ch.permissionOverwrites.edit(guild.id, { Connect: was }, { reason: "Voice open hours: open", type: OverwriteType.Role }).catch(() => null);
}

// ---- Voice channel status ----

export async function setVoiceStatus(client: Client, channelId: string, status: string) {
  await client.rest.put(`/channels/${channelId}/voice-status`, { body: { status: status.slice(0, 500) } });
}

// ---- Talk queue ----

interface Queue {
  channelId: string; // the voice or stage channel
  hostId: string;
  line: string[];
  speaking: string | null;
}

const queueKey = (messageId: string) => `talkQueue:${messageId}`;

export function queueView(q: Queue) {
  const embed = new EmbedBuilder()
    .setColor(0xf97316)
    .setTitle("✋ Talk queue")
    .setDescription(
      [`Voice: <#${q.channelId}> · Host: <@${q.hostId}>`, q.speaking ? `🎤 **Speaking now:** <@${q.speaking}>` : "🎤 Nobody speaking yet.", "", q.line.length ? q.line.map((id, i) => `${i + 1}. <@${id}>`).join("\n") : "*Nobody in line. Tap Raise hand.*"].join("\n"),
    );
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("vq:join").setLabel("Raise hand").setEmoji("✋").setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId("vq:leave").setLabel("Lower hand").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId("vq:next").setLabel("Next speaker").setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId("vq:clear").setLabel("Clear").setStyle(ButtonStyle.Danger),
  );
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] as [] } };
}

export async function saveQueue(guildId: string, messageId: string, q: Queue) {
  await writeState(guildId, queueKey(messageId), q);
}

export async function handleQueueButton(i: ButtonInteraction) {
  if (!i.inCachedGuild()) return;
  const q = await readState<Queue | null>(i.guildId, queueKey(i.message.id), null);
  if (!q) {
    await i.reply({ content: "This queue has ended. Start a new one with /voice queue.", ephemeral: true });
    return;
  }
  const action = i.customId.split(":")[1];
  const isHost = i.user.id === q.hostId || i.memberPermissions.has(F.MuteMembers) || i.memberPermissions.has(F.ManageChannels);
  if (action === "join") {
    if (i.member.voice.channelId !== q.channelId) {
      await i.reply({ content: `Join <#${q.channelId}> first.`, ephemeral: true });
      return;
    }
    if (q.line.includes(i.user.id) || q.speaking === i.user.id) {
      await i.reply({ content: `You're already #${q.line.indexOf(i.user.id) + 1} in line.`, ephemeral: true });
      return;
    }
    q.line.push(i.user.id);
  } else if (action === "leave") {
    q.line = q.line.filter((id) => id !== i.user.id);
  } else {
    if (!isHost) {
      await i.reply({ content: "Only the host or staff can do that.", ephemeral: true });
      return;
    }
    const ch = i.guild.channels.cache.get(q.channelId);
    if (action === "clear") {
      q.line = [];
      q.speaking = null;
    } else {
      // Next: the last speaker goes back to listening on a stage.
      if (q.speaking && ch?.type === ChannelType.GuildStageVoice) await i.guild.members.cache.get(q.speaking)?.voice.setSuppressed(true).catch(() => null);
      q.speaking = q.line.shift() ?? null;
      const next = q.speaking ? i.guild.members.cache.get(q.speaking) : null;
      if (next?.voice.channelId === q.channelId) {
        if (ch?.type === ChannelType.GuildStageVoice) await next.voice.setSuppressed(false).catch(() => null);
        else if (next.voice.serverMute) await next.voice.setMute(false, "Talk queue: their turn").catch(() => null);
      }
    }
  }
  await saveQueue(i.guildId, i.message.id, q);
  await i.update(queueView(q));
  if (action === "next" && q.speaking) await i.followUp({ content: `🎤 <@${q.speaking}>, you're up!`, allowedMentions: { users: [q.speaking] } }).catch(() => null);
}

// ---- Vote kick ----

interface Vote {
  channelId: string;
  targetId: string;
  startedBy: string;
  yes: string[];
  no: string[];
  until: number;
}
const votes = new Map<string, Vote>(); // message id → vote

export async function startVoteKick(member: GuildMember, target: GuildMember): Promise<{ error?: string; view?: ReturnType<typeof voteView> }> {
  const cfg = await tool(member.guild.id, "voteKick");
  if (!cfg.enabled) return { error: "Vote kick is switched off in this server." };
  const ch = member.voice.channel;
  if (!ch) return { error: "Join the voice channel first." };
  if (target.voice.channelId !== ch.id) return { error: `${target.displayName} isn't in your voice channel.` };
  if (target.id === member.id || target.user.bot) return { error: "You can't vote on that person." };
  if (target.permissions.has(F.MoveMembers) || target.permissions.has(F.ModerateMembers)) return { error: "Staff can't be voted out." };
  if (cfg.onlyTempChannels && !(await prisma.tempChannelInstance.findFirst({ where: { channelId: ch.id } }))) return { error: "Vote kick only works in squad (temp) voice channels here." };
  const others = people(ch).size - 1;
  if (others < 2) return { error: "There need to be at least 2 other people in the channel to vote." };
  const vote: Vote = { channelId: ch.id, targetId: target.id, startedBy: member.id, yes: [member.id], no: [], until: Date.now() + 120_000 };
  return { view: voteView(vote, others, cfg.minVoters) };
}

export function rememberVote(messageId: string, v: Vote) {
  votes.set(messageId, v);
  if (votes.size > 200) votes.delete(votes.keys().next().value!);
}

export function voteView(v: Vote, others: number, minVoters: number, result?: string) {
  const { need } = voteKickPasses(v.yes.length, v.no.length, others, minVoters);
  const embed = new EmbedBuilder()
    .setColor(result ? 0x95a5a6 : 0xe74c3c)
    .setTitle("🗳️ Vote to remove from this channel")
    .setDescription(`<@${v.startedBy}> wants <@${v.targetId}> out of <#${v.channelId}>.\n**Yes:** ${v.yes.length} · **No:** ${v.no.length} · needs ${need} yes\n${result ?? `Ends <t:${Math.floor(v.until / 1000)}:R>. Only people in the channel can vote.`}`);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId("vk:yes").setLabel("Yes, remove").setStyle(ButtonStyle.Danger).setDisabled(!!result),
    new ButtonBuilder().setCustomId("vk:no").setLabel("No, keep").setStyle(ButtonStyle.Secondary).setDisabled(!!result),
  );
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] as [] }, vote: v };
}

export async function handleVoteKickButton(i: ButtonInteraction) {
  if (!i.inCachedGuild()) return;
  const v = votes.get(i.message.id);
  const cfg = await tool(i.guildId, "voteKick");
  if (!v || Date.now() > v.until) {
    await i.reply({ content: "This vote has ended.", ephemeral: true });
    return;
  }
  if (i.member.voice.channelId !== v.channelId) {
    await i.reply({ content: "Only people in the voice channel can vote.", ephemeral: true });
    return;
  }
  if (i.user.id === v.targetId) {
    await i.reply({ content: "You can't vote on yourself.", ephemeral: true });
    return;
  }
  const yes = i.customId === "vk:yes";
  v.yes = v.yes.filter((x) => x !== i.user.id);
  v.no = v.no.filter((x) => x !== i.user.id);
  (yes ? v.yes : v.no).push(i.user.id);
  const ch = i.guild.channels.cache.get(v.channelId);
  const others = isVoice(ch) ? people(ch).filter((m) => m.id !== v.targetId).size : 0;
  const { passed } = voteKickPasses(v.yes.length, v.no.length, others, cfg.minVoters);
  if (!passed) {
    const { vote: _v, ...view } = voteView(v, others, cfg.minVoters);
    await i.update(view);
    return;
  }
  votes.delete(i.message.id);
  const target = i.guild.members.cache.get(v.targetId);
  if (target?.voice.channelId === v.channelId) await target.voice.disconnect("Voted out by the channel").catch(() => null);
  if (isVoice(ch) && cfg.blockMinutes > 0 && ch.manageable) {
    await ch.permissionOverwrites.edit(v.targetId, { Connect: false }, { reason: "Voted out of the channel", type: OverwriteType.Member }).catch(() => null);
    const blocks = await readState<Block[]>(i.guildId, "voteKickBlocks", []);
    blocks.push({ channelId: ch.id, userId: v.targetId, until: Date.now() + cfg.blockMinutes * 60_000 });
    await writeState(i.guildId, "voteKickBlocks", blocks.slice(-200));
  }
  const { vote: _v, ...view } = voteView(v, others, cfg.minVoters, `✅ Passed. <@${v.targetId}> was removed${cfg.blockMinutes ? ` and can't rejoin for ${cfg.blockMinutes} minutes` : ""}.`);
  await i.update(view);
}

type Block = { channelId: string; userId: string; until: number };

export async function liftVoteKickBlocks(client: Client) {
  const rows = await prisma.toolSetting.findMany({ where: { key: "state:voteKickBlocks" } });
  for (const row of rows) {
    const guild = client.guilds.cache.get(row.guildId);
    const blocks = Array.isArray(row.value) ? (row.value as unknown as Block[]) : [];
    if (!guild || !blocks.length) continue;
    const due = blocks.filter((b) => b.until <= Date.now());
    if (!due.length) continue;
    for (const b of due) {
      const ch = guild.channels.cache.get(b.channelId);
      if (isVoice(ch)) await ch.permissionOverwrites.delete(b.userId, "Vote kick block ended").catch(() => null);
    }
    await writeState(guild.id, "voteKickBlocks", blocks.filter((b) => b.until > Date.now()));
  }
}

// ---- Jobs ----

let started = false;
export function startVoiceToolJobs(client: Client) {
  if (started) return;
  started = true;
  cron.schedule("* * * * *", () => {
    if (!isLeader()) return;
    void runAfkMove(client).catch((e) => logError("bot", e));
    void runVoiceHours(client).catch((e) => logError("bot", e));
  });
  cron.schedule("*/5 * * * *", () => {
    if (!isLeader()) return;
    void liftVoteKickBlocks(client).catch((e) => logError("bot", e));
  });
  setTimeout(() => void cleanVoiceRoles(client).catch(() => null), 60_000).unref?.();
}

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  OverwriteType,
  PermissionFlagsBits,
  type ButtonInteraction,
  type Guild,
  type GuildBasedChannel,
  type MessageActionRowComponentBuilder,
  type NonThreadGuildBasedChannel,
} from "discord.js";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { withLock } from "../../lib/lock";
import { isSendableChannel } from "../../lib/channels";
import { postLog } from "../logging/logSink";

// Lockdown: members can't post anywhere (or in picked channels) while staff
// still can. What every channel's rules were is saved first, so Unlock puts
// back exactly what was there, not a guess.
// Saved in StreamDeckState under "lockdown" (the Stream Deck's Raid button
// uses the same lockdown). Button id: lockdown:end.

const F = PermissionFlagsBits;
// What members lose during a lockdown.
export const LOCK_BITS = F.SendMessages | F.SendMessagesInThreads | F.CreatePublicThreads | F.CreatePrivateThreads;
// What staff (and Spartacus) are given so they can still talk.
const STAFF_BITS = F.SendMessages | F.SendMessagesInThreads;
const STAFF_PERMS = F.ManageGuild | F.ManageMessages | F.ModerateMembers | F.KickMembers | F.BanMembers;
const KEY = "lockdown";

const LOCKABLE = new Set<ChannelType>([
  ChannelType.GuildText,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildForum,
  ChannelType.GuildMedia,
  ChannelType.GuildVoice,
  ChannelType.GuildStageVoice,
]);

interface SavedRule {
  id: string;
  type: number;
  had: boolean; // the rule existed before
  a: string; // its allow and deny of LOCK_BITS before
  d: string;
}

export interface LockdownState {
  on: true;
  by: string;
  reason: string;
  at: string;
  scope: "server" | "channels";
  channels: Record<string, SavedRule[]>;
  pausedInvites: boolean; // we paused them, so unlocking turns them back on
  notices: { channelId: string; messageId: string }[];
  failed?: number;
}

// ---- State ----

export async function lockdownState(guildId: string): Promise<LockdownState | null> {
  const row = await prisma.streamDeckState.findUnique({ where: { guildId_key: { guildId, key: KEY } } });
  const v = row?.value as (Partial<LockdownState> & { pre?: string[] }) | undefined;
  if (!v?.on) return null;
  // Older Stream Deck lockdowns only saved which channels were locked before.
  return { by: "", reason: "", at: new Date().toISOString(), scope: "server", channels: {}, pausedInvites: true, notices: [], ...v, on: true } as LockdownState & { pre?: string[] };
}

async function saveState(guildId: string, value: LockdownState | null) {
  if (!value) return prisma.streamDeckState.deleteMany({ where: { guildId, key: KEY } });
  return prisma.streamDeckState.upsert({ where: { guildId_key: { guildId, key: KEY } }, create: { guildId, key: KEY, value: value as object }, update: { value: value as object } });
}

// While a lockdown is changing channels, the audit log would post one
// "permissions changed" log per channel. Those are skipped for a bit.
const busyUntil = new Map<string, number>();
export function lockdownBusy(guildId: string) {
  return (busyUntil.get(guildId) ?? 0) > Date.now();
}
const markBusy = (guildId: string, ms = 60_000) => busyUntil.set(guildId, Date.now() + ms);

// ---- Locking one channel ----

type Rule = { id: string; type: OverwriteType; allow: bigint; deny: bigint };

export function staffRoleIds(guild: Guild) {
  const ids = [...guild.roles.cache.values()]
    .filter((r) => r.id !== guild.id && !r.managed && !r.permissions.has(F.Administrator) && (r.permissions.bitfield & STAFF_PERMS) !== 0n)
    .map((r) => r.id);
  const botRole = guild.members.me?.roles.botRole;
  if (botRole && !botRole.permissions.has(F.Administrator)) ids.push(botRole.id);
  return new Set(ids);
}

export function planLock(rules: Rule[], everyoneId: string, staff: Set<string>) {
  const next = rules.map((r) => ({ ...r }));
  const saved: SavedRule[] = [];
  const touch = (id: string, type: OverwriteType, change: (r: Rule) => void) => {
    let r = next.find((x) => x.id === id);
    const had = !!r;
    if (!r) {
      r = { id, type, allow: 0n, deny: 0n };
      next.push(r);
    }
    saved.push({ id, type, had, a: String(r.allow & LOCK_BITS), d: String(r.deny & LOCK_BITS) });
    change(r);
  };
  touch(everyoneId, OverwriteType.Role, (r) => {
    r.allow &= ~LOCK_BITS;
    r.deny |= LOCK_BITS;
  });
  // A role's own "allow" would beat the @everyone lock, so those are taken off too.
  for (const r of rules) {
    if (r.type !== OverwriteType.Role || r.id === everyoneId || staff.has(r.id) || !(r.allow & LOCK_BITS)) continue;
    touch(r.id, r.type, (x) => {
      x.allow &= ~LOCK_BITS;
    });
  }
  for (const id of staff) {
    touch(id, OverwriteType.Role, (r) => {
      r.allow |= STAFF_BITS;
      r.deny &= ~STAFF_BITS;
    });
  }
  return { next, saved };
}

export function planUnlock(rules: Rule[], saved: SavedRule[]) {
  const next = rules.map((r) => ({ ...r }));
  for (const s of saved) {
    let r = next.find((x) => x.id === s.id);
    if (!r) {
      r = { id: s.id, type: s.type as OverwriteType, allow: 0n, deny: 0n };
      next.push(r);
    }
    r.allow = (r.allow & ~LOCK_BITS) | BigInt(s.a);
    r.deny = (r.deny & ~LOCK_BITS) | BigInt(s.d);
  }
  // Rules the lockdown added that are empty again are removed.
  return next.filter((r) => r.allow !== 0n || r.deny !== 0n || saved.find((s) => s.id === r.id)?.had !== false);
}

const rulesOf = (ch: NonThreadGuildBasedChannel): Rule[] =>
  [...ch.permissionOverwrites.cache.values()].map((o) => ({ id: o.id, type: o.type, allow: o.allow.bitfield, deny: o.deny.bitfield }));

function lockable(ch: GuildBasedChannel | undefined | null): ch is NonThreadGuildBasedChannel {
  return !!ch && LOCKABLE.has(ch.type) && "permissionOverwrites" in ch && (ch as NonThreadGuildBasedChannel).manageable;
}

// ---- Start / end ----

export interface StartOptions {
  byUserId: string; // "" = Spartacus on its own (anti-raid)
  reason?: string;
  channelIds?: string[]; // empty = every channel
  pauseInvites?: boolean;
  noticeChannelId?: string | null; // where to tell members (server lockdowns)
}

export interface LockResult {
  ok: boolean;
  message: string;
}

function noticeEmbed(reason: string, byUserId: string, count: number, invites: boolean) {
  return new EmbedBuilder()
    .setColor(0xf23f43)
    .setTitle("🔒 Chat is locked by staff")
    .setDescription(
      [
        reason || "Staff are dealing with a problem. Chat is paused for a few minutes, hang tight.",
        "",
        `-# ${byUserId ? `Locked by <@${byUserId}>` : "Locked by Spartacus (raid detected)"} · ${count} channel${count === 1 ? "" : "s"}${invites ? " · invites paused" : ""}`,
      ].join("\n"),
    )
    .setTimestamp();
}

const unlockRow = () =>
  new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId("lockdown:end").setLabel("Unlock").setEmoji("🔓").setStyle(ButtonStyle.Success));

function defaultNoticeChannel(guild: Guild) {
  const everyone = guild.roles.everyone;
  if (guild.systemChannel) return guild.systemChannel.id;
  const first = [...guild.channels.cache.values()]
    .filter((c) => c.type === ChannelType.GuildText && c.permissionsFor(everyone)?.has(F.ViewChannel))
    .sort((a, b) => (a as NonThreadGuildBasedChannel).rawPosition - (b as NonThreadGuildBasedChannel).rawPosition)[0];
  return first?.id ?? null;
}

export async function startLockdown(guild: Guild, o: StartOptions): Promise<LockResult> {
  return withLock(`lockdown:${guild.id}`, async () => {
    if (await lockdownState(guild.id)) return { ok: false, message: "The server is already locked. Unlock it first." };
    const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null));
    if (!me?.permissions.has(F.ManageRoles) || !me.permissions.has(F.ManageChannels)) {
      return { ok: false, message: "Spartacus needs **Manage Channels** and **Manage Roles** to lock channels." };
    }
    const picked = (o.channelIds ?? []).filter(Boolean);
    const scope: LockdownState["scope"] = picked.length ? "channels" : "server";
    const targets = (picked.length ? picked.map((id) => guild.channels.cache.get(id)) : [...guild.channels.cache.values()]).filter(lockable);
    if (!targets.length) return { ok: false, message: "There's no channel Spartacus can lock. Check its role can manage those channels." };

    const staff = staffRoleIds(guild);
    const state: LockdownState = { on: true, by: o.byUserId, reason: (o.reason ?? "").slice(0, 500), at: new Date().toISOString(), scope, channels: {}, pausedInvites: false, notices: [] };
    // Saved before anything changes, so a crash halfway can still be undone.
    await saveState(guild.id, state);
    markBusy(guild.id, 120_000);
    let failed = 0;
    for (const ch of targets) {
      const { next, saved } = planLock(rulesOf(ch), guild.id, staff);
      const ok = await ch.permissionOverwrites.set(next, "Lockdown").catch(() => null);
      if (ok) state.channels[ch.id] = saved;
      else failed++;
      if (Object.keys(state.channels).length % 10 === 0) await saveState(guild.id, state);
    }
    state.failed = failed;
    if (!Object.keys(state.channels).length) {
      await saveState(guild.id, null);
      return { ok: false, message: "Discord wouldn't let Spartacus change any channel. Check its role has Manage Channels and Manage Roles and sits above your member roles." };
    }

    const wasPaused = guild.features.includes("INVITES_DISABLED");
    if (o.pauseInvites && !wasPaused && (await guild.disableInvites(true).catch(() => null))) state.pausedInvites = true;

    const count = Object.keys(state.channels).length;
    const noticeIds = scope === "channels" ? Object.keys(state.channels).slice(0, 10) : [o.noticeChannelId || defaultNoticeChannel(guild)].filter((x): x is string => !!x);
    for (const id of noticeIds) {
      const ch = guild.channels.cache.get(id) ?? null;
      if (!isSendableChannel(ch)) continue;
      const msg = await ch.send({ embeds: [noticeEmbed(state.reason, o.byUserId, count, state.pausedInvites)], components: [unlockRow()], allowedMentions: { parse: [] } }).catch(() => null);
      if (msg) state.notices.push({ channelId: id, messageId: msg.id });
    }
    await saveState(guild.id, state);
    markBusy(guild.id, 30_000);

    await postLog(
      guild.client,
      guild.id,
      "logChannelUpdated",
      new EmbedBuilder()
        .setColor(0xef4444)
        .setDescription(
          [
            `**🔒 Lockdown started**`,
            `By ${o.byUserId ? `<@${o.byUserId}>` : "Spartacus (raid detected)"}`,
            state.reason ? `**Reason:** ${state.reason}` : "",
            "",
            `**Channels locked:** ${scope === "server" ? `all ${count}` : Object.keys(state.channels).map((id) => `<#${id}>`).join(", ")}`,
            state.pausedInvites ? "**Invites:** paused" : "",
            failed ? `⚠️ Couldn't lock ${failed} channel${failed === 1 ? "" : "s"} (Spartacus's role can't manage them).` : "",
          ]
            .filter((l) => l !== "")
            .join("\n"),
        ),
    ).catch(() => null);

    const parts = [
      `🔒 Locked ${scope === "server" ? "the server" : `${count} channel${count === 1 ? "" : "s"}`}. Members can't post${scope === "server" ? " anywhere" : " there"}; staff still can.`,
      state.pausedInvites ? "Invites are paused." : "",
      failed ? `⚠️ Couldn't lock ${failed} channel${failed === 1 ? "" : "s"}: Spartacus's role can't manage ${failed === 1 ? "it" : "them"}.` : "",
      "Use /lockdown end or the Unlock button to put everything back.",
    ].filter(Boolean);
    return { ok: true, message: parts.join("\n") };
  });
}

export async function endLockdown(guild: Guild, byUserId: string): Promise<LockResult> {
  return withLock(`lockdown:${guild.id}`, async () => {
    const st = (await lockdownState(guild.id)) as (LockdownState & { pre?: string[] }) | null;
    if (!st) return { ok: false, message: "The server isn't locked." };
    markBusy(guild.id, 120_000);
    let failed = 0;
    let count = 0;
    if (st.pre && !Object.keys(st.channels).length) {
      // An older Stream Deck lockdown: open what wasn't locked before it.
      for (const c of guild.channels.cache.values()) {
        if (!lockable(c) || st.pre.includes(c.id)) continue;
        if (await c.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: null }, { reason: "Lockdown lifted" }).catch(() => null)) count++;
      }
    } else {
      for (const [id, saved] of Object.entries(st.channels)) {
        const ch = guild.channels.cache.get(id);
        if (!lockable(ch)) continue; // deleted since
        const ok = await ch.permissionOverwrites.set(planUnlock(rulesOf(ch), saved), "Lockdown lifted").catch(() => null);
        if (ok) count++;
        else failed++;
      }
    }
    if (st.pausedInvites) await guild.disableInvites(false).catch(() => null);
    await saveState(guild.id, null);
    markBusy(guild.id, 30_000);

    const mins = Math.max(1, Math.round((Date.now() - new Date(st.at).getTime()) / 60_000));
    for (const n of st.notices) {
      const ch = guild.channels.cache.get(n.channelId) ?? null;
      if (!isSendableChannel(ch)) continue;
      const msg = await ch.messages.fetch(n.messageId).catch(() => null);
      await msg
        ?.edit({
          embeds: [new EmbedBuilder().setColor(0x23a55a).setTitle("🔓 Chat is open again").setDescription(`Thanks for waiting.\n\n-# Unlocked by <@${byUserId || guild.client.user.id}> after ${mins} min`).setTimestamp()],
          components: [],
          allowedMentions: { parse: [] },
        })
        .catch(() => null);
    }

    await postLog(
      guild.client,
      guild.id,
      "logChannelUpdated",
      new EmbedBuilder()
        .setColor(0x22c55e)
        .setDescription(
          [`**🔓 Lockdown ended**`, `By ${byUserId ? `<@${byUserId}>` : "Spartacus"}`, "", `**Channels put back:** ${count}`, `**Locked for:** ${mins} min`, st.pausedInvites ? "**Invites:** back on" : ""]
            .filter((l) => l !== "")
            .join("\n"),
        ),
    ).catch(() => null);

    return {
      ok: true,
      message: [`🔓 Unlocked. Put ${count} channel${count === 1 ? "" : "s"} back exactly how they were.`, st.pausedInvites ? "Invites are back on." : "", failed ? `⚠️ ${failed} couldn't be changed; check them by hand.` : ""].filter(Boolean).join("\n"),
    };
  });
}

export async function handleLockdownButton(i: ButtonInteraction) {
  if (!i.memberPermissions?.has(F.ManageChannels)) {
    await i.reply({ content: "🔒 Only staff with **Manage Channels** can unlock.", ephemeral: true });
    return;
  }
  await i.deferReply({ ephemeral: true });
  const r = await endLockdown(i.guild!, i.user.id).catch((err) => {
    logError("bot", err, i.guildId ?? undefined);
    return { ok: false, message: "Something went wrong unlocking. Try /lockdown end." };
  });
  await i.editReply({ content: r.message });
}

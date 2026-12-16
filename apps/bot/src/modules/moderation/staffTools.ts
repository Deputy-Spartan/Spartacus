import cron from "node-cron";
import { createHash } from "node:crypto";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Client,
  type Guild,
  type MessageActionRowComponentBuilder,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
  type User,
} from "discord.js";
import { INBOX_KINDS, STAFF_NOTE_MAX, cleanStaffTools, waitedFor, type InboxKind } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";
import { altFlags, pastNames } from "./memberFile";

// Staff Tools: /lookup (one card with everything about a member), /note
// (private staff notes) and the staff inbox (everything waiting on staff in
// one live post, with Claim so two staff don't take the same thing).
// Ids: stool:<cases|notes|tickets|addnote>:<userId>, modal stool:notemodal:<userId>,
// stool:delnote:<userId> (menu), stool:claim (menu), stool:refresh.

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
const ts = (d: Date | number, style = "R") => `<t:${Math.floor(new Date(d).getTime() / 1000)}:${style}>`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const short = (s: string | null | undefined, max: number) => {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

// ---- Lookup card ----

export async function lookupCard(guild: Guild, user: User) {
  const guildId = guild.id;
  const userId = user.id;
  const [member, joins, cases, notes, noteCount, tickets, openTickets, reportsOn, reportsBy, appeals, apps, xp, voice] = await Promise.all([
    guild.members.fetch(userId).catch(() => null),
    prisma.inviteJoin.findMany({ where: { guildId, memberId: userId }, orderBy: { joinedAt: "desc" }, take: 20 }),
    prisma.moderationCase.findMany({ where: { guildId, userId }, orderBy: { createdAt: "desc" }, take: 200 }),
    prisma.staffNote.findMany({ where: { guildId, userId }, orderBy: { createdAt: "desc" }, take: 3 }),
    prisma.staffNote.count({ where: { guildId, userId } }),
    prisma.ticket.count({ where: { guildId, userId } }),
    prisma.ticket.count({ where: { guildId, userId, status: { in: ["OPEN", "CLAIMED"] } } }),
    prisma.playerReport.count({ where: { guildId, reportedUserId: userId } }),
    prisma.playerReport.count({ where: { guildId, reporterId: userId } }),
    prisma.appeal.count({ where: { guildId, userId } }),
    prisma.application.count({ where: { guildId, userId } }),
    prisma.memberXp.findUnique({ where: { guildId_userId: { guildId, userId } } }),
    prisma.voiceActivity.findUnique({ where: { guildId_userId: { guildId, userId } } }),
  ]);

  const last = joins[0];
  const who = [
    `Account made ${ts(user.createdAt)}`,
    member?.joinedAt ? `Joined ${ts(member.joinedAt)}` : "**Not in the server now**",
    last?.inviterId ? `Invited by <@${last.inviterId}>${last.code ? ` (\`${last.code}\`)` : ""}` : last?.code ? `Joined with invite \`${last.code}\`` : "",
    joins.length > 1 ? `Joined ${joins.length} times` : "",
  ].filter(Boolean);
  const [oldNames, flags] = await Promise.all([
    pastNames(guildId, userId, [user.username, user.globalName ?? "", member?.nickname ?? ""].filter(Boolean)).catch(() => [] as string[]),
    altFlags(guild, user, member?.joinedAt ?? last?.joinedAt ?? null).catch(() => [] as string[]),
  ]);
  if (oldNames.length) who.push(`Past names: ${oldNames.slice(0, 8).map((n) => `\`${n.replace(/`/g, "")}\``).join(", ")}`);

  const byAction = new Map<string, number>();
  for (const c of cases) byAction.set(c.action, (byAction.get(c.action) ?? 0) + 1);
  const words: Record<string, string> = { WARN: "warning", MUTE: "mute", KICK: "kick", BAN: "ban", UNBAN: "unban", UNMUTE: "unmute" };
  const record = ["WARN", "MUTE", "KICK", "BAN"].filter((a) => byAction.get(a)).map((a) => plural(byAction.get(a)!, words[a]));
  const recent = cases.slice(0, 3).map((c) => `\`#${c.caseNumber}\` ${words[c.action] ?? c.action} · ${short(c.reason, 60) || "no reason"} · ${ts(c.createdAt)}`);

  const support = [
    tickets ? `🎫 ${plural(tickets, "ticket")}${openTickets ? ` (${openTickets} open)` : ""}` : "",
    reportsOn ? `🚩 Reported ${plural(reportsOn, "time")}` : "",
    reportsBy ? `📣 Filed ${plural(reportsBy, "report")}` : "",
    appeals ? `⚖️ ${plural(appeals, "appeal")}` : "",
    apps ? `📋 ${plural(apps, "application")}` : "",
  ].filter(Boolean);

  const mins = voice?.totalMinutes ?? 0;
  const activity = [
    xp ? `Level **${xp.level}** · ${xp.xp.toLocaleString("en-US")} XP${xp.prestige ? ` · Prestige ${xp.prestige}` : ""}` : "",
    mins ? `🔊 ${Math.floor(mins / 60)}h ${mins % 60}m in voice` : "",
    member?.voice.channelId ? `In voice now: <#${member.voice.channelId}>` : "",
    member?.communicationDisabledUntil && member.communicationDisabledUntil > new Date() ? `⏳ Timed out until ${ts(member.communicationDisabledUntil, "f")}` : "",
  ].filter(Boolean);

  const roles = member ? [...member.roles.cache.values()].filter((r) => r.id !== guildId).sort((a, b) => b.position - a.position) : [];

  const embed = new EmbedBuilder()
    .setColor(cases.length ? 0xe0a21b : 0x3b82c4)
    .setAuthor({ name: `🔎 ${member?.displayName ?? user.displayName} (@${user.username})`, iconURL: user.displayAvatarURL() })
    .setThumbnail(user.displayAvatarURL({ size: 128 }))
    .setDescription(`<@${userId}> · \`${userId}\``)
    .addFields(
      { name: "👤 Member", value: who.join("\n").slice(0, 1024) },
      ...(flags.length ? [{ name: "🚩 Possible alt", value: flags.map((f) => `• ${f}`).join("\n").slice(0, 1024) }] : []),
      { name: `⚠️ Record (${plural(cases.length, "case")})`, value: ([record.join(" · ") || "Clean: no cases", ...recent].join("\n") || "​").slice(0, 1024) },
    );
  if (support.length) embed.addFields({ name: "🗂️ Support", value: support.join("\n").slice(0, 1024), inline: true });
  if (activity.length) embed.addFields({ name: "📈 Activity", value: activity.join("\n").slice(0, 1024), inline: true });
  if (roles.length) embed.addFields({ name: `🎭 Roles (${roles.length})`, value: (roles.slice(0, 15).map((r) => `<@&${r.id}>`).join(" ") + (roles.length > 15 ? ` +${roles.length - 15}` : "")).slice(0, 1024) });
  embed.addFields({
    name: `📝 Staff notes (${noteCount})`,
    value: notes.length ? notes.map((n) => `${short(n.text, 120)}\n-# by <@${n.authorId}> ${ts(n.createdAt)}`).join("\n").slice(0, 1024) : "None yet. Tap Add note.",
  });
  embed.setFooter({ text: "Only you can see this" });

  const row: Row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`stool:cases:${userId}`).setLabel("Cases").setEmoji("📁").setStyle(ButtonStyle.Secondary).setDisabled(!cases.length),
    new ButtonBuilder().setCustomId(`stool:notes:${userId}`).setLabel("Notes").setEmoji("📝").setStyle(ButtonStyle.Secondary).setDisabled(!noteCount),
    new ButtonBuilder().setCustomId(`stool:tickets:${userId}`).setLabel("Tickets").setEmoji("🎫").setStyle(ButtonStyle.Secondary).setDisabled(!tickets),
    new ButtonBuilder().setCustomId(`stool:addnote:${userId}`).setLabel("Add note").setEmoji("➕").setStyle(ButtonStyle.Primary),
  );
  return { embeds: [embed], components: [row], allowedMentions: { parse: [] as [] } };
}

// ---- Notes ----

export async function addNote(guildId: string, userId: string, authorId: string, text: string) {
  return prisma.staffNote.create({ data: { guildId, userId, authorId, text: text.trim().slice(0, STAFF_NOTE_MAX) } });
}

export async function notesList(guildId: string, userId: string) {
  const notes = await prisma.staffNote.findMany({ where: { guildId, userId }, orderBy: { createdAt: "desc" }, take: 10 });
  const embed = new EmbedBuilder()
    .setColor(0x3b82c4)
    .setTitle("📝 Staff notes")
    .setDescription(
      notes.length
        ? [`On <@${userId}>`, "", ...notes.map((n, k) => `**${k + 1}.** ${short(n.text, 300)}\n-# by <@${n.authorId}> ${ts(n.createdAt)}`)].join("\n").slice(0, 4000)
        : `No notes on <@${userId}> yet.`,
    );
  const components: Row[] = [
    new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId(`stool:addnote:${userId}`).setLabel("Add note").setEmoji("➕").setStyle(ButtonStyle.Primary)),
  ];
  if (notes.length) {
    components.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`stool:delnote:${userId}`)
          .setPlaceholder("Delete a note…")
          .addOptions(notes.map((n, k) => ({ label: `${k + 1}. ${short(n.text, 90)}`, value: n.id }))),
      ),
    );
  }
  return { embeds: [embed], components, allowedMentions: { parse: [] as [] } };
}

const noteModal = (userId: string) =>
  new ModalBuilder()
    .setCustomId(`stool:notemodal:${userId}`)
    .setTitle("Add a staff note")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("text").setLabel("Note (only staff can see it)").setStyle(TextInputStyle.Paragraph).setMaxLength(STAFF_NOTE_MAX).setRequired(true),
      ),
    );

// ---- Lookup buttons ----

async function casesList(guildId: string, userId: string) {
  const cases = await prisma.moderationCase.findMany({ where: { guildId, userId }, orderBy: { createdAt: "desc" }, take: 15 });
  const embed = new EmbedBuilder()
    .setColor(0xe0a21b)
    .setTitle("📁 Cases")
    .setDescription([`On <@${userId}>`, "", ...cases.map((c) => `\`#${c.caseNumber}\` **${c.action}** · ${short(c.reason, 120) || "no reason"}\n-# by <@${c.moderatorId}> ${ts(c.createdAt)}`)].join("\n").slice(0, 4000));
  return { embeds: [embed], allowedMentions: { parse: [] as [] } };
}

async function ticketsList(guildId: string, userId: string) {
  const tickets = await prisma.ticket.findMany({ where: { guildId, userId }, orderBy: { createdAt: "desc" }, take: 10 });
  const embed = new EmbedBuilder()
    .setColor(0x3b82c4)
    .setTitle("🎫 Tickets")
    .setDescription(
      [`From <@${userId}>`, "", ...tickets.map((t) => `**#${t.ticketNumber}** · ${t.status === "CLOSED" ? `closed${t.closeReason ? `: ${short(t.closeReason, 80)}` : ""}` : `<#${t.channelId}> (${t.status.toLowerCase()})`} · ${ts(t.createdAt)}${t.transcriptUrl ? ` · [transcript](${t.transcriptUrl})` : ""}`)]
        .join("\n")
        .slice(0, 4000),
    );
  return { embeds: [embed], allowedMentions: { parse: [] as [] } };
}

const isStaff = (i: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction) => !!i.memberPermissions?.has(PermissionFlagsBits.ModerateMembers);

export async function handleStaffTool(i: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction) {
  const guildId = i.guildId!;
  const [, action, userId] = i.customId.split(":");
  if (!isStaff(i)) return void (await i.reply({ content: "🔒 Only staff (Timeout Members permission) can use this.", ephemeral: true }));

  if (action === "refresh" && i.isButton()) {
    await i.deferUpdate();
    await syncInbox(i.client, guildId, true);
    return;
  }
  if (action === "claim" && i.isStringSelectMenu()) return claim(i);
  if (action === "addnote" && i.isButton()) return void (await i.showModal(noteModal(userId)));
  if (action === "notemodal" && i.isModalSubmit()) {
    const text = i.fields.getTextInputValue("text").trim();
    if (!text) return void (await i.reply({ content: "The note was empty.", ephemeral: true }));
    await addNote(guildId, userId, i.user.id, text);
    return void (await i.reply({ ...(await notesList(guildId, userId)), content: "✅ Note saved.", ephemeral: true }));
  }
  if (action === "delnote" && i.isStringSelectMenu()) {
    const note = await prisma.staffNote.findFirst({ where: { id: i.values[0], guildId } });
    if (!note) return void (await i.update(await notesList(guildId, userId)));
    const admin = !!i.memberPermissions?.has(PermissionFlagsBits.ManageGuild);
    if (note.authorId !== i.user.id && !admin) return void (await i.reply({ content: "Only the person who wrote a note, or an admin, can delete it.", ephemeral: true }));
    await prisma.staffNote.delete({ where: { id: note.id } });
    return void (await i.update({ ...(await notesList(guildId, userId)), content: "🗑️ Note deleted." }));
  }
  if (!i.isButton()) return;
  if (action === "cases") return void (await i.reply({ ...(await casesList(guildId, userId)), ephemeral: true }));
  if (action === "notes") return void (await i.reply({ ...(await notesList(guildId, userId)), ephemeral: true }));
  if (action === "tickets") return void (await i.reply({ ...(await ticketsList(guildId, userId)), ephemeral: true }));
}

// ---- Staff inbox ----

interface InboxItem {
  kind: InboxKind;
  id: string;
  title: string;
  userId: string;
  where: string; // a channel mention or a link
  at: Date;
  claimedBy: string | null;
}

const KIND = Object.fromEntries(INBOX_KINDS.map((k) => [k.id, k])) as Record<InboxKind, (typeof INBOX_KINDS)[number]>;
const msgLink = (g: string, c: string | null | undefined, m: string | null | undefined) => (c && m ? `[open](https://discord.com/channels/${g}/${c}/${m})` : c ? `<#${c}>` : "");

export async function inboxItems(guildId: string, kinds: InboxKind[]): Promise<InboxItem[]> {
  const on = new Set(kinds);
  const none = Promise.resolve([] as never[]);
  const [tickets, reports, appeals, apps, modmail, support, appealSet, claims] = await Promise.all([
    on.has("ticket") ? prisma.ticket.findMany({ where: { guildId, status: { in: ["OPEN", "CLAIMED"] } }, take: 50 }) : none,
    on.has("report") ? prisma.playerReport.findMany({ where: { guildId, status: { in: ["OPEN", "REVIEWING"] } }, take: 50 }) : none,
    on.has("appeal") ? prisma.appeal.findMany({ where: { guildId, status: "PENDING" }, take: 50 }) : none,
    on.has("application") ? prisma.application.findMany({ where: { guildId, status: "PENDING" }, take: 50 }) : none,
    on.has("modmail") ? prisma.modmailThread.findMany({ where: { guildId, open: true }, take: 50 }) : none,
    on.has("support") ? prisma.supportTicket.findMany({ where: { guildId, status: { in: ["OPEN", "CLAIMED"] } }, take: 50 }) : none,
    prisma.appealSettings.findUnique({ where: { guildId } }),
    prisma.staffClaim.findMany({ where: { guildId } }),
  ]);
  const types = apps.length ? await prisma.applicationType.findMany({ where: { guildId }, select: { id: true, name: true, reviewChannelId: true } }) : [];
  const typeOf = new Map(types.map((t) => [t.id, t]));
  const claimOf = new Map(claims.map((c) => [`${c.kind}:${c.itemId}`, c.userId]));
  const items: InboxItem[] = [
    ...tickets.map((t) => ({ kind: "ticket" as const, id: t.id, title: `Ticket #${t.ticketNumber}`, userId: t.userId, where: `<#${t.channelId}>`, at: t.createdAt, claimedBy: t.claimedById })),
    ...reports.map((r) => ({ kind: "report" as const, id: r.id, title: `Report${r.reportNumber ? ` #${r.reportNumber}` : ""} on <@${r.reportedUserId}>`, userId: r.reporterId, where: r.channelId ? `<#${r.channelId}>` : "", at: r.createdAt, claimedBy: r.claimedById })),
    ...appeals.map((a) => ({ kind: "appeal" as const, id: a.id, title: "Appeal", userId: a.userId, where: msgLink(guildId, appealSet?.appealChannelId, a.messageId), at: a.createdAt, claimedBy: null })),
    ...apps.map((a) => {
      const t = a.typeId ? typeOf.get(a.typeId) : undefined;
      return { kind: "application" as const, id: a.id, title: `${t?.name ?? "Application"}`, userId: a.userId, where: msgLink(guildId, t?.reviewChannelId, a.reviewMessageId), at: a.createdAt, claimedBy: null };
    }),
    ...modmail.map((m) => ({ kind: "modmail" as const, id: m.id, title: m.subject ? `Modmail: ${short(m.subject, 40)}` : "Modmail", userId: m.userId, where: `<#${m.channelId}>`, at: m.createdAt, claimedBy: null })),
    ...support.map((s) => ({ kind: "support" as const, id: s.id, title: "Support chat", userId: s.userId, where: s.channelId ? `<#${s.channelId}>` : "", at: s.createdAt, claimedBy: s.claimedById })),
  ];
  for (const it of items) it.claimedBy = claimOf.get(`${it.kind}:${it.id}`) ?? it.claimedBy;
  // Claims on things that are done now aren't needed.
  const live = new Set(items.map((it) => `${it.kind}:${it.id}`));
  const stale = claims.filter((c) => !live.has(`${c.kind}:${c.itemId}`) && on.has(c.kind as InboxKind)).map((c) => c.id);
  if (stale.length) await prisma.staffClaim.deleteMany({ where: { id: { in: stale } } }).catch(() => null);
  return items.sort((a, b) => a.at.getTime() - b.at.getTime());
}

export function inboxMessage(items: InboxItem[], kinds: InboxKind[]) {
  const now = Date.now();
  const embed = new EmbedBuilder().setColor(items.length ? 0xf26a1b : 0x2e7d46).setTitle(`📥 Waiting on staff (${items.length})`);
  if (!items.length) embed.setDescription("All clear. Nothing is waiting on staff right now. ✅");
  else {
    const unclaimed = items.filter((it) => !it.claimedBy).length;
    const parts: string[] = [`${plural(unclaimed, "item")} not claimed yet · oldest waiting ${waitedFor(items[0].at, now)}`];
    for (const k of kinds) {
      const list = items.filter((it) => it.kind === k);
      if (!list.length) continue;
      parts.push("", `**${KIND[k].emoji} ${KIND[k].label} (${list.length})**`);
      for (const it of list.slice(0, 8)) {
        parts.push(`• ${it.title} · <@${it.userId}>${it.where ? ` · ${it.where}` : ""} · ${waitedFor(it.at, now)}${it.claimedBy ? ` · 🙋 <@${it.claimedBy}>` : ""}`);
      }
      if (list.length > 8) parts.push(`-# …and ${list.length - 8} more`);
    }
    let text = parts.join("\n");
    if (text.length > 4000) text = `${text.slice(0, 3990)}\n…`;
    embed.setDescription(text);
  }
  embed.setFooter({ text: "Updates every 2 minutes" }).setTimestamp(now);
  const components: Row[] = [];
  const pick = items.slice(0, 25);
  if (pick.length) {
    components.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId("stool:claim")
          .setPlaceholder("Claim or unclaim something…")
          .addOptions(
            pick.map((it) => ({
              label: short(`${it.title.replace(/<@\d+>/g, "member")} · ${waitedFor(it.at, now)}`, 100),
              description: it.claimedBy ? "Claimed" : "Not claimed yet",
              emoji: KIND[it.kind].emoji,
              value: `${it.kind}:${it.id}`,
            })),
          ),
      ),
    );
  }
  components.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId("stool:refresh").setLabel("Refresh").setEmoji("🔄").setStyle(ButtonStyle.Secondary)));
  return { embeds: [embed], components, allowedMentions: { parse: [] as [] } };
}

// What the inbox showed last, so it's only edited when something changed.
const lastInbox = new Map<string, string>();

// Posts the inbox, or updates the posted one. Returns a problem, or null.
export async function syncInbox(client: Client, guildId: string, force = false): Promise<string | null> {
  if (!(await isModuleEnabled(guildId, "STAFF_TOOLS"))) return "Turn on Staff Tools first.";
  const row = await prisma.staffToolsConfig.findUnique({ where: { guildId } });
  const s = cleanStaffTools((row ?? {}) as unknown as Record<string, unknown>);
  if (!s.inboxChannelId) return "Pick the staff channel for the inbox first.";
  const channel = await client.channels.fetch(s.inboxChannelId).catch(() => null);
  if (!isSendableChannel(channel)) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
  const items = await inboxItems(guildId, s.inboxKinds);
  const body = inboxMessage(items, s.inboxKinds);
  // Minutes go by without anything changing; the "waiting" times alone don't need an edit every time.
  const key = createHash("sha1").update(JSON.stringify(items.map((it) => [it.kind, it.id, it.claimedBy])) + s.inboxKinds.join()).digest("hex");
  const old = row?.inboxMessageId ? await channel.messages.fetch(row.inboxMessageId).catch(() => null) : null;
  const stale = old ? Date.now() - (old.editedTimestamp ?? old.createdTimestamp) > 15 * 60_000 : true;
  if (old && !force && lastInbox.get(guildId) === key && !stale) return null;
  if (old && (await old.edit(body).catch(() => null))) {
    lastInbox.set(guildId, key);
    return null;
  }
  const sent = await channel.send(body).catch((err) => {
    logError("bot", err, guildId);
    return null;
  });
  if (!sent) return "Discord refused the inbox. Check Spartacus can send messages and embeds there.";
  lastInbox.set(guildId, key);
  await prisma.staffToolsConfig.upsert({ where: { guildId }, create: { guildId, inboxMessageId: sent.id }, update: { inboxMessageId: sent.id } });
  return null;
}

async function claim(i: StringSelectMenuInteraction) {
  const guildId = i.guildId!;
  const [kind, itemId] = i.values[0].split(":");
  const s = cleanStaffTools(((await prisma.staffToolsConfig.findUnique({ where: { guildId } })) ?? {}) as unknown as Record<string, unknown>);
  const item = (await inboxItems(guildId, s.inboxKinds)).find((it) => it.kind === kind && it.id === itemId);
  if (!item) {
    await i.reply({ content: "That one's already done. The inbox is updating.", ephemeral: true });
    await syncInbox(i.client, guildId, true);
    return;
  }
  const mine = await prisma.staffClaim.findUnique({ where: { kind_itemId: { kind, itemId } } });
  let said: string;
  if (mine?.userId === i.user.id) {
    await prisma.staffClaim.delete({ where: { id: mine.id } });
    said = `↩️ You let go of **${item.title}**. Someone else can take it.`;
  } else if (item.claimedBy && item.claimedBy !== i.user.id) {
    said = `🙋 <@${item.claimedBy}> already has **${item.title}**.`;
  } else {
    await prisma.staffClaim.upsert({ where: { kind_itemId: { kind, itemId } }, create: { guildId, kind, itemId, userId: i.user.id }, update: { userId: i.user.id } });
    said = `🙋 **${item.title}** is yours.${item.where ? ` Go to ${item.where}.` : ""}`;
  }
  await i.reply({ content: said, ephemeral: true, allowedMentions: { parse: [] } });
  await syncInbox(i.client, guildId, true);
}

// Every 2 minutes: refresh posted inboxes.
export function startStaffInboxJob(client: Client) {
  cron.schedule("*/2 * * * *", async () => {
    const rows = await prisma.staffToolsConfig.findMany({ where: { inboxChannelId: { not: null }, inboxMessageId: { not: null } }, select: { guildId: true } }).catch(() => []);
    for (const r of rows) {
      if (!client.guilds.cache.has(r.guildId)) continue;
      await syncInbox(client, r.guildId).catch((err) => logError("bot", err, r.guildId));
    }
  });
}

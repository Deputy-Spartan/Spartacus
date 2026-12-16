import { createHash } from "node:crypto";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  GuildScheduledEventEntityType,
  GuildScheduledEventPrivacyLevel,
  ModalBuilder,
  PermissionFlagsBits as F,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Client,
  type Guild,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import cron from "node-cron";
import sharp from "sharp";
import { localClock, rankedWinner, tallyVotes, toMinutes, type RepeatPoll } from "@spartacus/shared";
import type { ButtonPoll, ButtonPollVote } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { guildsWith, readState, tool, writeState } from "../../lib/toolSettings";
import { isLeader } from "../../lib/leader";
import { addMessageAction } from "./messageTools";

type Poll = ButtonPoll & { votes: ButtonPollVote[] };
export interface OnWin {
  action: "event" | "voice" | "role";
  roleId?: string;
  eventAt?: string;
}

const voterKey = (p: { id: string; anonymous: boolean }, userId: string) => (p.anonymous ? createHash("sha256").update(`${p.id}:${userId}`).digest("hex").slice(0, 32) : userId);
const bar = (n: number, total: number) => {
  const filled = total ? Math.round((n / total) * 12) : 0;
  return "▰".repeat(filled) + "▱".repeat(12 - filled);
};
const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
const ORDINAL = ["1st", "2nd", "3rd"];

async function load(id: string) {
  return prisma.buttonPoll.findUnique({ where: { id }, include: { votes: true } });
}

function results(p: Poll) {
  const ballots = p.votes.map((v) => v.choices);
  const counts = p.kind === "ranked" ? tallyVotes(p.options.length, ballots.map((b) => b.slice(0, 1))) : tallyVotes(p.options.length, ballots);
  return { counts, total: p.votes.length };
}

export function renderPoll(p: Poll) {
  const { counts, total } = results(p);
  const showCounts = !p.anonymous || p.closed;
  const lines =
    p.phase === "suggest"
      ? p.options.length
        ? p.options.map((o, n) => `${n + 1}. ${o}`)
        : ["*No suggestions yet. Tap Suggest an option.*"]
      : p.options.map((o, n) => (showCounts ? `**${o}**\n${bar(counts[n], total)} ${counts[n]} (${pct(counts[n], total)}%)` : `• ${o}`));
  const notes: string[] = [];
  if (p.phase === "suggest" && p.suggestUntil) notes.push(`💡 Suggestions close <t:${Math.floor(p.suggestUntil.getTime() / 1000)}:R>, then voting opens.`);
  if (p.kind === "ranked") notes.push(p.kind === "ranked" && showCounts && !p.closed ? "🥇 Ranked vote. Bars show 1st choices; the winner is worked out fairly when it ends." : "🥇 Ranked vote: pick your 1st, 2nd and 3rd choice.");
  if (p.kind === "multi") notes.push("☑️ Pick as many as you like.");
  if (p.anonymous) notes.push(p.closed ? "🕶️ Anonymous: nobody can see who voted what." : `🕶️ Anonymous: votes stay hidden until it ends. **${total}** vote${total === 1 ? "" : "s"} so far.`);
  if (p.voterRoleIds.length) notes.push(`🔒 Only ${p.voterRoleIds.map((r) => `<@&${r}>`).join(", ")} can vote.`);
  if (!p.closed && p.endsAt && p.phase === "voting") notes.push(`⏰ Ends <t:${Math.floor(p.endsAt.getTime() / 1000)}:R>`);
  if (p.closed && p.outcome) notes.push(`🏁 ${p.outcome}`);

  const embed = new EmbedBuilder()
    .setColor(p.closed ? 0x64748b : 0xf97316)
    .setTitle(`${p.closed ? "🏁 " : "📊 "}${p.question}`.slice(0, 256))
    .setDescription(`${lines.join("\n")}\n\n${notes.join("\n")}`.slice(0, 4096))
    .setFooter({ text: p.closed ? `Closed · ${total} vote${total === 1 ? "" : "s"}` : `${total} vote${total === 1 ? "" : "s"}` });

  if (p.closed) return { embeds: [embed], components: [] };
  const rows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  if (p.phase === "suggest") {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`bp:sug:${p.id}`).setLabel("Suggest an option").setEmoji("💡").setStyle(ButtonStyle.Primary).setDisabled(p.options.length >= 10)));
  } else if (p.kind === "single") {
    for (let r = 0; r < p.options.length; r += 5) {
      rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(p.options.slice(r, r + 5).map((o, k) => new ButtonBuilder().setCustomId(`bp:v:${p.id}:${r + k}`).setLabel(o.slice(0, 80)).setStyle(ButtonStyle.Secondary))));
    }
  } else if (p.kind === "multi") {
    rows.push(
      new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId(`bp:m:${p.id}`)
          .setPlaceholder("Pick your choices")
          .setMinValues(1)
          .setMaxValues(p.options.length)
          .addOptions(p.options.map((o, n) => ({ label: o.slice(0, 100), value: String(n) }))),
      ),
    );
  } else {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`bp:rank:${p.id}`).setLabel("Rank your choices").setEmoji("🥇").setStyle(ButtonStyle.Primary)));
  }
  rows.push(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      ...(p.phase === "voting" ? [new ButtonBuilder().setCustomId(`bp:clear:${p.id}`).setLabel("Remove my vote").setStyle(ButtonStyle.Secondary)] : []),
      new ButtonBuilder().setCustomId(`bp:end:${p.id}`).setLabel(p.phase === "suggest" ? "Start voting now" : "End poll").setStyle(ButtonStyle.Danger),
    ),
  );
  return { embeds: [embed], components: rows };
}

async function refreshMessage(client: Client, p: Poll) {
  if (!p.messageId) return;
  const ch = client.channels.cache.get(p.channelId);
  if (!ch || !("messages" in ch)) return;
  const m = await ch.messages.fetch(p.messageId).catch(() => null);
  await m?.edit(renderPoll(p)).catch(() => null);
}

export interface NewPoll {
  guild: Guild;
  channelId: string;
  question: string;
  options: string[];
  kind: "single" | "multi" | "ranked";
  anonymous: boolean;
  voterRoleIds: string[];
  minutes: number | null;
  suggestMinutes: number | null;
  onWin: OnWin | null;
  createdBy: string;
}

export async function createPoll(o: NewPoll): Promise<{ error: string } | { url: string }> {
  const ch = o.guild.channels.cache.get(o.channelId);
  if (!ch || !("send" in ch)) return { error: "I can't post in that channel." };
  const suggesting = !!o.suggestMinutes;
  if (!suggesting && o.options.length < 2) return { error: "A poll needs at least 2 options." };
  const now = Date.now();
  const suggestUntil = suggesting ? new Date(now + o.suggestMinutes! * 60_000) : null;
  const row = await prisma.buttonPoll.create({
    data: {
      guildId: o.guild.id,
      channelId: o.channelId,
      question: o.question,
      options: o.options,
      kind: o.kind,
      anonymous: o.anonymous,
      voterRoleIds: o.voterRoleIds,
      phase: suggesting ? "suggest" : "voting",
      suggestUntil,
      endsAt: o.minutes ? new Date((suggestUntil?.getTime() ?? now) + o.minutes * 60_000) : null,
      onWin: (o.onWin ?? undefined) as object | undefined,
      createdBy: o.createdBy,
    },
    include: { votes: true },
  });
  const msg = await ch.send({ ...renderPoll(row), allowedMentions: { parse: [] } }).catch(() => null);
  if (!msg) {
    await prisma.buttonPoll.delete({ where: { id: row.id } }).catch(() => null);
    return { error: "I can't post in that channel." };
  }
  await prisma.buttonPoll.update({ where: { id: row.id }, data: { messageId: msg.id } });
  return { url: msg.url };
}

// ---- Voting ----

async function canVote(i: ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction, p: Poll): Promise<string | null> {
  if (p.closed) return "This poll has ended.";
  if (!i.inCachedGuild()) return "Use this in the server.";
  if (p.voterRoleIds.length && !p.voterRoleIds.some((r) => i.member.roles.cache.has(r))) return `Only ${p.voterRoleIds.map((r) => `<@&${r}>`).join(", ")} can vote in this one.`;
  return null;
}

async function saveVote(p: Poll, userId: string, choices: number[]) {
  const voter = voterKey(p, userId);
  await prisma.buttonPollVote.upsert({ where: { pollId_voter: { pollId: p.id, voter } }, create: { pollId: p.id, voter, choices }, update: { choices, at: new Date() } });
}

export async function handlePollComponent(i: ButtonInteraction | StringSelectMenuInteraction) {
  if (!i.inCachedGuild()) return;
  const [, act, id, extra] = i.customId.split(":");
  const p = await load(id);
  if (!p || p.guildId !== i.guildId) {
    await i.reply({ content: "This poll is gone.", ephemeral: true });
    return;
  }

  if (act === "end") {
    const staff = i.memberPermissions.has(F.ManageMessages) || i.user.id === p.createdBy;
    if (!staff) {
      await i.reply({ content: "Only the person who made it or staff can do that.", ephemeral: true });
      return;
    }
    await i.deferUpdate();
    if (p.phase === "suggest") await openVoting(i.client, p);
    else await closePoll(i.client, p);
    return;
  }

  if (act === "sug") {
    if (p.phase !== "suggest" || p.closed) {
      await i.reply({ content: "Suggestions are closed.", ephemeral: true });
      return;
    }
    const why = await canVote(i, p);
    if (why) {
      await i.reply({ content: why, ephemeral: true, allowedMentions: { parse: [] } });
      return;
    }
    await i.showModal(
      new ModalBuilder()
        .setCustomId(`bpsug:${p.id}`)
        .setTitle("Suggest an option")
        .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("o").setLabel("Your option").setStyle(TextInputStyle.Short).setMaxLength(80).setRequired(true))),
    );
    return;
  }

  if (p.phase !== "voting") {
    await i.reply({ content: "Voting hasn't started yet.", ephemeral: true });
    return;
  }
  const why = await canVote(i, p);
  if (why) {
    await i.reply({ content: why, ephemeral: true, allowedMentions: { parse: [] } });
    return;
  }

  if (act === "clear") {
    await prisma.buttonPollVote.deleteMany({ where: { pollId: p.id, voter: voterKey(p, i.user.id) } });
    const fresh = (await load(p.id))!;
    await i.update(renderPoll(fresh));
    await i.followUp({ content: "Your vote was removed.", ephemeral: true });
    return;
  }

  if (act === "v" && i.isButton()) {
    const n = Number(extra);
    if (!(n >= 0 && n < p.options.length)) return;
    await saveVote(p, i.user.id, [n]);
    await i.update(renderPoll((await load(p.id))!));
    await i.followUp({ content: `✅ You voted **${p.options[n]}**. Tap another option to change it.`, ephemeral: true, allowedMentions: { parse: [] } });
    return;
  }

  if (act === "m" && i.isStringSelectMenu()) {
    const picks = [...new Set(i.values.map(Number))].filter((n) => n >= 0 && n < p.options.length);
    await saveVote(p, i.user.id, picks);
    await i.update(renderPoll((await load(p.id))!));
    await i.followUp({ content: `✅ You picked: ${picks.map((n) => `**${p.options[n]}**`).join(", ")}`, ephemeral: true, allowedMentions: { parse: [] } });
    return;
  }

  // Ranked: pick 1st, then 2nd, then 3rd, one menu at a time (only the voter sees it).
  if (act === "rank" || act === "rk" || act === "rkdone") {
    const chosen = act === "rank" ? [] : (extra ?? "").split(".").filter(Boolean).map(Number);
    if (act === "rk" && i.isStringSelectMenu()) chosen.push(Number(i.values[0]));
    const need = Math.min(3, p.options.length);
    if (act === "rkdone" || chosen.length >= need) {
      await saveVote(p, i.user.id, chosen);
      const summary = chosen.map((n, k) => `${ORDINAL[k]}: **${p.options[n]}**`).join(" · ");
      await i.update({ content: `✅ Saved. ${summary}\nTap Rank your choices again to change it.`, components: [] });
      await refreshMessage(i.client, (await load(p.id))!);
      return;
    }
    const left = p.options.map((o, n) => ({ o, n })).filter((x) => !chosen.includes(x.n));
    const body = {
      content: `${chosen.length ? `${chosen.map((n, k) => `${ORDINAL[k]}: **${p.options[n]}**`).join(" · ")}\n` : ""}Pick your **${ORDINAL[chosen.length]}** choice:`,
      components: [
        new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId(`bp:rk:${p.id}:${chosen.join(".")}`)
            .setPlaceholder(`${ORDINAL[chosen.length]} choice`)
            .addOptions(left.map((x) => ({ label: x.o.slice(0, 100), value: String(x.n) }))),
        ),
        ...(chosen.length
          ? [new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(`bp:rkdone:${p.id}:${chosen.join(".")}`).setLabel("That's all, save it").setStyle(ButtonStyle.Success))]
          : []),
      ],
      allowedMentions: { parse: [] as [] },
    };
    if (act === "rank") await i.reply({ ...body, ephemeral: true });
    else await i.update(body);
  }
}

export async function handleSuggestModal(i: ModalSubmitInteraction) {
  if (!i.inCachedGuild()) return;
  const p = await load(i.customId.split(":")[1]);
  if (!p || p.phase !== "suggest" || p.closed) {
    await i.reply({ content: "Suggestions are closed.", ephemeral: true });
    return;
  }
  const text = i.fields.getTextInputValue("o").trim().slice(0, 80);
  if (p.options.some((o) => o.toLowerCase() === text.toLowerCase())) {
    await i.reply({ content: "That's already on the list.", ephemeral: true });
    return;
  }
  if (p.options.length >= 10) {
    await i.reply({ content: "The list is full (10 options).", ephemeral: true });
    return;
  }
  const next = await prisma.buttonPoll.update({ where: { id: p.id }, data: { options: { push: text } }, include: { votes: true } });
  await refreshMessage(i.client, next);
  await i.reply({ content: `💡 Added **${text}**.`, ephemeral: true, allowedMentions: { parse: [] } });
}

async function openVoting(client: Client, p: Poll) {
  if (p.options.length < 2) {
    await prisma.buttonPoll.update({ where: { id: p.id }, data: { closed: true, closedAt: new Date(), outcome: "Not enough suggestions to vote on." } });
    await refreshMessage(client, (await load(p.id))!);
    return;
  }
  const length = p.endsAt && p.suggestUntil ? p.endsAt.getTime() - p.suggestUntil.getTime() : null;
  const next = await prisma.buttonPoll.update({
    where: { id: p.id },
    data: { phase: "voting", suggestUntil: null, endsAt: length ? new Date(Date.now() + length) : p.endsAt },
    include: { votes: true },
  });
  await refreshMessage(client, next);
  const ch = client.channels.cache.get(p.channelId);
  if (ch && "send" in ch) await ch.send({ content: `🗳️ Voting is open for **${p.question}**!`, allowedMentions: { parse: [] } }).catch(() => null);
}

// ---- Results ----

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

export async function resultsChart(question: string, options: string[], counts: number[]): Promise<Buffer> {
  const total = counts.reduce((a, b) => a + b, 0);
  const max = Math.max(1, ...counts);
  const W = 800;
  const rowH = 54;
  const H = 90 + options.length * rowH + 20;
  const top = counts.indexOf(Math.max(...counts));
  const rows = options
    .map((o, n) => {
      const y = 80 + n * rowH;
      const w = Math.round((counts[n] / max) * 470);
      const win = n === top && counts[n] > 0;
      return `<text x="30" y="${y + 26}" font-size="20" fill="#e2e8f0" font-family="DejaVu Sans, Arial, sans-serif">${esc(o.slice(0, 22))}</text>
<rect x="260" y="${y + 6}" width="470" height="30" rx="6" fill="#1e293b"/>
<rect x="260" y="${y + 6}" width="${Math.max(w, 4)}" height="30" rx="6" fill="${win ? "#f97316" : "#64748b"}"/>
<text x="${W - 30}" y="${y + 28}" font-size="18" fill="#e2e8f0" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif">${pct(counts[n], total)}%</text>`;
    })
    .join("\n");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
<rect width="100%" height="100%" rx="16" fill="#0f172a"/>
<text x="30" y="48" font-size="26" font-weight="bold" fill="#ffffff" font-family="DejaVu Sans, Arial, sans-serif">${esc(question.slice(0, 48))}</text>
<text x="${W - 30}" y="48" font-size="18" fill="#94a3b8" text-anchor="end" font-family="DejaVu Sans, Arial, sans-serif">${total} vote${total === 1 ? "" : "s"}</text>
${rows}
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

export async function closePoll(client: Client, p: Poll) {
  if (p.closed) return;
  // Claim it first so two runs can't both close it.
  const claimed = await prisma.buttonPoll.updateMany({ where: { id: p.id, closed: false }, data: { closed: true, closedAt: new Date() } });
  if (!claimed.count) return;
  const ballots = p.votes.map((v) => v.choices);
  let winner = -1;
  let summary = "";
  let counts = tallyVotes(p.options.length, ballots);
  if (p.kind === "ranked") {
    const r = rankedWinner(p.options.length, ballots);
    winner = r.winner;
    counts = r.rounds[r.rounds.length - 1] ?? counts;
    summary = winner >= 0 ? `Winner after ${r.rounds.length} round${r.rounds.length === 1 ? "" : "s"}: **${p.options[winner]}**` : "No clear winner (a tie).";
  } else {
    const best = Math.max(0, ...counts);
    const tops = counts.map((c, n) => ({ c, n })).filter((x) => x.c === best && best > 0);
    winner = tops.length === 1 ? tops[0].n : -1;
    summary = !best ? "Nobody voted." : winner >= 0 ? `Winner: **${p.options[winner]}**` : `Tie between ${tops.map((t) => `**${p.options[t.n]}**`).join(" and ")}.`;
  }

  const guild = client.guilds.cache.get(p.guildId);
  const did: string[] = [];
  const onWin = p.onWin as OnWin | null;
  if (guild && onWin && winner >= 0) {
    const name = p.options[winner].slice(0, 90);
    if (onWin.action === "voice") {
      const parent = guild.channels.cache.get(p.channelId);
      const vc = await guild.channels
        .create({ name, type: ChannelType.GuildVoice, parent: parent && "parentId" in parent ? parent.parentId : null, reason: `Poll result: ${p.question}` })
        .catch(() => null);
      did.push(vc ? `made voice channel <#${vc.id}>` : "couldn't make the voice channel (needs Manage Channels)");
    } else if (onWin.action === "event") {
      const at = onWin.eventAt ? new Date(onWin.eventAt) : null;
      const start = at && at.getTime() > Date.now() + 60_000 ? at : new Date(Date.now() + 3600_000);
      const ev = await guild.scheduledEvents
        .create({
          name: `${name} Night`.slice(0, 100),
          scheduledStartTime: start,
          scheduledEndTime: new Date(start.getTime() + 2 * 3600_000),
          privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
          entityType: GuildScheduledEventEntityType.External,
          entityMetadata: { location: "Discord" },
          description: `Picked by the poll "${p.question}"`.slice(0, 1000),
        })
        .catch(() => null);
      did.push(ev ? `made event **${ev.name}** <t:${Math.floor(start.getTime() / 1000)}:F>` : "couldn't make the event (needs Manage Events)");
    } else if (onWin.action === "role" && onWin.roleId) {
      if (p.anonymous) did.push("didn't give the role: votes are anonymous");
      else {
        let gave = 0;
        for (const v of p.votes.filter((v) => v.choices[0] === winner || (p.kind === "multi" && v.choices.includes(winner)))) {
          const m = await guild.members.fetch(v.voter).catch(() => null);
          if (m && (await m.roles.add(onWin.roleId).then(() => true, () => false))) gave++;
        }
        did.push(`gave <@&${onWin.roleId}> to ${gave} voter${gave === 1 ? "" : "s"}`);
      }
    }
  }
  const outcome = `${summary}${did.length ? ` Spartacus ${did.join(", ")}.` : ""}`;
  const done = await prisma.buttonPoll.update({ where: { id: p.id }, data: { outcome: outcome.slice(0, 900) }, include: { votes: true } });
  await refreshMessage(client, done);
  const ch = client.channels.cache.get(p.channelId);
  if (ch && "send" in ch) {
    const png = await resultsChart(p.question, p.options, counts).catch(() => null);
    await ch
      .send({
        content: `🏁 **${p.question}** has ended. ${outcome}`.slice(0, 2000),
        files: png ? [new AttachmentBuilder(png, { name: "results.png" })] : [],
        allowedMentions: { parse: [] },
        reply: p.messageId ? { messageReference: p.messageId, failIfNotExists: false } : undefined,
      })
      .catch(() => null);
  }
}

// ---- Jobs ----

async function runPollJobs(client: Client) {
  const now = new Date();
  const opening = await prisma.buttonPoll.findMany({ where: { closed: false, phase: "suggest", suggestUntil: { lte: now } }, include: { votes: true }, take: 25 });
  for (const p of opening) await openVoting(client, p).catch(() => null);
  const ending = await prisma.buttonPoll.findMany({ where: { closed: false, phase: "voting", endsAt: { lte: now } }, include: { votes: true }, take: 25 });
  for (const p of ending) await closePoll(client, p).catch(() => null);

  for (const row of await guildsWith("pollTools")) {
    const guild = client.guilds.cache.get(row.guildId);
    if (!guild || !row.value.repeat.length) continue;
    const { timeZone } = await tool(guild.id, "serverClock");
    const clock = localClock(now, timeZone);
    for (const r of row.value.repeat) {
      if (r.day !== clock.day || clock.minutes < toMinutes(r.time) || clock.minutes > toMinutes(r.time) + 10) continue;
      const key = `repeatPoll:${r.id}`;
      if ((await readState<string>(guild.id, key, "")) === clock.date) continue;
      await writeState(guild.id, key, clock.date);
      await postRepeatPoll(guild, r, row.value.games);
    }
  }
}

export async function postRepeatPoll(guild: Guild, r: RepeatPoll, games: string[]) {
  const options = r.options.length ? r.options : games.filter((g) => g.trim());
  return createPoll({ guild, channelId: r.channelId, question: r.question, options, kind: r.kind, anonymous: r.anonymous, voterRoleIds: [], minutes: r.hours * 60, suggestMinutes: null, onWin: null, createdBy: guild.client.user.id });
}

export function startPollJobs(client: Client) {
  cron.schedule("* * * * *", () => {
    if (isLeader()) void runPollJobs(client).catch(() => null);
  });
}

// ---- Quick thumbs vote from the Message tools menu ----

addMessageAction({
  id: "quickvote",
  label: "Quick vote (👍 👎)",
  description: "Adds thumbs up and down so people can vote on it",
  emoji: "👍",
  needs: F.ManageMessages,
  run: async (i, message) => {
    const ok = (await message.react("👍").then(() => true, () => false)) && (await message.react("👎").then(() => true, () => false));
    await i.update({ content: ok ? "👍 👎 added. People can vote now." : "Couldn't add reactions (Spartacus needs Add Reactions there).", components: [] });
  },
});

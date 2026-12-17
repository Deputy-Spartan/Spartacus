import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Interaction,
  type MessageMentionOptions,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import type { WriteInPoll } from "@prisma/client";
import {
  WIP_DAYS,
  WIP_LIMITS,
  WIP_ZONES,
  wipFooter,
  wipGroups,
  wipHourLabel,
  wipHowTo,
  wipNextUnix,
  wipPingText,
  wipResultsText,
  wipRoot,
  wipTextKey,
  wipTimeKey,
  type WipMode,
  type WipVoteRow,
} from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { withLock } from "../../lib/lock";

// Posts & Stats › Write-in Polls. One message: the question, the results, and
// an answer button (wip:a:<id>). Text polls open a pop-up (wip:m:<id>). Time
// polls show a private day / time / time-zone picker whose choices ride along
// in the custom ids (wip:p:<id>:<field>:<state> and wip:ok:<id>:<state>), so
// nothing is kept in memory between taps.

const modeOf = (p: WriteInPoll): WipMode => (p.mode === "text" ? "text" : "time");
const colorOf = (p: WriteInPoll) => (/^#[0-9a-f]{6}$/i.test(p.color) ? parseInt(p.color.slice(1), 16) : 0xf2b632);
const mergesOf = (p: WriteInPoll) => (p.merges && typeof p.merges === "object" && !Array.isArray(p.merges) ? (p.merges as Record<string, string>) : {});

async function channelOf(client: Client, id: string | null) {
  if (!id) return null;
  const channel = await client.channels.fetch(id).catch(() => null);
  return isSendableChannel(channel) ? channel : null;
}

async function votesOf(id: string): Promise<WipVoteRow[]> {
  const rows = await prisma.writeInVote.findMany({ where: { pollId: id }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({ userId: r.userId, name: r.name, key: r.key, label: r.label }));
}

function postPayload(p: WriteInPoll, votes: WipVoteRow[]) {
  const mode = modeOf(p);
  const question = new EmbedBuilder()
    .setColor(colorOf(p))
    .setTitle(`✍️ ${p.title}`.slice(0, 256))
    .setDescription([p.question.trim(), `*${wipHowTo(mode, p.oneEach)}*`].filter(Boolean).join("\n\n").slice(0, 4096));

  const groups = wipGroups(votes, mergesOf(p));
  const people = new Set(votes.map((v) => v.userId)).size;
  const results = new EmbedBuilder().setColor(colorOf(p)).setTitle("📊 Results").setTimestamp(new Date());
  if (p.hideResults && p.open) {
    results.setDescription(`🙈 Results are hidden until the poll closes.\n**${votes.length}** answer${votes.length === 1 ? "" : "s"} so far.`);
  } else if (!votes.length) {
    results.setDescription("No answers yet. Be the first!");
  } else {
    const { text, shown } = wipResultsText(groups, { top: p.top, names: p.names });
    results.setDescription(text).setFooter({ text: wipFooter({ votes: votes.length, people, answers: groups.length, shown, open: p.open, mode }) });
  }
  if (!p.open && (!votes.length || p.hideResults)) results.setFooter({ text: "Closed" });

  const button = new ButtonBuilder()
    .setCustomId(`wip:a:${p.id}`)
    .setLabel((p.open ? p.button || "Add your answer" : "Poll closed").slice(0, 80))
    .setEmoji(mode === "time" ? "🕒" : "✍️")
    .setStyle(p.open ? ButtonStyle.Primary : ButtonStyle.Secondary)
    .setDisabled(!p.open);
  // Only the first post pings: edits never notify.
  const roles = (Array.isArray(p.pingRoleIds) ? (p.pingRoleIds as string[]) : []).filter((id) => /^\d{15,25}$/.test(id));
  const all = p.pingAll === "everyone" || p.pingAll === "here" ? p.pingAll : null;
  const content = wipPingText({ pingRoleIds: roles, pingAll: all });
  return {
    content: content || undefined,
    embeds: [question, results],
    components: [new ActionRowBuilder<ButtonBuilder>().addComponents(button)],
    allowedMentions: { roles, parse: all ? ["everyone"] : [] } as MessageMentionOptions,
  };
}

/** Posts the poll, or brings its message up to date. Returns an error sentence, or null when it worked. */
export async function syncWriteInPoll(client: Client, id: string): Promise<string | null> {
  return withLock(`wip:${id}`, async () => {
    const p = await prisma.writeInPoll.findUnique({ where: { id } });
    if (!p) return "That poll is gone.";
    const channel = await channelOf(client, p.channelId);
    if (!channel) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
    const body = postPayload(p, await votesOf(id));
    if (p.messageId) {
      // Edits leave the ping text alone, so nobody is pinged again.
      const edited = await channel.messages.edit(p.messageId, { embeds: body.embeds, components: body.components, allowedMentions: { parse: [] } }).catch(() => null);
      if (edited) return null;
    }
    const sent = await channel.send(body).catch((e: Error) => e);
    if (sent instanceof Error) {
      if (!p.messageId) return `Discord said no: ${sent.message}`;
      logError("bot", sent, p.guildId);
      return null;
    }
    await prisma.writeInPoll.update({ where: { id }, data: { messageId: sent.id } });
    return null;
  });
}

/** Deletes the poll's message (the row is removed by the caller). */
export async function removeWriteInPoll(client: Client, id: string): Promise<void> {
  const p = await prisma.writeInPoll.findUnique({ where: { id } });
  if (!p?.messageId) return;
  const channel = await channelOf(client, p.channelId);
  if (channel) await channel.messages.delete(p.messageId).catch(() => null);
}

const nameOf = (i: ButtonInteraction | ModalSubmitInteraction) => (i.member && "displayName" in i.member ? i.member.displayName : null) || i.user.globalName || i.user.username;

async function pollFor(i: ButtonInteraction | ModalSubmitInteraction | StringSelectMenuInteraction, id: string) {
  const p = await prisma.writeInPoll.findFirst({ where: { id, guildId: i.guildId ?? "" } });
  if (!p) {
    await i.reply({ content: "This poll was removed.", ephemeral: true });
    return null;
  }
  if (!p.open) {
    if (i.isStringSelectMenu() || (i.isButton() && i.customId.startsWith("wip:ok:"))) await i.update({ content: "⛔ This poll closed before you sent your answer.", components: [] });
    else await i.reply({ content: "⛔ This poll isn't taking answers right now.", ephemeral: true });
    return null;
  }
  return p;
}

// Saves an answer. Returns what to tell them.
async function saveVote(i: ButtonInteraction | ModalSubmitInteraction, p: WriteInPoll, key: string, label: string, zone: string | null): Promise<string> {
  const mine = await prisma.writeInVote.findMany({ where: { pollId: p.id, userId: i.user.id } });
  const merges = mergesOf(p);
  const root = wipRoot(key, merges);
  if (mine.some((v) => wipRoot(v.key, merges) === root)) return "You already gave that answer, so nothing changed.";
  const name = nameOf(i);
  if (p.oneEach && mine.length) {
    await prisma.$transaction([prisma.writeInVote.deleteMany({ where: { pollId: p.id, userId: i.user.id } }), prisma.writeInVote.create({ data: { pollId: p.id, userId: i.user.id, name, key, label, zone } })]);
  } else {
    await prisma.writeInVote.create({ data: { pollId: p.id, userId: i.user.id, name, key, label, zone } });
  }
  if (p.live) await syncWriteInPoll(i.client, p.id).catch((e) => logError("bot", e, p.guildId));
  const changed = p.oneEach && mine.length ? "Your answer was changed." : "Got it! Your answer was added.";
  const where = p.hideResults ? " Results show when the poll closes." : p.live ? " It's counted in the results." : " It's saved, and the results update when staff refresh them.";
  return `✅ ${changed}${where}`;
}

// ---- free-text polls: a pop-up with one box
async function textButton(i: ButtonInteraction, p: WriteInPoll) {
  const mine = p.oneEach ? await prisma.writeInVote.findFirst({ where: { pollId: p.id, userId: i.user.id } }) : null;
  const input = new TextInputBuilder()
    .setCustomId("t")
    .setLabel("Your answer")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(WIP_LIMITS.answer)
    .setRequired(true)
    .setPlaceholder("Type your answer");
  if (mine) input.setValue(mine.label.slice(0, WIP_LIMITS.answer));
  await i.showModal(
    new ModalBuilder()
      .setCustomId(`wip:m:${p.id}`)
      .setTitle((p.title.length > 45 ? p.title.slice(0, 44) + "…" : p.title) || "Your answer")
      .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input)),
  );
}

async function textModal(i: ModalSubmitInteraction, p: WriteInPoll) {
  const raw = i.fields.getTextInputValue("t").trim().replace(/\s+/g, " ").slice(0, WIP_LIMITS.answer);
  if (!raw) return void (await i.reply({ content: "Type an answer first.", ephemeral: true }));
  await i.deferReply({ ephemeral: true });
  await i.editReply(await saveVote(i, p, wipTextKey(raw), raw, null));
}

// ---- time polls: a private picker (day, time, time zone, then Send)
interface Pick {
  d: number; // 0 = Monday, -1 = not picked
  h: number; // 0-23, -1 = not picked
  z: number; // index in WIP_ZONES, -1 = not picked
}
const packPick = (s: Pick) => `${s.d}.${s.h}.${s.z}`;
function unpackPick(raw: string | undefined): Pick {
  const [d, h, z] = String(raw ?? "").split(".").map(Number);
  const ok = (n: number, max: number) => (Number.isInteger(n) && n >= 0 && n < max ? n : -1);
  return { d: ok(d, 7), h: ok(h, 24), z: ok(z, WIP_ZONES.length) };
}

function pickerView(p: WriteInPoll, s: Pick, current: string | null) {
  const st = packPick(s);
  const sel = (field: string, placeholder: string, options: Array<{ label: string; value: string; default: boolean }>) =>
    new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(new StringSelectMenuBuilder().setCustomId(`wip:p:${p.id}:${field}:${st}`).setPlaceholder(placeholder).addOptions(options));
  const ready = s.d >= 0 && s.h >= 0 && s.z >= 0;
  const send = new ButtonBuilder()
    .setCustomId(`wip:ok:${p.id}:${st}`)
    .setLabel("Send my answer")
    .setEmoji("✅")
    .setStyle(ButtonStyle.Success)
    .setDisabled(!ready);
  let preview = "Pick a day, a time and your time zone, then tap **Send my answer**.";
  if (ready) {
    const key = wipTimeKey(s.d, s.h, WIP_ZONES[s.z][0]);
    preview = `You picked **${WIP_DAYS[s.d]} ${wipHourLabel(s.h)}** (${WIP_ZONES[s.z][1]}). For everyone else that's <t:${wipNextUnix(key)}:F> in their own time.`;
  }
  return {
    content: [`🕒 **${p.title}**`, current ? `Your answer now: ${current}` : "", preview].filter(Boolean).join("\n").slice(0, 2000),
    components: [
      sel("d", "Day", WIP_DAYS.map((name, n) => ({ label: name, value: String(n), default: n === s.d }))),
      sel("h", "Time", Array.from({ length: 24 }, (_, n) => ({ label: wipHourLabel(n), value: String(n), default: n === s.h }))),
      sel("z", "Your time zone", WIP_ZONES.map(([, name], n) => ({ label: name, value: String(n), default: n === s.z }))),
      new ActionRowBuilder<ButtonBuilder>().addComponents(send),
    ],
  };
}

async function timeButton(i: ButtonInteraction, p: WriteInPoll) {
  // Start from their last answer here, or at least the time zone they used last time in this server.
  const mine = await prisma.writeInVote.findFirst({ where: { pollId: p.id, userId: i.user.id }, orderBy: { createdAt: "desc" } });
  const lastZone = mine?.zone ?? (await prisma.writeInVote.findFirst({ where: { userId: i.user.id, zone: { not: null }, poll: { guildId: p.guildId } }, orderBy: { createdAt: "desc" } }))?.zone;
  const s: Pick = { d: -1, h: -1, z: WIP_ZONES.findIndex(([id]) => id === lastZone) };
  await i.reply({ ...pickerView(p, s, mine && p.oneEach ? mine.label : null), ephemeral: true });
}

async function timeSelect(i: StringSelectMenuInteraction, p: WriteInPoll, field: string, state: string) {
  const s = unpackPick(state);
  const v = Number(i.values[0]);
  if (field === "d") s.d = v;
  if (field === "h") s.h = v;
  if (field === "z") s.z = v;
  await i.update(pickerView(p, unpackPick(packPick(s)), null));
}

async function timeSend(i: ButtonInteraction, p: WriteInPoll, state: string) {
  const s = unpackPick(state);
  if (s.d < 0 || s.h < 0 || s.z < 0) return void (await i.update(pickerView(p, s, null)));
  const [zone, zoneName] = WIP_ZONES[s.z];
  await i.update({ content: "⏳ Saving…", components: [] });
  const said = await saveVote(i, p, wipTimeKey(s.d, s.h, zone), `${WIP_DAYS[s.d]} ${wipHourLabel(s.h)} (${zoneName})`, zone);
  await i.editReply({ content: said, components: [] });
}

/** wip:a (answer button), wip:m (text pop-up), wip:p (time picker menus), wip:ok (send). */
export async function handleWriteInPoll(i: Interaction) {
  if (!("customId" in i)) return;
  const [, kind, id, a, b] = String(i.customId).split(":");
  try {
    if (i.isButton() && kind === "a") {
      const p = await pollFor(i, id);
      if (p) return modeOf(p) === "text" ? textButton(i, p) : timeButton(i, p);
    }
    if (i.isModalSubmit() && kind === "m") {
      const p = await pollFor(i, id);
      if (p) return textModal(i, p);
    }
    if (i.isStringSelectMenu() && kind === "p") {
      const p = await pollFor(i, id);
      if (p) return timeSelect(i, p, a, b);
    }
    if (i.isButton() && kind === "ok") {
      const p = await pollFor(i, id);
      if (p) return timeSend(i, p, a);
    }
  } catch (e) {
    logError("bot", e, i.guildId ?? undefined);
    if (i.isRepliable() && !i.replied && !i.deferred) await i.reply({ content: "Something went wrong saving that. Try again.", ephemeral: true }).catch(() => null);
  }
}

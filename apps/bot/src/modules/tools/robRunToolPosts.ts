import cron from "node-cron";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type Client,
  type ModalSubmitInteraction,
} from "discord.js";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { isLeader } from "../../lib/leader";

// ROB RUN Tool update posts. When a new version is uploaded to the GitHub
// release, Spartacus posts it in the channel picked in the control hub, with a
// Download button and a "Suggest an idea" button that opens a form. Ideas go
// to the suggestions channel with 👍/👎 votes.
// Buttons: rrt:sug  ·  form: rrt:sugm

const RELEASE = "https://github.com/Deputy-Spartan/Spartacus/releases/download/collection-check/latest.yml";
const RELEASE_API = "https://api.github.com/repos/Deputy-Spartan/Spartacus/releases/tags/collection-check";
const PAGE = "https://spartc.us/rob-run-tool";
const LOGO = "https://spartc.us/rob-run-tool.png";
const GOLD = 0xf2b33d;

export function cmpVersion(a: string, b: string) {
  const pa = a.split(".").map(Number), pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

let versionCache: { at: number; v: string | null } | null = null;
async function latestVersion(fresh: boolean) {
  if (!fresh && versionCache && Date.now() - versionCache.at < 4 * 60e3) return versionCache.v;
  const t = await fetch(RELEASE, { headers: { "User-Agent": "Spartacus" }, signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.text() : "")).catch(() => "");
  const v = /^version:\s*['"]?(\d+\.\d+\.\d+)/m.exec(t)?.[1] ?? null;
  versionCache = { at: Date.now(), v: v ?? versionCache?.v ?? null };
  return versionCache.v;
}

// Notes written on the GitHub release itself (used when the control hub box is empty).
async function releaseNotes() {
  const j = (await fetch(RELEASE_API, { headers: { "User-Agent": "Spartacus", Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15000) }).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as { body?: string | null } | null;
  return j?.body?.trim() || null;
}

export function updatePost(version: string, notes: string | null, pingRoleId: string | null) {
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setTitle(`🚀 ROB RUN Tool v${version} is out`)
    .setThumbnail(LOGO)
    .setDescription(
      [
        "**What's new**",
        (notes || "Fixes and improvements.").slice(0, 3000),
        "",
        "**Already have it?** It updates by itself. Open the app and restart it when it asks.",
        "**New here?** Press **Download** below. It's free while it's in testing.",
        "",
        "-# Got an idea or found a problem? Press **💡 Suggest an idea**.",
      ].join("\n"),
    )
    .setFooter({ text: "ROB RUN Tool · fan-made helper for ROB RUN" })
    .setTimestamp(new Date());
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Download").setEmoji("⬇️").setURL(PAGE),
    new ButtonBuilder().setStyle(ButtonStyle.Primary).setLabel("Suggest an idea").setEmoji("💡").setCustomId("rrt:sug"),
  );
  return {
    content: pingRoleId ? `<@&${pingRoleId}>` : undefined,
    embeds: [embed],
    components: [row],
    allowedMentions: { roles: pingRoleId ? [pingRoleId] : [] },
  };
}

let running = false;
export async function checkForUpdatePost(client: Client) {
  if (running || !isLeader()) return;
  running = true;
  try {
    const s = await prisma.ccSetting.findUnique({ where: { id: "main" } });
    if (!s || !s.announceChannelId || (!s.announceOn && !s.announceNow)) return;
    const fail = (why: string) => prisma.ccSetting.update({ where: { id: "main" }, data: { announceNow: false, announceError: why } });
    const version = await latestVersion(s.announceNow);
    if (!version) {
      if (s.announceNow) await fail("Couldn't read the newest version from GitHub. Try again in a minute.");
      return;
    }
    const isNew = s.announceOn && (!s.lastAnnounced || cmpVersion(version, s.lastAnnounced) > 0);
    if (!isNew && !s.announceNow) return;

    const channel = await client.channels.fetch(s.announceChannelId).catch(() => null);
    if (!isSendableChannel(channel)) {
      await fail("Spartacus can't see or post in that channel. Check its View Channel and Send Messages permissions there.");
      logError("bot", new Error("ROB RUN Tool update post: channel missing or Spartacus can't post there"), s.announceGuildId ?? undefined);
      return;
    }
    // A new version uses the hub's notes, else the GitHub release notes; a repost reuses the last notes.
    const notes = isNew ? s.whatsNew || (await releaseNotes()) : s.whatsNew || s.lastNotes;
    let why = "";
    const sent = await channel.send(updatePost(version, notes, s.announcePingRoleId)).catch((err) => {
      why = err instanceof Error ? err.message : String(err);
      logError("bot", err, s.announceGuildId ?? undefined);
      return null;
    });
    await prisma.ccSetting.update({
      where: { id: "main" },
      data: sent
        ? { announceNow: false, announceError: null, lastAnnounced: version, lastAnnouncedAt: new Date(), lastNotes: notes, ...(isNew ? { whatsNew: null } : {}) }
        : { announceNow: false, announceError: `Discord refused the post: ${why}`.slice(0, 300) },
    });
  } catch (err) {
    logError("bot", err);
  } finally {
    running = false;
  }
}

export function startRobRunToolPostJob(client: Client) {
  cron.schedule("*/2 * * * *", () => void checkForUpdatePost(client));
}

// ---- Suggest an idea ----

const lastIdea = new Map<string, number>();

export async function handleRobRunToolButton(i: ButtonInteraction) {
  const modal = new ModalBuilder()
    .setCustomId("rrt:sugm")
    .setTitle("Suggest an idea for ROB RUN Tool")
    .addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("idea").setLabel("Your idea or problem").setStyle(TextInputStyle.Paragraph).setMinLength(5).setMaxLength(1000).setRequired(true).setPlaceholder("What should it do, or what went wrong?"),
      ),
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder().setCustomId("part").setLabel("Which part? (optional)").setStyle(TextInputStyle.Short).setMaxLength(60).setRequired(false).setPlaceholder("Collection Check, Prison Years, Unlocks…"),
      ),
    );
  await i.showModal(modal).catch(() => null);
}

export async function handleRobRunToolModal(i: ModalSubmitInteraction) {
  if (!i.inCachedGuild()) return;
  const wait = (lastIdea.get(i.user.id) ?? 0) + 60e3 - Date.now();
  if (wait > 0) {
    await i.reply({ content: `Give it ${Math.ceil(wait / 1000)} seconds before sending another idea.`, ephemeral: true });
    return;
  }
  const idea = i.fields.getTextInputValue("idea").trim();
  const part = i.fields.getTextInputValue("part").trim();
  const s = await prisma.ccSetting.findUnique({ where: { id: "main" } });
  const channelId = s?.suggestChannelId || s?.announceChannelId || i.channelId;
  const channel = channelId ? await i.client.channels.fetch(channelId).catch(() => null) : null;
  if (!isSendableChannel(channel) || !("guildId" in channel) || channel.guildId !== i.guildId) {
    await i.reply({ content: "Suggestions aren't set up here yet. Let the staff know.", ephemeral: true });
    return;
  }
  lastIdea.set(i.user.id, Date.now());
  if (lastIdea.size > 2000) lastIdea.clear();

  const suggestion = await prisma.suggestion.create({
    data: { guildId: i.guildId, channelId: channel.id, userId: i.user.id, content: part ? `[ROB RUN Tool · ${part}] ${idea}` : `[ROB RUN Tool] ${idea}` },
  });
  const embed = new EmbedBuilder()
    .setColor(GOLD)
    .setAuthor({ name: i.user.username, iconURL: i.user.displayAvatarURL() })
    .setTitle("💡 ROB RUN Tool idea")
    .setDescription(idea)
    .setFooter({ text: `Suggestion #${suggestion.id.slice(0, 8)} · Pending` });
  if (part) embed.addFields({ name: "Part of the tool", value: part });
  const msg = await channel.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => null);
  if (!msg) {
    await prisma.suggestion.delete({ where: { id: suggestion.id } }).catch(() => null);
    await i.reply({ content: "Spartacus couldn't post your idea. Let the staff know.", ephemeral: true });
    return;
  }
  await msg.react("👍").catch(() => null);
  await msg.react("👎").catch(() => null);
  await prisma.suggestion.update({ where: { id: suggestion.id }, data: { messageId: msg.id } }).catch(() => null);
  await i.reply({ content: `✅ Thanks! Your idea is posted in <#${channel.id}> for people to vote on.`, ephemeral: true });
}

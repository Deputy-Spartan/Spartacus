import { ActionRowBuilder, ButtonBuilder, ButtonInteraction, ButtonStyle, Events, Message } from "discord.js";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";
import { resolveSavedEmbed, buildSavedEmbedPayload } from "../../lib/savedEmbedRender";
import {
  LOCK_AUTOMOD_NOTE_DEFAULT,
  cleanLockImageRule,
  cleanLockTextRule,
  fillAutomodNote,
  lockImageFileProblem,
  lockImageGrade,
  lockImageQuickProblem,
  lockImageTypeOf,
  lockTextProblem,
} from "@spartacus/shared";
import { decodeImageUrl } from "../../lib/imageFingerprint";

export const name = Events.MessageCreate;

const URL_PATTERN = /https?:\/\//i;

// A picture, even when Discord leaves out its content type (some pasted or
// forwarded uploads): judged by type, then file name, then a known size.
type Attached = { contentType: string | null; name: string; width: number | null; height: number | null };
const isPicture = (a: Attached) =>
  (a.contentType ?? "").startsWith("image/") || (!a.contentType && (/\.(png|jpe?g|webp|gif|bmp|avif|heic)$/i.test(a.name) || (!!a.width && !!a.height)));

function shouldDelete(message: Message, lock: {
  allowImages: boolean;
  allowLinks: boolean;
  allowFiles: boolean;
  allowMessages: boolean;
  slashCommandsOnly: boolean;
  requiredPrefixes: unknown;
  bannedWords: unknown;
  allowedUserIds: unknown;
  allowedRoleIds: unknown;
  textRule?: unknown;
}): boolean {
  // A non-empty sender allowlist is a hard gate checked before anything
  // else — being on it doesn't excuse a message from the content rules
  // below, but being off it means nothing else matters.
  const allowedUserIds = Array.isArray(lock.allowedUserIds) ? (lock.allowedUserIds as string[]) : [];
  const allowedRoleIds = Array.isArray(lock.allowedRoleIds) ? (lock.allowedRoleIds as string[]) : [];
  if (allowedUserIds.length > 0 || allowedRoleIds.length > 0) {
    const isAllowedUser = allowedUserIds.includes(message.author.id);
    const isAllowedRole = allowedRoleIds.length > 0 && !!message.member?.roles.cache.some((r) => allowedRoleIds.includes(r.id));
    if (!isAllowedUser && !isAllowedRole) return true;
  }

  const content = message.content;
  const hasImage = message.attachments.some(isPicture);
  const hasFile = message.attachments.some((a) => !isPicture(a));
  const hasLink = URL_PATTERN.test(content);
  const hasText = content.trim().length > 0;

  const bannedWords = Array.isArray(lock.bannedWords) ? (lock.bannedWords as string[]) : [];
  if (bannedWords.some((w) => content.toLowerCase().includes(w.toLowerCase()))) return true;

  // A channel locked to slash commands only rejects every regular message
  // outright — interactions never fire messageCreate, so this can't
  // accidentally catch legitimate command usage.
  if (lock.slashCommandsOnly) return true;

  if (hasImage && !lock.allowImages) return true;
  if (hasFile && !lock.allowFiles) return true;
  if (hasLink && !lock.allowLinks) return true;

  // Text rules: numbers / letters / both (with a length) or an exact match.
  const textRule = cleanLockTextRule(lock.textRule);
  if (textRule && hasText && lockTextProblem(textRule, content)) return true;

  if (hasText) {
    const prefixes = Array.isArray(lock.requiredPrefixes) ? (lock.requiredPrefixes as string[]) : [];
    if (prefixes.length > 0) {
      if (!prefixes.some((p) => content.startsWith(p))) return true;
    } else if (!lock.allowMessages) {
      return true;
    }
  }

  return false;
}

// Image rules: every picture in the message must look like one of the
// allowed pictures. A picture that can't be downloaded or read is tried
// twice, then removed: only pictures that pass are kept.
async function breaksImageRule(message: Message, imageRule: unknown): Promise<boolean> {
  const rule = cleanLockImageRule(imageRule);
  if (!rule) return false;
  const images = [...message.attachments.values()].filter(isPicture);
  if (images.length === 0) return false;
  if (lockImageQuickProblem(rule, images.length, message.content.trim().length > 0)) return true;
  if (rule.pics.length === 0) return true;
  // Type, file size and picture size come with the message: no download.
  const files = images.map((a) => ({ a, file: { type: lockImageTypeOf(a.contentType ?? a.name), bytes: a.size, width: a.width ?? 0, height: a.height ?? 0 } }));
  if (files.some(({ file }) => lockImageFileProblem(rule, file))) return true;
  // All pictures download at once; the first one that fails ends the check.
  const checks = files.map(async ({ a, file }) => {
    const pixels = (await decodeImageUrl(a.url, a.proxyURL).catch(() => null)) ?? (await decodeImageUrl(a.url).catch(() => null));
    if (!pixels) {
      console.warn(`[channelLocks] couldn't read picture ${a.name} (${a.contentType ?? "no type"}, ${a.size} bytes) in ${message.channelId}; removed`);
      return true;
    }
    return !lockImageGrade(rule, file, pixels, new Map()).ok;
  });
  return new Promise<boolean>((resolve) => {
    let left = checks.length;
    for (const c of checks) {
      void c.then((bad) => {
        if (bad) resolve(true);
        else if (--left === 0) resolve(false);
      }, () => resolve(true));
    }
  });
}

function buildNoticeText(notifyContent: string | null, authorMention: string, channelId: string): string {
  return (notifyContent || "{user}, that message isn't allowed in {channel}.")
    .replace(/{user}/g, authorMention)
    .replace(/{channel}/g, `<#${channelId}>`);
}

export async function execute(message: Message) {
  if (message.author.bot || !message.guildId) return;

  const enabled = await isModuleEnabled(message.guildId, "CHANNEL_LOCKS");
  if (!enabled) return;

  // Not imageSources: those are the dashboard's copies of the allowed
  // pictures, too big to load for every message.
  const lock = await prisma.channelLock.findUnique({
    where: { channelId: message.channelId },
    select: {
      id: true,
      allowImages: true,
      allowLinks: true,
      allowFiles: true,
      allowMessages: true,
      slashCommandsOnly: true,
      requiredPrefixes: true,
      bannedWords: true,
      allowedUserIds: true,
      allowedRoleIds: true,
      textRule: true,
      imageRule: true,
      useAutomod: true,
      notifyEnabled: true,
      noticeSeconds: true,
    },
  });
  if (!lock) return;

  if (!shouldDelete(message, lock) && !(await breaksImageRule(message, lock.imageRule))) return;

  await message.delete().catch(() => null);
  // AutoMod never applies to the owner or anyone with Administrator / Manage
  // Server (and is off when it couldn't be set up), so the bot catches their
  // message instead. With AutoMod picked, the member is always told why, even
  // with "Notify on delete" off, using the AutoMod note.
  const textRule = cleanLockTextRule(lock.textRule);
  const automodCatch = lock.useAutomod && !!textRule && lockTextProblem(textRule, message.content) !== null;
  if (!(lock.notifyEnabled || automodCatch) || !isSendableChannel(message.channel)) return;

  // A plain deleted message carries no interaction, and Discord's ephemeral
  // flag only ever attaches to a reply to one — so this button click is
  // what manufactures that interaction. Clicking it is the only way to get
  // the real "Only you can see this · Dismiss message" treatment here.
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`channellockreveal:${lock.id}:${message.author.id}`).setLabel("Why was this removed?").setStyle(ButtonStyle.Secondary)
  );
  const notice = await message.channel.send({ content: `${message.author}, your message was removed.`, components: [row] }).catch(() => null);
  // "Remove the public notice after": the channel cleans itself up.
  const seconds = noticeSecondsFor(lock);
  if (notice && seconds > 0) setTimeout(() => void notice.delete().catch(() => null), seconds * 1000);
}

// The AutoMod stand-in notice (notify off) always cleans itself up after 10 seconds.
function noticeSecondsFor(lock: { noticeSeconds: number; notifyEnabled: boolean }) {
  return lock.noticeSeconds || (lock.notifyEnabled ? 0 : 10);
}

// The "Why was this removed?" button — only the member the notice is about
// can reveal it; anyone else clicking gets their own small ephemeral
// "not for you" instead of the real content.
export async function handleChannelLockReveal(interaction: ButtonInteraction, lockId: string, authorId: string) {
  if (interaction.user.id !== authorId) {
    await interaction.reply({ content: "This notice isn't for you.", ephemeral: true });
    return;
  }

  const lock = await prisma.channelLock.findUnique({ where: { id: lockId } });
  if (!lock) {
    await interaction.reply({ content: "This channel lock no longer exists.", ephemeral: true });
    return;
  }

  // With "Notify on delete" off, this notice only exists for AutoMod: show its note.
  if (!lock.notifyEnabled && lock.useAutomod) {
    const name = interaction.channel && "name" in interaction.channel ? String(interaction.channel.name) : "this channel";
    await interaction.reply({ content: fillAutomodNote(lock.automodNote || LOCK_AUTOMOD_NOTE_DEFAULT, name), ephemeral: true });
    await clearNotice(interaction, noticeSecondsFor(lock));
    return;
  }

  // A notice built in the dashboard (or a library embed).
  const saved = await resolveSavedEmbed(lock.savedEmbedId);
  if (saved) {
    const payload = await buildSavedEmbedPayload(lock.guildId, saved, { "{user}": `<@${authorId}>`, "{channel}": `<#${interaction.channelId}>` });
    await interaction.reply({ ...payload, content: payload.content || undefined, ephemeral: true });
    await clearNotice(interaction, lock.noticeSeconds);
    return;
  }
  await interaction.reply({ content: buildNoticeText(lock.notifyContent, `<@${authorId}>`, interaction.channelId), ephemeral: true });
  await clearNotice(interaction, lock.noticeSeconds);
}

// Once the member has read why, a self-removing notice goes straight away.
async function clearNotice(interaction: ButtonInteraction, noticeSeconds: number) {
  if (noticeSeconds > 0) await interaction.message.delete().catch(() => null);
}

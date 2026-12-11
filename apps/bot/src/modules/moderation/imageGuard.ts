import { EmbedBuilder, PermissionFlagsBits, type Client, type Message } from "discord.js";
import { LRUCache } from "lru-cache";
import sharp from "sharp";
import {
  cleanImageGuard,
  fingerprintDistance,
  guardWordsFound,
  imageGuardUsesLook,
  imageGuardUsesWords,
  type ImageGuardSettings,
  type ImageGuardVerdict,
} from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { askClaudeTurns } from "../../lib/ai";
import { aiBudgetState, recordAiModeration } from "../../lib/aiUsage";
import { isSendableChannel } from "../../lib/channels";

// Image Guard: in the guarded channels, a picture that isn't one of the
// approved pictures is deleted. Settings: packages/shared/imageGuard.ts.

const MAX_BYTES = 25 * 1024 * 1024;

// Settings change on the dashboard; the API also calls forgetImageGuard.
const settingsCache = new LRUCache<string, ImageGuardSettings>({ max: 500, ttl: 15_000 });
// Fingerprints of approved pictures, by link. They never change.
const refCache = new LRUCache<string, string>({ max: 300, ttl: 1000 * 60 * 60 * 6 });

export function forgetImageGuard(guildId: string) {
  settingsCache.delete(guildId);
}

async function settingsFor(guildId: string): Promise<ImageGuardSettings> {
  const hit = settingsCache.get(guildId);
  if (hit) return hit;
  const row = await prisma.imageGuardConfig.findUnique({ where: { guildId } });
  const s = cleanImageGuard(row?.settings ?? {});
  settingsCache.set(guildId, s);
  return s;
}

// Pictures uploaded on the dashboard live in our own database; read them
// straight from there. Anything else is downloaded.
async function loadPicture(url: string): Promise<Buffer> {
  const own = /\/img\/([A-Za-z0-9_-]+)\.(png|jpg|gif|webp)$/i.exec(url);
  if (own) {
    const row = await prisma.uploadedImage.findUnique({ where: { id: own[1] }, select: { data: true } });
    if (row) return Buffer.from(row.data);
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`picture download failed: ${res.status}`);
  const len = Number(res.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) throw new Error("picture too large");
  return Buffer.from(await res.arrayBuffer());
}

// 64-bit difference hash: shrink to 9x8 gray and compare each pixel with its
// right-hand neighbour. Similar-looking pictures give nearly the same bits,
// so size changes and Discord's recompression barely move it.
export async function pictureFingerprint(buf: Buffer): Promise<string> {
  const { data, info } = await sharp(buf, { animated: false, limitInputPixels: 60_000_000 })
    .flatten({ background: "#ffffff" })
    .grayscale()
    .resize(9, 8, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  const px = (x: number, y: number) => data[(y * 9 + x) * ch];
  let bits = "";
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += px(x, y) > px(x + 1, y) ? "1" : "0";
  return bits;
}

async function refFingerprint(url: string): Promise<string | null> {
  const hit = refCache.get(url);
  if (hit) return hit;
  try {
    const fp = await pictureFingerprint(await loadPicture(url));
    refCache.set(url, fp);
    return fp;
  } catch (err) {
    console.error("[image-guard] couldn't read an approved picture:", url, err instanceof Error ? err.message : err);
    return null;
  }
}

// Reads the words on a picture with AI. null = couldn't (no key, budget
// paused, error), which never deletes anything on its own.
async function readWords(buf: Buffer, client: Client | null, guildId: string): Promise<string | null> {
  if ((await aiBudgetState()) === "pause") return null;
  const jpeg = await sharp(buf, { animated: false }).flatten({ background: "#ffffff" }).resize(1024, 1024, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();
  const r = await askClaudeTurns(
    "You read text in pictures. Reply with only the text you can read in the picture, exactly as written. If there is no readable text, reply NONE.",
    [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg.toString("base64") } },
          { type: "text", text: "What text is in this picture?" },
        ],
      },
    ],
    { maxTokens: 300 }
  );
  if (client) void recordAiModeration(client, guildId, r.usage, false);
  if (!r.ok) return null;
  return r.text.trim() === "NONE" ? "" : r.text.trim();
}

// The whole decision for one picture. Used by the bot and the dashboard's
// Test a picture box.
export async function checkPicture(buf: Buffer, s: ImageGuardSettings, guildId: string, client: Client | null): Promise<ImageGuardVerdict> {
  const v: ImageGuardVerdict = { keep: true, distance: null, closest: null, wordsRead: null, wordsFound: null, notes: [] };

  if (imageGuardUsesLook(s.mode)) {
    if (!s.approved.length) {
      v.notes.push("No approved picture is set, so looks weren't checked.");
    } else {
      const fp = await pictureFingerprint(buf);
      for (const url of s.approved) {
        const ref = await refFingerprint(url);
        if (!ref) continue;
        const d = fingerprintDistance(fp, ref);
        if (v.distance === null || d < v.distance) {
          v.distance = d;
          v.closest = url;
        }
      }
      if (v.distance === null) v.notes.push("The approved pictures couldn't be loaded, so looks weren't checked.");
      else if (v.distance > s.strictness) {
        v.keep = false;
        v.notes.push(`Doesn't look like an approved picture (${v.distance} of 64 different, ${s.strictness} allowed).`);
      } else v.notes.push(`Looks like an approved picture (${v.distance} of 64 different).`);
    }
  }

  if (imageGuardUsesWords(s.mode)) {
    if (!s.words.trim()) {
      v.notes.push("No wording is set, so words weren't checked.");
    } else {
      const read = await readWords(buf, client, guildId).catch(() => null);
      if (read === null) {
        v.notes.push("The words couldn't be read (AI unavailable), so words weren't checked.");
      } else {
        v.wordsRead = read;
        v.wordsFound = guardWordsFound(read, s.words);
        if (!v.wordsFound) {
          v.keep = false;
          v.notes.push(`The wording "${s.words}" isn't on it.`);
        } else v.notes.push(`The wording "${s.words}" is on it.`);
      }
    }
  }
  return v;
}

export async function testImageGuard(guildId: string, buf: Buffer, client: Client | null): Promise<ImageGuardVerdict> {
  return checkPicture(buf, await settingsFor(guildId), guildId, client);
}

const isPicture = (a: { contentType: string | null; name: string }) =>
  (a.contentType ?? "").startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|avif|heic)$/i.test(a.name);

/** Returns true when it deleted the message, so nothing else acts on it. */
export async function handleImageGuard(message: Message): Promise<boolean> {
  const guildId = message.guildId;
  if (!guildId || message.author.bot) return false;
  const pictures = [...message.attachments.values()].filter(isPicture);
  if (!pictures.length) return false;
  if (!(await isModuleEnabled(guildId, "IMAGE_GUARD"))) return false;

  const s = await settingsFor(guildId);
  const ch = message.channel;
  const parentId = "parentId" in ch ? ch.parentId : null;
  if (!s.channelIds.includes(message.channelId) && !(parentId && s.channelIds.includes(parentId))) return false;

  const member = message.member;
  if (member) {
    if (s.exemptRoleIds.some((id) => member.roles.cache.has(id))) return false;
    if (s.staffExempt && member.permissions.has(PermissionFlagsBits.ManageMessages)) return false;
  }

  let bad: ImageGuardVerdict | null = null;
  for (const p of pictures) {
    try {
      if (p.size > MAX_BYTES) {
        bad = { keep: false, distance: null, closest: null, wordsRead: null, wordsFound: null, notes: ["The picture is too large to check."] };
        break;
      }
      const v = await checkPicture(await loadPicture(p.url), s, guildId, message.client);
      if (!v.keep) {
        bad = v;
        break;
      }
    } catch (err) {
      // A picture we can't read is left alone rather than deleting by mistake.
      console.error("[image-guard] couldn't check a picture:", err instanceof Error ? err.message : err);
    }
  }
  if (!bad) return false;

  try {
    await message.delete();
  } catch (err) {
    console.error("[image-guard] couldn't delete (needs Manage Messages):", err instanceof Error ? err.message : err);
    return false;
  }

  if (s.warn && isSendableChannel(ch)) {
    const notice = await ch
      .send({ content: s.warnText.replaceAll("{user}", `<@${message.author.id}>`), allowedMentions: { users: [message.author.id] } })
      .catch(() => null);
    if (notice) setTimeout(() => notice.delete().catch(() => null), s.warnSeconds * 1000);
  }

  if (s.logChannelId) {
    const log = await message.client.channels.fetch(s.logChannelId).catch(() => null);
    if (isSendableChannel(log)) {
      const embed = new EmbedBuilder()
        .setColor(0xed4245)
        .setTitle("🖼️ Image Guard removed a picture")
        .setDescription(`From <@${message.author.id}> in <#${message.channelId}>\n${bad.notes.map((n) => `• ${n}`).join("\n")}`)
        .setTimestamp();
      if (bad.wordsRead) embed.addFields({ name: "Words it read", value: bad.wordsRead.slice(0, 1000) });
      await log.send({ embeds: [embed], allowedMentions: { parse: [] } }).catch(() => null);
    }
  }
  return true;
}

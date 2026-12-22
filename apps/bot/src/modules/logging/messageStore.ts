import type { Message, PartialMessage } from "discord.js";
import { prisma } from "../../lib/prisma";
import { loggingConfig, isIgnoredChannel } from "./logSink";

// A copy of every message in servers that log edits or deletes. Discord only
// sends the new text when a message is edited, and nothing when it's
// deleted, and Spartacus's own memory only holds recent messages until it
// restarts. These copies let the logs show the old text no matter what.

export const MESSAGE_COPY_DAYS = 90;

export interface SavedFile {
  id: string;
  name: string;
  url: string;
  size: number;
}

export interface MessageCopy {
  id: string;
  guildId: string;
  channelId: string;
  authorId: string;
  authorName: string;
  authorAvatar: string | null;
  authorBot: boolean;
  content: string;
  attachments: SavedFile[];
  embedCount: number;
  embedTitle: string | null;
  replyTo: string | null;
  sentAt: number;
}

function copyOf(m: Message): MessageCopy {
  return {
    id: m.id,
    guildId: m.guildId!,
    channelId: m.channelId,
    authorId: m.author.id,
    authorName: (m.member?.displayName ?? m.author.globalName ?? m.author.username).slice(0, 100),
    authorAvatar: m.author.displayAvatarURL(),
    authorBot: m.author.bot,
    content: m.content ?? "",
    attachments: [...m.attachments.values()].map((a) => ({ id: a.id, name: a.name, url: a.url, size: a.size })),
    embedCount: m.embeds.length,
    embedTitle: m.embeds[0]?.title?.slice(0, 200) ?? null,
    replyTo: m.reference?.messageId ? `https://discord.com/channels/${m.guildId}/${m.reference.channelId}/${m.reference.messageId}` : null,
    sentAt: m.createdTimestamp,
  };
}

function rowOf(c: MessageCopy) {
  return { ...c, attachments: c.attachments as unknown as object, sentAt: new Date(c.sentAt) };
}

type Row = Awaited<ReturnType<typeof prisma.savedMessage.findUnique>>;
function fromRow(r: NonNullable<Row>): MessageCopy {
  return { ...r, attachments: Array.isArray(r.attachments) ? (r.attachments as unknown as SavedFile[]) : [], sentAt: r.sentAt.getTime() };
}

async function wantsCopies(guildId: string, channelId: string, isBot: boolean) {
  const config = await loggingConfig(guildId);
  if (!config || !(config.logEdits || config.logDeletes || config.logBulkDeletes)) return false;
  if (isIgnoredChannel(config, channelId)) return false;
  if (isBot && config.ignoreBots) return false;
  return true;
}

// New messages are written in small batches, a few seconds apart.
const pending = new Map<string, MessageCopy>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!pending.size) return;
  const batch = [...pending.values()];
  pending.clear();
  await prisma.savedMessage.createMany({ data: batch.map(rowOf), skipDuplicates: true }).catch((err) => console.warn("[messageStore] save failed:", err?.message ?? err));
  void prune();
}
process.once("SIGTERM", () => void flush());

export async function saveMessage(m: Message) {
  if (!m.guildId || !m.author || m.system) return;
  if (!(await wantsCopies(m.guildId, m.channelId, m.author.bot))) return;
  pending.set(m.id, copyOf(m));
  if (pending.size >= 200) void flush();
  else if (!timer) timer = setTimeout(() => void flush(), 3000);
}

export async function getSaved(id: string): Promise<MessageCopy | null> {
  const p = pending.get(id);
  if (p) return p;
  const row = await prisma.savedMessage.findUnique({ where: { id } }).catch(() => null);
  return row ? fromRow(row) : null;
}

export async function getSavedMany(ids: string[]): Promise<Map<string, MessageCopy>> {
  const out = new Map<string, MessageCopy>();
  const missing: string[] = [];
  for (const id of ids) {
    const p = pending.get(id);
    if (p) out.set(id, p);
    else missing.push(id);
  }
  for (let i = 0; i < missing.length; i += 500) {
    const rows = await prisma.savedMessage.findMany({ where: { id: { in: missing.slice(i, i + 500) } } }).catch(() => []);
    for (const r of rows) out.set(r.id, fromRow(r));
  }
  return out;
}

// After an edit the copy holds the new text, ready for the next edit.
export async function updateSaved(m: Message | PartialMessage) {
  if (m.partial || !m.guildId || !m.author) return;
  if (!(await wantsCopies(m.guildId, m.channelId, m.author.bot))) return;
  const copy = copyOf(m as Message);
  if (pending.has(m.id)) {
    pending.set(m.id, copy);
    return;
  }
  const row = rowOf(copy);
  await prisma.savedMessage
    .upsert({ where: { id: m.id }, create: { ...row, editedAt: new Date() }, update: { content: row.content, attachments: row.attachments, embedCount: row.embedCount, embedTitle: row.embedTitle, authorName: row.authorName, editedAt: new Date() } })
    .catch(() => null);
}

// Kept after a delete (until it ages out) so "Repost it" still works.
export async function markDeleted(ids: string[]) {
  if (!ids.length) return;
  if (ids.some((id) => pending.has(id))) await flush();
  await prisma.savedMessage.updateMany({ where: { id: { in: ids } }, data: { deletedAt: new Date() } }).catch(() => null);
}

let lastPrune = 0;
async function prune() {
  if (Date.now() - lastPrune < 6 * 3600_000) return;
  lastPrune = Date.now();
  await prisma.savedMessage.deleteMany({ where: { sentAt: { lt: new Date(Date.now() - MESSAGE_COPY_DAYS * 86_400_000) } } }).catch(() => null);
}

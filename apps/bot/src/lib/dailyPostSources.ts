import type { Client } from "discord.js";
import {
  cleanAiQuestion,
  dailyPostKey,
  firstUnseen,
  parseDummyQuote,
  parseWouldYouRather,
  parseZenQuotes,
  type DailyPostItem,
  type DailyPostKind,
} from "@spartacus/shared";
import { prisma } from "./prisma";
import { askClaude } from "./ai";
import { aiBudgetState, recordAiDailyPost } from "./aiUsage";

// "Get new ones from the internet" for Quote / Question of the Day. Each
// source is tried in turn; anything this server has posted before is skipped.

export type InternetPick = { item: DailyPostItem; source: "internet" | "ai" };

async function getJson(url: string): Promise<unknown> {
  try {
    const res = await globalThis.fetch(url, { headers: { "User-Agent": "DiscordBot (daily posts)", Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

async function seenKeys(guildId: string, kind: DailyPostKind): Promise<Set<string>> {
  const rows = await prisma.dailyPostHistory.findMany({ where: { guildId, kind }, select: { key: true } });
  return new Set(rows.map((r) => r.key));
}

async function newQuote(seen: Set<string>): Promise<DailyPostItem | null> {
  // ZenQuotes gives 50 random quotes at once.
  const zen = firstUnseen(parseZenQuotes(await getJson("https://zenquotes.io/api/quotes")), seen);
  if (zen) return zen;
  for (let i = 0; i < 5; i++) {
    const one = firstUnseen(parseDummyQuote(await getJson("https://dummyjson.com/quotes/random")), seen);
    if (one) return one;
  }
  return null;
}

const QUESTION_SYSTEM =
  "You write the Question of the Day for a friendly gaming and streaming Discord community. " +
  "Reply with exactly one short, fun, open question that's easy for anyone to answer and gets people talking. " +
  "Keep it safe for all ages: nothing political, religious, sexual, or about money or health. " +
  "Reply with only the question, nothing else.";

async function aiQuestion(client: Client, guildId: string, seen: Set<string>): Promise<DailyPostItem | null> {
  if (!process.env.ANTHROPIC_API_KEY?.trim()) return null;
  if ((await aiBudgetState().catch(() => "ok")) === "pause") return null;
  const recent = await prisma.dailyPostHistory.findMany({ where: { guildId, kind: "QUESTION" }, orderBy: { postedAt: "desc" }, take: 60, select: { text: true } });
  const avoid = recent.length ? `Don't repeat or closely copy any of these, which were already asked:\n${recent.map((r) => `- ${r.text}`).join("\n")}` : "";
  const topic = ["games", "streaming", "food", "movies and shows", "music", "travel", "hobbies", "childhood", "would you rather", "hypotheticals", "goals", "favorites", "tech", "sports", "weekend plans"][Math.floor(Math.random() * 15)];

  for (let tries = 0; tries < 2; tries++) {
    const r = await askClaude(QUESTION_SYSTEM, `Write today's question. Topic idea: ${topic}.\n${avoid}`, 200);
    void recordAiDailyPost(client, guildId, r.usage, !r.text);
    const text = r.text ? cleanAiQuestion(r.text) : null;
    if (text && !seen.has(dailyPostKey(text))) return { text };
  }
  return null;
}

async function wouldYouRather(seen: Set<string>): Promise<DailyPostItem | null> {
  for (let i = 0; i < 6; i++) {
    const one = firstUnseen(parseWouldYouRather(await getJson("https://api.truthordarebot.xyz/v1/wyr?rating=pg")), seen);
    if (one) return one;
  }
  return null;
}

/** A quote or question this server has never posted, or null when every source failed. */
export async function pickFromInternet(client: Client, guildId: string, kind: DailyPostKind): Promise<InternetPick | null> {
  const seen = await seenKeys(guildId, kind);
  if (kind === "QUOTE") {
    const item = await newQuote(seen);
    return item ? { item, source: "internet" } : null;
  }
  const ai = await aiQuestion(client, guildId, seen);
  if (ai) return { item: ai, source: "ai" };
  const wyr = await wouldYouRather(seen);
  return wyr ? { item: wyr, source: "internet" } : null;
}

/** Remembers a posted quote or question, so it never posts again from the internet. */
export async function rememberDailyPost(guildId: string, kind: DailyPostKind, item: DailyPostItem, source: string) {
  const key = dailyPostKey(item.text);
  if (!key) return;
  await prisma.dailyPostHistory
    .upsert({
      where: { guildId_kind_key: { guildId, kind, key } },
      create: { guildId, kind, key, text: item.text.slice(0, 1500), author: item.author ?? null, source },
      update: { postedAt: new Date() },
    })
    .catch(() => null);
}

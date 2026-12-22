import type { AutoModerationActionExecution } from "discord.js";

// The audit log says AutoMod blocked a message but not what it caught.
// Discord sends that only once, in a separate event at the moment it acts,
// so it's held here for a little while for the audit log post to pick up.

export interface AutoModHit {
  ruleId: string;
  ruleName: string | null;
  matchedContent: string | null; // the word(s) in their message that set it off
  matchedKeyword: string | null; // the entry in the rule's word list
  content: string; // their whole message
  channelId: string | null;
  at: number;
}

const KEEP_MS = 60_000;
const hits = new Map<string, AutoModHit[]>(); // guildId:userId → newest last

export function rememberAutoModHit(e: AutoModerationActionExecution) {
  const key = `${e.guild.id}:${e.userId}`;
  const list = (hits.get(key) ?? []).filter((h) => Date.now() - h.at < KEEP_MS);
  // Each action (block, alert, timeout) sends its own copy of the same hit.
  if (!list.some((h) => h.ruleId === e.ruleId && h.content === e.content && h.matchedContent === e.matchedContent)) {
    list.push({
      ruleId: e.ruleId,
      ruleName: e.autoModerationRule?.name ?? null,
      matchedContent: e.matchedContent,
      matchedKeyword: e.matchedKeyword,
      content: e.content,
      channelId: e.channelId,
      at: Date.now(),
    });
  }
  hits.set(key, list.slice(-10));
  if (hits.size > 2000) hits.delete(hits.keys().next().value!);
}

// The audit entry and the event can arrive in either order, so this waits a
// few seconds for the event if it isn't here yet.
export async function findAutoModHit(guildId: string, userId: string, ruleName?: string, channelId?: string, waitMs = 4000): Promise<AutoModHit | null> {
  const until = Date.now() + waitMs;
  for (;;) {
    const list = (hits.get(`${guildId}:${userId}`) ?? []).filter((h) => Date.now() - h.at < KEEP_MS);
    const match =
      [...list].reverse().find((h) => (!ruleName || !h.ruleName || h.ruleName === ruleName) && (!channelId || !h.channelId || h.channelId === channelId)) ?? null;
    if (match || Date.now() >= until) return match;
    await new Promise((r) => setTimeout(r, 300));
  }
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const code = (s: string) => `\`${s.replace(/`/g, "ˋ")}\``;

export function autoModHitLines(h: AutoModHit): string[] {
  const lines: string[] = [];
  if (h.matchedContent) lines.push(`**Word caught:** ${code(clip(h.matchedContent, 200))}`);
  if (h.matchedKeyword && h.matchedKeyword !== h.matchedContent) lines.push(`**Matched list entry:** ${code(clip(h.matchedKeyword, 200))}`);
  if (!h.matchedContent && !h.matchedKeyword) lines.push("**Word caught:** *(Discord didn't say: this rule type doesn't match single words, e.g. spam or mention limits)*");
  if (h.content) lines.push(`**Their message:** ${clip(h.content, 1500)}`);
  return lines;
}

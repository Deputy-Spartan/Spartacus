import { EmbedBuilder, PermissionFlagsBits, type Message } from "discord.js";
import { logError } from "@spartacus/db";
import { logCase } from "../../lib/cases";
import { guardConfig, sendStaffAlert } from "./config";

// Scam link blocker: deletes known phishing / fake "free Nitro" links and
// times out whoever posted them (usually a hacked account), while normal
// links go through. The known-scam list is a public one that's kept up to
// date, fetched every 6 hours; fake look-alikes of Discord and Steam are
// caught even before they're on it.

const LIST_URL = "https://raw.githubusercontent.com/nikolaischunk/discord-phishing-links/main/domain-list.json";
let known = new Set<string>();
let fetchedAt = 0;
let fetching: Promise<void> | null = null;

async function refresh() {
  if (Date.now() - fetchedAt < 6 * 3600_000 || fetching) return fetching ?? undefined;
  fetching = (async () => {
    try {
      const res = await fetch(LIST_URL, { signal: AbortSignal.timeout(15_000) });
      if (res.ok) {
        const body = (await res.json()) as { domains?: unknown };
        if (Array.isArray(body.domains)) known = new Set(body.domains.filter((d): d is string => typeof d === "string").map((d) => d.toLowerCase()));
      }
    } catch (err) {
      logError("bot", err);
    } finally {
      fetchedAt = Date.now();
      fetching = null;
    }
  })();
  return fetching;
}

// Real sites that look like the fake ones.
const REAL = [
  "discord.com", "discord.gg", "discordapp.com", "discordapp.net", "discord.media", "discord.new", "discord.gift", "discord.dev", "discordstatus.com", "discord.co",
  "steamcommunity.com", "steampowered.com", "store.steampowered.com", "steamstatic.com", "steam.tv",
  "disboard.org", "discords.com", "discordbotlist.com", "discordservers.com", "discord.me", "discord.st",
];

const isReal = (d: string) => REAL.some((r) => d === r || d.endsWith(`.${r}`));

// "dlscord-gift.com" and "disc0rd-nitro.ru" read as "discord…" once numbers
// that stand in for letters are swapped back.
const squash = (d: string) =>
  d
    .toLowerCase()
    .replace(/0/g, "o")
    .replace(/[1|]/g, "i")
    .replace(/3/g, "e")
    .replace(/[^a-z]/g, "");

function distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return row[b.length];
}

// A misspelling of word somewhere in text (1-2 letters off), but not the word itself.
export function misspells(text: string, word: string) {
  if (text.includes(word)) return false;
  for (let len = word.length - 1; len <= word.length + 1; len++) {
    for (let i = 0; i + len <= text.length; i++) {
      const d = distance(text.slice(i, i + len), word);
      if (d >= 1 && d <= (word.length > 10 ? 2 : 1)) return true;
    }
  }
  return false;
}

const BAIT = /(nitro|gift|free|claim|drop|promo|reward)/;

export function isScamDomain(domain: string, list: Set<string> = known): boolean {
  const d = domain.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  if (!d || isReal(d)) return false;
  // On the list, or a subdomain of something on it.
  const parts = d.split(".");
  for (let i = 0; i < parts.length - 1; i++) if (list.has(parts.slice(i).join("."))) return true;
  const s = squash(parts.slice(0, -1).join(".")); // the name without .com / .ru
  if (misspells(s, "discord") || misspells(s, "discordapp")) return true;
  if (s.includes("discord") && BAIT.test(s)) return true;
  if (s.includes("steamcommunity") || misspells(s, "steamcommunity") || misspells(s, "steampowered")) return true;
  if (s.includes("nitro") && BAIT.test(s.replace("nitro", ""))) return true;
  return false;
}
export function domainsIn(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\bhttps?:\/\/([^\s/<>"')]+)/gi)) {
    const host = m[1].split("@").pop()!.split(":")[0];
    if (host) out.add(host.toLowerCase());
  }
  return [...out];
}

export async function onMessageScam(message: Message) {
  if (!message.inGuild() || message.author.bot || !message.content.includes("http")) return;
  const config = await guardConfig(message.guildId);
  if (!config?.scamBlock) return;
  if (message.member?.permissions.has(PermissionFlagsBits.ManageMessages)) return;
  void refresh();
  const bad = domainsIn(message.content).filter((d) => isScamDomain(d));
  if (!bad.length) return;

  await message.delete().catch(() => null);
  const mins = Math.max(0, Math.min(40320, config.scamTimeoutMinutes));
  const member = message.member;
  let timedOut = false;
  if (mins && member?.moderatable) {
    timedOut = !!(await member.timeout(mins * 60_000, "Posted a scam link").catch(() => null));
    if (timedOut) await logCase({ guildId: message.guildId, userId: member.id, action: "MUTE", reason: `Posted a scam link: ${bad[0]} (${mins}m)`, moderatorId: message.client.user.id, client: message.client }).catch(() => null);
  }
  const note = await message.channel
    .send({ content: `🛡️ Removed a scam link from <@${message.author.id}>. Don't click links promising free Nitro or skins.`, allowedMentions: { parse: [] } })
    .catch(() => null);
  if (note) setTimeout(() => void note.delete().catch(() => null), 15_000);

  await sendStaffAlert(message.client, config, {
    embeds: [
      new EmbedBuilder()
        .setColor(0xef4444)
        .setTitle("🛡️ Scam link removed")
        .setDescription(
          [
            `**From:** <@${message.author.id}> (${message.author.username})`,
            `**Channel:** <#${message.channelId}>`,
            `**Link:** \`${bad.join("`, `")}\``,
            timedOut ? `**Timed out:** ${mins} min (their account may be hacked)` : mins ? "Couldn't time them out (their role is above Spartacus)." : "",
            "",
            `**Message:** ${message.content.slice(0, 800)}`,
          ]
            .filter((l) => l !== "")
            .join("\n"),
        )
        .setTimestamp(),
    ],
  });
}

export function startScamListRefresh() {
  void refresh();
}

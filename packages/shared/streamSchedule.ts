// Stream Schedule module: streamers set up once (socials, usual game, title,
// start time and length), saved games, and the slots made from them.
import { SCHEDULE_PLATFORMS, type SchedulePlatform, type SlotPlatform } from "./streamExtras";

export const SOCIAL_TYPES = ["kick", "twitch", "youtube", "tiktok", "x", "instagram", "facebook", "discord", "website", "other"] as const;
export type SocialType = (typeof SOCIAL_TYPES)[number];
export const SOCIAL_INFO: Record<SocialType, { name: string; color: string; icon: string; base: string }> = {
  kick: { name: "Kick", color: "#53FC18", icon: "K", base: "https://kick.com/" },
  twitch: { name: "Twitch", color: "#9146FF", icon: "T", base: "https://twitch.tv/" },
  youtube: { name: "YouTube", color: "#FF3B30", icon: "▶", base: "https://youtube.com/@" },
  tiktok: { name: "TikTok", color: "#25F4EE", icon: "♪", base: "https://tiktok.com/@" },
  x: { name: "X / Twitter", color: "#E6ECF8", icon: "X", base: "https://x.com/" },
  instagram: { name: "Instagram", color: "#E1306C", icon: "◎", base: "https://instagram.com/" },
  facebook: { name: "Facebook", color: "#1877F2", icon: "f", base: "https://facebook.com/" },
  discord: { name: "Discord", color: "#5865F2", icon: "D", base: "https://discord.gg/" },
  website: { name: "Website", color: "#FFB547", icon: "🌐", base: "https://" },
  other: { name: "Other", color: "#8A96B2", icon: "🔗", base: "https://" },
};
/** Socials that can be a stream's watch link on the schedule. */
export const isLiveSocial = (t: string): t is SchedulePlatform => (SCHEDULE_PLATFORMS as readonly string[]).includes(t);

export interface StreamerSocial {
  type: SocialType;
  url: string;
  live: boolean; // a watch link on the schedule (stream platforms only)
}

export const STREAMER_COLORS = ["#FF7A1A", "#4DA3FF", "#36D399", "#E1306C", "#FFB547", "#B48CFF", "#F05D78", "#25F4EE"] as const;

/** A link from whatever was typed: a full link, a bare site, or just a username. */
export function streamerSocialUrl(type: SocialType, raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v.slice(0, 200);
  if (/^[\w-]+(\.[\w-]+)+(\/.*)?$/i.test(v)) return `https://${v}`.slice(0, 200);
  return `${SOCIAL_INFO[type].base}${v.replace(/^@/, "")}`.slice(0, 200);
}

export function cleanSocials(v: unknown): StreamerSocial[] {
  if (!Array.isArray(v)) return [];
  const out: StreamerSocial[] = [];
  for (const raw of v.slice(0, 15)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const type = (SOCIAL_TYPES as readonly string[]).includes(r.type as string) ? (r.type as SocialType) : "other";
    const url = typeof r.url === "string" ? streamerSocialUrl(type, r.url) : null;
    if (!url || !/^https?:\/\/[^\s]+$/i.test(url)) continue;
    out.push({ type, url, live: isLiveSocial(type) && r.live !== false });
  }
  return out;
}

/** The schedule's watch links for a streamer, with the game as each one's category. */
export function slotPlatformsFor(socials: StreamerSocial[], game: string | null): SlotPlatform[] {
  const out: SlotPlatform[] = [];
  for (const s of socials) {
    if (!s.live || !isLiveSocial(s.type) || out.some((p) => p.platform === s.type)) continue;
    out.push({ platform: s.type, link: s.url, category: game });
  }
  return out;
}

/** Saved games: newest first, no repeats (ignoring case), at most 40. */
export function rememberGame(games: string[], game: string | null | undefined): string[] {
  const g = (game ?? "").trim().slice(0, 80);
  if (!g) return games;
  return [g, ...games.filter((x) => x.toLowerCase() !== g.toLowerCase())].slice(0, 40);
}
export function cleanGames(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  let out: string[] = [];
  for (const g of [...v].reverse()) if (typeof g === "string") out = rememberGame(out, g);
  return out;
}

/** Common start times for quick picks, in minutes after midnight. */
export const SCHEDULE_QUICK_TIMES = [12, 14, 16, 18, 19, 20, 21, 22, 23].map((h) => h * 60);
/** How far ahead the planner goes: this week and 4 more (about a month). */
export const SCHEDULE_PLAN_WEEKS = 5;

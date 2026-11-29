// Stream Schedule module: streamers set up once (socials, usual game, title,
// start time and length), saved games, and the slots made from them.
import { SCHEDULE_PLATFORMS, type SchedulePlatform, type SlotPlatform } from "./streamExtras";

export const SOCIAL_TYPES = [
  "kick", "twitch", "youtube", "tiktok", "facebook", "x", "instagram", "threads", "bluesky", "snapchat", "discord", "patreon", "kofi", "linktree", "website", "other",
] as const;
export type SocialType = (typeof SOCIAL_TYPES)[number];
export interface SocialInfo {
  name: string;
  color: string;
  icon: string;
  prefix: string; // filled in for you, e.g. "kick.com/"; "https://" for a full address
  ask: string; // what to type
  placeholder: string;
  ok: RegExp; // a valid username / handle / code
  why: string; // shown when it isn't valid
  host?: RegExp; // finds the username in a pasted link
  full?: boolean; // the whole address is typed (Website, Other)
  many?: boolean; // can be added more than once
}
const ADDRESS = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+(\/\S*)?$/;
export const SOCIAL_INFO: Record<SocialType, SocialInfo> = {
  kick: { name: "Kick", color: "#53FC18", icon: "K", prefix: "kick.com/", ask: "Kick username", placeholder: "DeputySpartan", ok: /^[A-Za-z0-9_]{1,30}$/, why: "Letters, numbers and _ only.", host: /kick\.com\/([^/?#\s]+)/i },
  twitch: { name: "Twitch", color: "#9146FF", icon: "T", prefix: "twitch.tv/", ask: "Twitch username", placeholder: "deputyspartan", ok: /^[A-Za-z0-9_]{3,25}$/, why: "3 to 25 letters, numbers or _.", host: /twitch\.tv\/([^/?#\s]+)/i },
  youtube: { name: "YouTube", color: "#FF3B30", icon: "▶", prefix: "youtube.com/@", ask: "Channel handle (after the @)", placeholder: "DeputySpartan", ok: /^[A-Za-z0-9._-]{3,30}$/, why: "3 to 30 letters, numbers, dots, - or _.", host: /youtube\.com\/@([^/?#\s]+)/i },
  tiktok: { name: "TikTok", color: "#000000", icon: "♪", prefix: "tiktok.com/@", ask: "TikTok username", placeholder: "deputyspartan", ok: /^[A-Za-z0-9._]{2,24}$/, why: "Letters, numbers, dots or _ only.", host: /tiktok\.com\/@([^/?#\s]+)/i },
  facebook: { name: "Facebook", color: "#1877F2", icon: "f", prefix: "facebook.com/", ask: "Page or profile name", placeholder: "DeputySpartanGaming", ok: /^[A-Za-z0-9.]{5,50}$/, why: "Letters, numbers and dots only (at least 5).", host: /facebook\.com\/([^/?#\s]+)/i },
  x: { name: "X / Twitter", color: "#000000", icon: "X", prefix: "x.com/", ask: "X handle (without the @)", placeholder: "DeputySpartan", ok: /^[A-Za-z0-9_]{1,15}$/, why: "Up to 15 letters, numbers or _.", host: /(?:x|twitter)\.com\/([^/?#\s]+)/i },
  instagram: { name: "Instagram", color: "#E4405F", icon: "◎", prefix: "instagram.com/", ask: "Instagram username", placeholder: "deputyspartan", ok: /^[A-Za-z0-9._]{1,30}$/, why: "Letters, numbers, dots or _ only.", host: /instagram\.com\/([^/?#\s]+)/i },
  threads: { name: "Threads", color: "#000000", icon: "@", prefix: "threads.net/@", ask: "Threads username", placeholder: "deputyspartan", ok: /^[A-Za-z0-9._]{1,30}$/, why: "Same as their Instagram name.", host: /threads\.(?:net|com)\/@([^/?#\s]+)/i },
  bluesky: { name: "Bluesky", color: "#1185FE", icon: "🦋", prefix: "bsky.app/profile/", ask: "Handle, like name.bsky.social", placeholder: "deputy.bsky.social", ok: /^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/, why: "The full handle, like name.bsky.social.", host: /bsky\.app\/profile\/([^/?#\s]+)/i },
  snapchat: { name: "Snapchat", color: "#FFFC00", icon: "👻", prefix: "snapchat.com/add/", ask: "Snapchat username", placeholder: "deputyspartan", ok: /^[A-Za-z0-9._-]{3,15}$/, why: "3 to 15 letters, numbers, dots, - or _.", host: /snapchat\.com\/add\/([^/?#\s]+)/i },
  discord: { name: "Discord server", color: "#5865F2", icon: "D", prefix: "discord.gg/", ask: "Invite code (after discord.gg/)", placeholder: "outpost", ok: /^[A-Za-z0-9-]{2,30}$/, why: "Just the code, like abc123.", host: /discord(?:\.gg|(?:app)?\.com\/invite)\/([^/?#\s]+)/i },
  patreon: { name: "Patreon", color: "#FF424D", icon: "P", prefix: "patreon.com/", ask: "Patreon name", placeholder: "deputyspartan", ok: /^[A-Za-z0-9_]{1,64}$/, why: "Letters, numbers and _ only.", host: /patreon\.com\/([^/?#\s]+)/i },
  kofi: { name: "Ko-fi", color: "#29ABE0", icon: "☕", prefix: "ko-fi.com/", ask: "Ko-fi name", placeholder: "deputyspartan", ok: /^[A-Za-z0-9_]{1,40}$/, why: "Letters, numbers and _ only.", host: /ko-fi\.com\/([^/?#\s]+)/i },
  linktree: { name: "Linktree", color: "#43E660", icon: "🌲", prefix: "linktr.ee/", ask: "Linktree name", placeholder: "deputyspartan", ok: /^[A-Za-z0-9._]{1,30}$/, why: "Letters, numbers, dots or _ only.", host: /linktr\.ee\/([^/?#\s]+)/i },
  website: { name: "Website", color: "#FFB547", icon: "🌐", prefix: "https://", ask: "Web address", placeholder: "outpostgaming.gg", ok: ADDRESS, why: "A web address, like mysite.com.", full: true },
  other: { name: "Other link", color: "#8A96B2", icon: "🔗", prefix: "https://", ask: "Any link", placeholder: "example.com/me", ok: ADDRESS, why: "A web address, like example.com/me.", full: true, many: true },
};

/** Just the part someone types (username, handle, code or address), from typed text or a pasted link. */
export function socialHandle(type: SocialType, raw: string): string {
  const info = SOCIAL_INFO[type];
  let v = raw.trim();
  if (info.full) return v.replace(/^https?:\/\//i, "");
  const m = info.host ? v.match(info.host) : null;
  if (m) {
    try {
      v = decodeURIComponent(m[1]);
    } catch {
      v = m[1];
    }
  }
  return v.replace(/^@/, "").replace(/\/+$/, "");
}
export const socialHandleOk = (type: SocialType, handle: string) => SOCIAL_INFO[type].ok.test(handle);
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
  const info = SOCIAL_INFO[type];
  const v = raw.trim();
  if (!v) return null;
  if (info.full) return (/^https?:\/\//i.test(v) ? v : `https://${v}`).slice(0, 200);
  // A link to some other page is kept as it is.
  if (/^https?:\/\//i.test(v) && !(info.host && info.host.test(v))) return v.slice(0, 200);
  const handle = socialHandle(type, v);
  return handle ? `https://${info.prefix}${handle}`.slice(0, 200) : null;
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

// ---- The calendar picture and buttons on the schedule post ----
export const CALENDAR_LAYOUTS = ["month", "two", "week"] as const;
export type CalendarLayout = (typeof CALENDAR_LAYOUTS)[number];
export const CALENDAR_LAYOUT_LABELS: Record<CalendarLayout, string> = { month: "Month (5 weeks)", two: "Next 2 weeks", week: "Next 7 days (big)" };
/** Days the picture covers: the month from this week's Monday, the others from today. */
export const CALENDAR_DAYS: Record<CalendarLayout, number> = { month: 35, two: 14, week: 7 };
export const CALENDAR_LOOKS = ["steel", "dark", "light"] as const;
export type CalendarLook = (typeof CALENDAR_LOOKS)[number];
export const CALENDAR_LOOK_LABELS: Record<CalendarLook, string> = { steel: "Steel", dark: "Dark", light: "Light" };
export const DAY_PICKERS = ["buttons", "dropdown", "off"] as const;
export type DayPicker = (typeof DAY_PICKERS)[number];
export const DAY_PICKER_LABELS: Record<DayPicker, string> = { buttons: "Day buttons", dropdown: "Pick a day dropdown", off: "Off" };
/** How many Discord events exist at a time. The next one is made as each finishes. */
export const SCHEDULE_EVENT_MODES = ["next", "each", "week", "all"] as const;
export type ScheduleEventMode = (typeof SCHEDULE_EVENT_MODES)[number];
export const SCHEDULE_EVENT_MODE_LABELS: Record<ScheduleEventMode, string> = {
  next: "Just the next stream",
  each: "Next stream for each streamer",
  week: "Next 7 days",
  all: "Every planned stream",
};
/** Where the calendar picture goes: inside the embed box, or attached to the message outside it. */
export const CALENDAR_PLACES = ["inside", "attached"] as const;
export type CalendarPlace = (typeof CALENDAR_PLACES)[number];
export const CALENDAR_PLACE_LABELS: Record<CalendarPlace, string> = { attached: "Attached (outside the box)", inside: "Inside the box" };
/** The public calendar page and phone-calendar feed for a server. */
export const schedulePageUrl = (apiBase: string, guildId: string) => `${apiBase.replace(/\/+$/, "")}/public/schedule/${guildId}`;
export const scheduleFeedUrl = (apiBase: string, guildId: string) => `${schedulePageUrl(apiBase, guildId)}/calendar.ics`;

/** Common start times for quick picks, in minutes after midnight. */
export const SCHEDULE_QUICK_TIMES = [12, 14, 16, 18, 19, 20, 21, 22, 23].map((h) => h * 60);
/** How far ahead the planner goes: this week and 4 more (about a month). */
export const SCHEDULE_PLAN_WEEKS = 5;

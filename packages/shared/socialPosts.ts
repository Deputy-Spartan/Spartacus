// New Posts: tells Discord when you post a new YouTube video or TikTok, and
// the Share button for any link. Pure helpers, shared by the bot, the API,
// the dashboard and the tests.

export type SocialFeedPlatform = "youtube" | "tiktok";
export type SocialLinkSite = "youtube" | "tiktok" | "kick" | "twitch" | "instagram" | "x" | "facebook" | "other";

export const SOCIAL_FEED_MAX = 10;
export const SOCIAL_MESSAGE_MAX = 1500;
export const SOCIAL_FEED_DEFAULT_MESSAGE = "🎬 New {site} from **{name}**!";
export const SOCIAL_SHARE_DEFAULT_MESSAGE = "🎬 New {site} post is up! Go show it some love.";
export const SOCIAL_TOKENS = ["{name}", "{title}", "{link}", "{site}"] as const;

export const SOCIAL_SITES: Record<SocialLinkSite, { name: string; emoji: string; color: number; watch: string }> = {
  youtube: { name: "YouTube", emoji: "▶️", color: 0xff0033, watch: "Watch on YouTube" },
  tiktok: { name: "TikTok", emoji: "🎵", color: 0x25f4ee, watch: "Watch on TikTok" },
  kick: { name: "Kick", emoji: "🟩", color: 0x53fc18, watch: "Watch on Kick" },
  twitch: { name: "Twitch", emoji: "🟪", color: 0x9146ff, watch: "Watch on Twitch" },
  instagram: { name: "Instagram", emoji: "📸", color: 0xe1306c, watch: "Open on Instagram" },
  x: { name: "X", emoji: "✖️", color: 0x1d9bf0, watch: "Open on X" },
  facebook: { name: "Facebook", emoji: "📘", color: 0x1877f2, watch: "Open on Facebook" },
  other: { name: "Link", emoji: "🔗", color: 0xf2b33d, watch: "Open link" },
};

// A web link someone pasted, cleaned up. Null when it isn't one.
export function cleanSocialLink(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let s = raw.trim();
  if (!s || s.length > 500) return null;
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    if (!u.hostname.includes(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function socialSiteOf(link: string): SocialLinkSite {
  let host = "";
  try {
    host = new URL(link).hostname.toLowerCase().replace(/^www\.|^m\.|^vm\.|^vt\./, "");
  } catch {
    return "other";
  }
  if (host === "youtube.com" || host === "youtu.be" || host.endsWith(".youtube.com")) return "youtube";
  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return "tiktok";
  if (host === "kick.com" || host.endsWith(".kick.com")) return "kick";
  if (host === "twitch.tv" || host.endsWith(".twitch.tv")) return "twitch";
  if (host === "instagram.com" || host.endsWith(".instagram.com")) return "instagram";
  if (host === "x.com" || host === "twitter.com") return "x";
  if (host === "facebook.com" || host === "fb.watch" || host.endsWith(".facebook.com")) return "facebook";
  return "other";
}

// What a post is called on its site, for {site}: "YouTube video", "TikTok".
export function socialSiteWord(site: SocialLinkSite, short = false): string {
  if (site === "youtube") return short ? "YouTube Short" : "YouTube video";
  if (site === "other") return "post";
  return SOCIAL_SITES[site].name;
}

export function fillSocialMessage(template: string, v: { name?: string | null; title?: string | null; link: string; site: string }): string {
  return template
    .replace(/\{name\}/g, v.name ?? "")
    .replace(/\{title\}/g, v.title ?? "")
    .replace(/\{link\}/g, v.link)
    .replace(/\{site\}/g, v.site)
    .trim()
    .slice(0, 2000);
}

// ---- YouTube ----

// What someone typed for their YouTube channel, turned into the page to look
// at: a channel id, an @handle, or a channel link.
export function youtubeChannelInput(raw: unknown): { channelId?: string; path?: string } | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;
  const id = s.match(/(UC[\w-]{22})/);
  if (id && (/^UC[\w-]{22}$/.test(s) || /\/channel\//.test(s))) return { channelId: id[1] };
  const handle = s.match(/(?:youtube\.com\/)?@([\w.-]{3,30})/i) ?? (/^[\w.-]{3,30}$/.test(s) ? [s, s] : null);
  if (handle) return { path: `@${handle[1]}` };
  const legacy = s.match(/youtube\.com\/(c|user)\/([\w.-]{1,100})/i);
  if (legacy) return { path: `${legacy[1]}/${legacy[2]}` };
  return null;
}

// The channel id on a YouTube channel page.
export function youtubeIdFromPage(html: string): string | null {
  const m =
    html.match(/<meta itemprop="identifier" content="(UC[\w-]{22})"/) ??
    html.match(/"externalId":"(UC[\w-]{22})"/) ??
    html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/) ??
    html.match(/"channelId":"(UC[\w-]{22})"/);
  return m ? m[1] : null;
}

export interface YouTubeItem {
  id: string;
  title: string;
  link: string;
  published: string;
  thumb: string | null;
  author: string | null;
}

const xmlText = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();

// The videos in a channel's feed (newest first), plus the channel's name.
export function parseYouTubeFeed(xml: string): { channel: string | null; items: YouTubeItem[] } {
  const head = xml.split("<entry>")[0] ?? "";
  const channel = head.match(/<title>([\s\S]*?)<\/title>/)?.[1];
  const items: YouTubeItem[] = [];
  for (const part of xml.split("<entry>").slice(1)) {
    const id = part.match(/<yt:videoId>([\w-]{6,20})<\/yt:videoId>/)?.[1];
    if (!id) continue;
    items.push({
      id,
      title: xmlText(part.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? ""),
      link: `https://www.youtube.com/watch?v=${id}`,
      published: part.match(/<published>([^<]+)<\/published>/)?.[1] ?? "",
      thumb: part.match(/<media:thumbnail url="([^"]+)"/)?.[1] ?? `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      author: (() => {
        const a = part.match(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>/)?.[1];
        return a ? xmlText(a) : null;
      })(),
    });
  }
  return { channel: channel ? xmlText(channel) : null, items };
}

// Which items are new since last time. The first check only remembers what's
// there (so old videos never flood the channel); after that, new ids that
// came out after the feed was added are posted, oldest first.
export function newSocialItems<T extends { id: string; published?: string | number | null }>(items: T[], seen: string[], firstCheck: boolean, since: Date | number): { fresh: T[]; seen: string[] } {
  const known = new Set(seen);
  const keep = [...items.map((i) => i.id), ...seen.filter((id) => !items.some((i) => i.id === id))].slice(0, 60);
  if (firstCheck) return { fresh: [], seen: keep };
  const after = typeof since === "number" ? since : since.getTime();
  const fresh = items
    .filter((i) => !known.has(i.id))
    .filter((i) => {
      const t = typeof i.published === "number" ? i.published : i.published ? Date.parse(i.published) : NaN;
      return !Number.isFinite(t) || t >= after - 60_000;
    })
    .reverse()
    .slice(-5);
  return { fresh, seen: keep };
}

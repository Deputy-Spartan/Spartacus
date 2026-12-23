import { randomBytes } from "node:crypto";
import fetch from "node-fetch";
import cron from "node-cron";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type Client } from "discord.js";
import type { SocialFeed } from "@prisma/client";
import {
  SOCIAL_SITES,
  fillSocialMessage,
  newSocialItems,
  parseYouTubeFeed,
  socialSiteOf,
  socialSiteWord,
  youtubeChannelInput,
  youtubeIdFromPage,
  type SocialLinkSite,
} from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isLeader } from "../../lib/leader";
import { apiBase, seal, unseal } from "./accounts";

// New Posts: watches YouTube channels (their public feed, no key needed) and
// TikTok accounts (the owner signs in once; TikTok only shares your own
// videos) and posts a card in Discord for each new post. Also the Share
// button: paste any link and Spartacus posts the same card.

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

async function get(url: string, init: { method?: string; headers?: Record<string, string>; body?: string | URLSearchParams; redirect?: "manual" | "follow" } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12_000);
  try {
    return await fetch(url, { ...init, headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9", ...(init.headers ?? {}) }, signal: ctrl.signal as never });
  } finally {
    clearTimeout(t);
  }
}

const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

// ---- the card ----
export interface SocialCard {
  site: SocialLinkSite;
  link: string;
  title?: string | null;
  thumb?: string | null;
  author?: string | null;
  authorIcon?: string | null;
  short?: boolean;
}

function buildCard(c: SocialCard) {
  const s = SOCIAL_SITES[c.site];
  const e = new EmbedBuilder()
    .setColor(s.color)
    .setURL(c.link)
    .setTitle((c.title?.trim() || `New ${socialSiteWord(c.site, c.short)}`).slice(0, 256))
    .setFooter({ text: `${s.emoji} ${c.short ? "YouTube Shorts" : s.name}` })
    .setTimestamp(new Date());
  if (c.author) e.setAuthor({ name: c.author.slice(0, 256), ...(c.authorIcon ? { iconURL: c.authorIcon } : {}) });
  if (c.thumb) e.setImage(c.thumb);
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(c.link).setLabel(s.watch));
  return { embeds: [e], components: [row] };
}

async function postCard(client: Client, channelId: string, content: string, pingRoleIds: string[], card: SocialCard): Promise<{ messageId?: string; error?: string }> {
  const ch = await client.channels.fetch(channelId).catch(() => null);
  if (!ch || !ch.isTextBased() || !("send" in ch)) return { error: "Spartacus can't find that channel or can't post there." };
  const pings = pingRoleIds.map((r) => `<@&${r}>`).join(" ");
  const text = [pings, content].filter(Boolean).join("\n").slice(0, 2000);
  try {
    const m = await ch.send({ content: text || undefined, ...buildCard(card), allowedMentions: { roles: pingRoleIds, parse: [] } });
    return { messageId: m.id };
  } catch (e) {
    return { error: `Discord wouldn't let Spartacus post there (${e instanceof Error ? e.message : "no permission"}).` };
  }
}

// ---- reading a link (for the Share button and its preview) ----
const meta = (html: string, prop: string) => {
  const m = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`, "i")) ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, "i"));
  return m ? m[1].replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'") : null;
};

export async function socialLinkPreview(link: string): Promise<SocialCard> {
  const site = socialSiteOf(link);
  const card: SocialCard = { site, link };
  const oembed = site === "youtube" ? `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}` : site === "tiktok" ? `https://www.tiktok.com/oembed?url=${encodeURIComponent(link)}` : null;
  if (oembed) {
    const r = await get(oembed).catch(() => null);
    const j = r?.ok ? ((await r.json().catch(() => null)) as { title?: string; author_name?: string; thumbnail_url?: string } | null) : null;
    if (j) {
      card.title = j.title?.slice(0, 256) ?? null;
      card.author = j.author_name ?? null;
      card.thumb = j.thumbnail_url ?? null;
      card.short = site === "youtube" && /\/shorts\//.test(link);
      return card;
    }
  }
  const r = await get(link).catch(() => null);
  if (r?.ok && (r.headers.get("content-type") ?? "").includes("html")) {
    const html = (await r.text().catch(() => "")).slice(0, 400_000);
    card.title = meta(html, "og:title") ?? html.match(/<title>([^<]{1,256})<\/title>/i)?.[1]?.trim() ?? null;
    card.thumb = meta(html, "og:image");
    card.author = meta(html, "og:site_name");
  }
  return card;
}

// ---- the Share button ----
export async function shareSocialLink(client: Client, guildId: string, userId: string, input: { link: string; channelId: string; message: string; pingRoleIds: string[] }): Promise<{ ok: boolean; error?: string; messageId?: string }> {
  const card = await socialLinkPreview(input.link);
  const content = fillSocialMessage(input.message, { name: card.author, title: card.title, link: input.link, site: socialSiteWord(card.site, card.short) });
  const r = await postCard(client, input.channelId, content, input.pingRoleIds, card);
  if (r.error) return { ok: false, error: r.error };
  await prisma.socialPost.create({ data: { guildId, site: card.site, link: input.link, title: card.title ?? null, channelId: input.channelId, messageId: r.messageId ?? null, postedBy: userId } });
  return { ok: true, messageId: r.messageId };
}

// ---- YouTube ----
export async function findYouTubeChannel(raw: string): Promise<{ channelId?: string; name?: string; avatar?: string | null; error?: string }> {
  const input = youtubeChannelInput(raw);
  if (!input) return { error: "Paste your YouTube channel link or @handle." };
  let channelId = input.channelId;
  let avatar: string | null = null;
  if (!channelId) {
    const r = await get(`https://www.youtube.com/${input.path}`).catch(() => null);
    if (!r) return { error: "YouTube didn't answer. Try again in a minute." };
    if (r.status === 404) return { error: "YouTube has no channel with that name." };
    const html = await r.text().catch(() => "");
    channelId = youtubeIdFromPage(html) ?? undefined;
    avatar = meta(html, "og:image");
    if (!channelId) return { error: "Couldn't find that channel on YouTube. Try pasting the full channel link." };
  }
  const feed = await youtubeFeed(channelId);
  if (feed.error) return { error: feed.error };
  return { channelId, name: feed.channel ?? input.path ?? channelId, avatar };
}

async function youtubeFeed(channelId: string) {
  const r = await get(`https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`).catch(() => null);
  if (!r) return { error: "YouTube didn't answer.", channel: null, items: [] };
  if (!r.ok) return { error: `YouTube's feed for that channel said ${r.status}.`, channel: null, items: [] };
  return { error: undefined, ...parseYouTubeFeed(await r.text()) };
}

// Shorts open at /shorts/<id>; normal videos are sent somewhere else.
async function isShort(id: string): Promise<boolean> {
  const r = await get(`https://www.youtube.com/shorts/${id}`, { redirect: "manual" }).catch(() => null);
  return r?.status === 200;
}

// ---- TikTok (Login Kit; the owner signs in) ----
export const tiktokRedirectUri = () => `${apiBase()}/auth/social/tiktok/callback`;
export const tiktokReady = () => !!(process.env.TIKTOK_CLIENT_KEY && process.env.TIKTOK_CLIENT_SECRET);

interface Pending {
  guildId: string;
  userId: string;
  channelId: string;
  at: number;
}
const pending = new Map<string, Pending>();

export function startTikTokConnect(guildId: string, userId: string, channelId: string): { url?: string; error?: string } {
  if (!tiktokReady()) return { error: "TikTok isn't set up on the bot yet (TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET)." };
  for (const [k, v] of pending) if (Date.now() - v.at > 15 * 60_000) pending.delete(k);
  const state = randomBytes(18).toString("base64url");
  pending.set(state, { guildId, userId, channelId, at: Date.now() });
  const q = new URLSearchParams({ client_key: process.env.TIKTOK_CLIENT_KEY as string, scope: "user.info.basic,video.list", response_type: "code", redirect_uri: tiktokRedirectUri(), state });
  return { url: `https://www.tiktok.com/v2/auth/authorize/?${q}` };
}

interface TikTokToken {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  open_id?: string;
  error?: string;
  error_description?: string;
}

async function tiktokToken(body: Record<string, string>): Promise<TikTokToken | null> {
  const r = await get("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_key: process.env.TIKTOK_CLIENT_KEY ?? "", client_secret: process.env.TIKTOK_CLIENT_SECRET ?? "", ...body }),
  }).catch(() => null);
  if (!r) return null;
  const j = (await r.json().catch(() => null)) as TikTokToken | null;
  if (!r.ok || !j?.access_token) {
    console.error("[socialPosts] TikTok token call failed:", r.status, j?.error, j?.error_description);
    return null;
  }
  return j;
}

export async function finishTikTokConnect(code: string, state: string): Promise<{ guildId?: string; error?: string }> {
  const p = pending.get(state);
  pending.delete(state);
  if (!p) return { error: "That TikTok sign-in link ran out. Press Connect TikTok again." };
  const tok = await tiktokToken({ code, grant_type: "authorization_code", redirect_uri: tiktokRedirectUri() });
  if (!tok?.access_token || !tok.open_id) return { guildId: p.guildId, error: "TikTok didn't accept the sign-in. Try again." };
  const u = await get("https://open.tiktokapis.com/v2/user/info/?fields=open_id,avatar_url,display_name", { headers: { Authorization: `Bearer ${tok.access_token}` } }).catch(() => null);
  const user = u?.ok ? ((await u.json().catch(() => null)) as { data?: { user?: { display_name?: string; avatar_url?: string } } } | null)?.data?.user : null;
  const data = {
    name: user?.display_name || "TikTok",
    avatar: user?.avatar_url ?? null,
    accessToken: seal(tok.access_token),
    refreshToken: tok.refresh_token ? seal(tok.refresh_token) : null,
    expiresAt: tok.expires_in ? new Date(Date.now() + tok.expires_in * 1000) : null,
    lastError: null,
    enabled: true,
  };
  const old = await prisma.socialFeed.findFirst({ where: { guildId: p.guildId, platform: "tiktok", sourceId: tok.open_id } });
  if (old) await prisma.socialFeed.update({ where: { id: old.id }, data });
  else {
    if ((await prisma.socialFeed.count({ where: { guildId: p.guildId } })) >= 10) return { guildId: p.guildId, error: "That's 10 accounts, the most you can watch." };
    await prisma.socialFeed.create({ data: { ...data, guildId: p.guildId, platform: "tiktok", sourceId: tok.open_id, channelId: p.channelId, addedBy: p.userId } });
  }
  return { guildId: p.guildId };
}

async function tiktokAccess(f: SocialFeed): Promise<string | null> {
  if (!f.accessToken) return null;
  if (!f.expiresAt || f.expiresAt.getTime() > Date.now() + 5 * 60_000) return unseal(f.accessToken);
  if (!f.refreshToken) return null;
  const tok = await tiktokToken({ grant_type: "refresh_token", refresh_token: unseal(f.refreshToken) });
  if (!tok?.access_token) return null;
  await prisma.socialFeed.update({
    where: { id: f.id },
    data: { accessToken: seal(tok.access_token), refreshToken: tok.refresh_token ? seal(tok.refresh_token) : f.refreshToken, expiresAt: tok.expires_in ? new Date(Date.now() + tok.expires_in * 1000) : null },
  });
  return tok.access_token;
}

interface TikTokVideo {
  id: string;
  title?: string;
  video_description?: string;
  cover_image_url?: string;
  share_url?: string;
  create_time?: number;
}

async function tiktokVideos(f: SocialFeed): Promise<{ items: Array<{ id: string; published: number; title: string; link: string; thumb: string | null }>; error?: string }> {
  const t = await tiktokAccess(f);
  if (!t) return { items: [], error: "The TikTok sign-in ran out. Press Connect TikTok again." };
  const r = await get("https://open.tiktokapis.com/v2/video/list/?fields=id,title,video_description,cover_image_url,share_url,create_time", {
    method: "POST",
    headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
    body: JSON.stringify({ max_count: 20 }),
  }).catch(() => null);
  if (!r) return { items: [], error: "TikTok didn't answer." };
  const j = (await r.json().catch(() => null)) as { data?: { videos?: TikTokVideo[] }; error?: { code?: string; message?: string } } | null;
  if (!r.ok || (j?.error?.code && j.error.code !== "ok")) return { items: [], error: `TikTok said ${j?.error?.message || r.status}.` };
  return {
    items: (j?.data?.videos ?? []).map((v) => ({
      id: v.id,
      published: (v.create_time ?? 0) * 1000,
      title: (v.title || v.video_description || "").slice(0, 256),
      link: v.share_url || `https://www.tiktok.com/video/${v.id}`,
      thumb: v.cover_image_url ?? null,
    })),
  };
}

// ---- checking the feeds ----
type FeedItem = { id: string; published: string | number; title: string; link: string; thumb: string | null };

async function itemsFor(f: SocialFeed): Promise<{ items: FeedItem[]; error?: string }> {
  if (f.platform === "youtube") {
    const r = await youtubeFeed(f.sourceId);
    return { items: r.items, error: r.error };
  }
  return tiktokVideos(f);
}

async function postItem(client: Client, f: SocialFeed, item: FeedItem): Promise<string | null> {
  const site = f.platform as SocialLinkSite;
  let short = false;
  let link = item.link;
  if (site === "youtube") {
    short = await isShort(item.id);
    if (short && !f.shorts) return null;
    if (short) link = `https://www.youtube.com/shorts/${item.id}`;
  }
  const content = fillSocialMessage(f.message, { name: f.name, title: item.title, link, site: socialSiteWord(site, short) });
  const r = await postCard(client, f.channelId, content, ids(f.pingRoleIds), { site, link, title: item.title, thumb: item.thumb, author: f.name, authorIcon: f.avatar, short });
  if (r.error) return r.error;
  await prisma.socialPost.create({ data: { guildId: f.guildId, feedId: f.id, site, link, title: item.title || null, channelId: f.channelId, messageId: r.messageId ?? null } });
  return null;
}

export async function checkSocialFeed(client: Client, f: SocialFeed) {
  const { items, error } = await itemsFor(f);
  if (error) {
    await prisma.socialFeed.update({ where: { id: f.id }, data: { checkedAt: new Date(), lastError: error } });
    return;
  }
  const { fresh, seen } = newSocialItems(items, ids(f.seen), !f.checkedAt, f.createdAt);
  let problem: string | null = null;
  for (const item of fresh) problem = (await postItem(client, f, item).catch((e: unknown) => (e instanceof Error ? e.message : "Posting failed."))) ?? problem;
  await prisma.socialFeed.update({ where: { id: f.id }, data: { seen, checkedAt: new Date(), lastError: problem } });
}

// Posts the newest one now, so the owner can see the card (and the first check
// remembers everything else).
export async function testSocialFeed(client: Client, feedId: string): Promise<{ ok: boolean; error?: string }> {
  const f = await prisma.socialFeed.findUnique({ where: { id: feedId } });
  if (!f) return { ok: false, error: "That account was removed." };
  const { items, error } = await itemsFor(f);
  if (error) return { ok: false, error };
  if (!items.length) return { ok: false, error: "There are no posts on that account yet." };
  const site = f.platform as SocialLinkSite;
  const item = items[0];
  const short = site === "youtube" ? await isShort(item.id) : false;
  const link = short ? `https://www.youtube.com/shorts/${item.id}` : item.link;
  const content = fillSocialMessage(f.message, { name: f.name, title: item.title, link, site: socialSiteWord(site, short) });
  const r = await postCard(client, f.channelId, content, [], { site, link, title: item.title, thumb: item.thumb, author: f.name, authorIcon: f.avatar, short });
  if (r.error) return { ok: false, error: r.error };
  if (!f.checkedAt) await prisma.socialFeed.update({ where: { id: f.id }, data: { seen: newSocialItems(items, [], true, f.createdAt).seen, checkedAt: new Date() } });
  return { ok: true };
}

let running = false;
export async function socialPostsTick(client: Client) {
  if (running || !isLeader()) return;
  running = true;
  try {
    const feeds = await prisma.socialFeed.findMany({ where: { enabled: true } });
    for (const f of feeds) {
      if (!client.guilds.cache.has(f.guildId)) continue;
      await checkSocialFeed(client, f).catch((e) => logError("bot", e, f.guildId));
    }
  } finally {
    running = false;
  }
}

export function startSocialPosts(client: Client) {
  cron.schedule("3-59/5 * * * *", () => void socialPostsTick(client).catch((e) => logError("bot", e)));
}

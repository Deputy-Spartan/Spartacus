import { Router } from "express";
import { prisma } from "@spartacus/db";
import { SOCIAL_FEED_DEFAULT_MESSAGE, SOCIAL_FEED_MAX, SOCIAL_MESSAGE_MAX, SOCIAL_SHARE_DEFAULT_MESSAGE, cleanSocialLink } from "@spartacus/shared";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";

// New Posts: YouTube channels and TikTok accounts watched for new posts, and
// the Share button. TikTok's sign-in comes back to /auth/social/tiktok/callback.
const router = Router();
const base = "/guilds/:guildId/new-posts";
const bot = () => import("@spartacus/bot");
const noBot = { error: "The bot isn't connected right now. Try again in a moment." };
const snowflake = (v: unknown) => (typeof v === "string" && /^\d{15,25}$/.test(v) ? v : null);
const idList = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && /^\d{15,25}$/.test(x)))].slice(0, 10) : []);
const message = (v: unknown, fallback: string) => (typeof v === "string" ? v.slice(0, SOCIAL_MESSAGE_MAX) : fallback);

const feedOut = (f: Awaited<ReturnType<typeof prisma.socialFeed.findMany>>[number]) => {
  const { accessToken, refreshToken, expiresAt, seen, ...rest } = f;
  void accessToken;
  void refreshToken;
  void expiresAt;
  void seen;
  return rest;
};

router.get(base, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const b = await bot();
  const [feeds, share, posts] = await Promise.all([
    prisma.socialFeed.findMany({ where: { guildId }, orderBy: { createdAt: "asc" } }),
    prisma.socialShareConfig.findUnique({ where: { guildId } }),
    prisma.socialPost.findMany({ where: { guildId }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  res.json({
    feeds: feeds.map(feedOut),
    share: { channelId: share?.channelId ?? null, message: share?.message ?? SOCIAL_SHARE_DEFAULT_MESSAGE, pingRoleIds: idList(share?.pingRoleIds) },
    posts,
    tiktok: { ready: b.tiktokReady(), redirect: b.tiktokRedirectUri() },
  });
});

router.post(`${base}/youtube`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guildId = req.params.guildId;
  const channelId = snowflake(req.body?.channelId);
  if (!channelId) return res.status(400).json({ error: "Pick the Discord channel to post in." });
  if ((await prisma.socialFeed.count({ where: { guildId } })) >= SOCIAL_FEED_MAX) return res.status(400).json({ error: `That's ${SOCIAL_FEED_MAX} accounts, the most you can watch.` });
  const found = await (await bot()).findYouTubeChannel(String(req.body?.input ?? ""));
  if (!found.channelId) return res.status(400).json({ error: found.error ?? "Couldn't find that channel." });
  if (await prisma.socialFeed.findFirst({ where: { guildId, platform: "youtube", sourceId: found.channelId } })) return res.status(400).json({ error: "That channel is already on the list." });
  const f = await prisma.socialFeed.create({
    data: { guildId, platform: "youtube", sourceId: found.channelId, name: found.name ?? "YouTube", avatar: found.avatar ?? null, channelId, message: SOCIAL_FEED_DEFAULT_MESSAGE, addedBy: req.user?.id ?? null },
  });
  res.json(feedOut(f));
});

router.post(`${base}/tiktok/connect`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const channelId = snowflake(req.body?.channelId);
  if (!channelId) return res.status(400).json({ error: "Pick the Discord channel to post in first." });
  const r = (await bot()).startTikTokConnect(req.params.guildId, req.user!.id, channelId);
  if (!r.url) return res.status(400).json({ error: r.error });
  res.json({ url: r.url });
});

router.patch(`${base}/feeds/:id`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const f = await prisma.socialFeed.findFirst({ where: { id: req.params.id, guildId } });
  if (!f) return res.status(404).json({ error: "That account was removed." });
  const b = req.body ?? {};
  const data: Record<string, unknown> = {};
  if ("channelId" in b) {
    const c = snowflake(b.channelId);
    if (!c) return res.status(400).json({ error: "Pick a channel." });
    data.channelId = c;
  }
  if ("message" in b) data.message = message(b.message, f.message);
  if ("pingRoleIds" in b) data.pingRoleIds = idList(b.pingRoleIds);
  if ("enabled" in b) data.enabled = !!b.enabled;
  if ("shorts" in b) data.shorts = !!b.shorts;
  const out = await prisma.socialFeed.update({ where: { id: f.id }, data });
  res.json(feedOut(out));
});

router.delete(`${base}/feeds/:id`, requireAuth, requireGuildPermission, async (req, res) => {
  await prisma.socialFeed.deleteMany({ where: { id: req.params.id, guildId: req.params.guildId } });
  res.json({ ok: true });
});

router.post(`${base}/feeds/:id/test`, requireAuth, requireGuildPermission, async (req, res) => {
  const f = await prisma.socialFeed.findFirst({ where: { id: req.params.id, guildId: req.params.guildId } });
  if (!f) return res.status(404).json({ error: "That account was removed." });
  const client = getBotClient();
  if (!client) return res.status(503).json(noBot);
  const r = await (await bot()).testSocialFeed(client, f.id);
  if (!r.ok) return res.status(400).json({ error: r.error });
  res.json({ ok: true });
});

router.put(`${base}/share-settings`, requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const data = { channelId: snowflake(req.body?.channelId), message: message(req.body?.message, SOCIAL_SHARE_DEFAULT_MESSAGE), pingRoleIds: idList(req.body?.pingRoleIds) };
  await prisma.socialShareConfig.upsert({ where: { guildId }, create: { guildId, ...data }, update: data });
  res.json({ ok: true });
});

router.post(`${base}/preview`, requireAuth, requireGuildPermission, async (req, res) => {
  const link = cleanSocialLink(req.body?.link);
  if (!link) return res.status(400).json({ error: "That doesn't look like a link." });
  res.json(await (await bot()).socialLinkPreview(link));
});

router.post(`${base}/share`, requireAuth, requireGuildPermission, async (req: AuthedRequest, res) => {
  const guildId = req.params.guildId;
  const link = cleanSocialLink(req.body?.link);
  if (!link) return res.status(400).json({ error: "Paste the link to your post." });
  const channelId = snowflake(req.body?.channelId);
  if (!channelId) return res.status(400).json({ error: "Pick the channel to post in." });
  const client = getBotClient();
  if (!client) return res.status(503).json(noBot);
  const input = { link, channelId, message: message(req.body?.message, SOCIAL_SHARE_DEFAULT_MESSAGE), pingRoleIds: idList(req.body?.pingRoleIds) };
  await prisma.socialShareConfig.upsert({ where: { guildId }, create: { guildId, channelId, message: input.message, pingRoleIds: input.pingRoleIds }, update: { channelId, message: input.message, pingRoleIds: input.pingRoleIds } });
  const r = await (await bot()).shareSocialLink(client, guildId, req.user?.id ?? "", input);
  if (!r.ok) return res.status(400).json({ error: r.error });
  res.json({ ok: true });
});

// The sign-in coming back from TikTok (no dashboard session here; the one-time
// state says which server).
router.get("/auth/social/tiktok/callback", async (req, res) => {
  const dash = (process.env.NEXTAUTH_URL ?? "").replace(/\/+$/, "");
  const code = typeof req.query.code === "string" ? req.query.code : "";
  const state = typeof req.query.state === "string" ? req.query.state : "";
  if (!code || !state) return res.redirect(`${dash}/dashboard?tiktok=failed`);
  const r = await (await bot()).finishTikTokConnect(code, state).catch((e: unknown) => ({ error: String(e), guildId: undefined }));
  const back = r.guildId ? `${dash}/dashboard/${r.guildId}/new-posts` : `${dash}/dashboard`;
  res.redirect(`${back}?${r.error ? `connectError=${encodeURIComponent(r.error)}` : "connected=tiktok"}`);
});

export default router;

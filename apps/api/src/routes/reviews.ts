import { Router } from "express";
import { Prisma, prisma } from "@spartacus/db";
import { REVIEW_KINDS, cleanReviewQuestions } from "@spartacus/shared";
import { getBotClient } from "../lib/botClient";
import { memberNames } from "../lib/memberNames";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { ownedByGuild } from "../middleware/ownedByGuild";

// Support › Reviews: "Leave a review" buttons for anything, and the latest reviews.
const router = Router();

const SNOWFLAKE = /^\d{15,21}$/;
const str = (v: unknown, max: number, d = "") => (typeof v === "string" ? v.trim().slice(0, max) : d);

function cleanPanel(b: Record<string, unknown>) {
  const kind = REVIEW_KINDS.some((k) => k.id === b.kind) ? String(b.kind) : "custom";
  return {
    kind,
    name: str(b.name, 60) || "Something",
    emoji: str(b.emoji, 40) || "⭐",
    questions: cleanReviewQuestions(b.questions) as unknown as Prisma.InputJsonValue,
    forumId: typeof b.forumId === "string" && SNOWFLAKE.test(b.forumId) ? b.forumId : null,
    tagStars: b.tagStars !== false,
    anon: b.anon === true,
    replies: b.replies !== false,
    once: b.once !== false,
    staffLog: b.staffLog !== false,
    title: str(b.title, 200) || "Leave a review",
    text: str(b.text, 3000),
    buttonLabel: str(b.buttonLabel, 80) || "Leave a review",
    color: /^#[0-9a-f]{6}$/i.test(String(b.color)) ? String(b.color) : "#f2b33d",
    channelId: typeof b.channelId === "string" && SNOWFLAKE.test(b.channelId) ? b.channelId : null,
  };
}

async function post(id: string): Promise<{ ok: boolean; message: string }> {
  const client = getBotClient();
  if (!client) return { ok: false, message: "Spartacus is restarting. Try Post again in a minute." };
  const { postReviewPanel } = await import("@spartacus/bot");
  const problem = await postReviewPanel(client, id).catch((e: Error) => e.message);
  return problem ? { ok: false, message: problem } : { ok: true, message: "Posted." };
}

router.get("/guilds/:guildId/review-panels", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const panels = await prisma.reviewPanel.findMany({ where: { guildId }, orderBy: { createdAt: "asc" } });
  const counts = await prisma.review.groupBy({ by: ["source", "sourceId"], where: { guildId }, _count: true, _avg: { stars: true } });
  const latest = await prisma.review.findMany({ where: { guildId }, orderBy: { updatedAt: "desc" }, take: 30 });
  const names = await memberNames(guildId, [...new Set(latest.map((r) => r.userId))]).catch(() => ({}) as Record<string, string>);
  const panelName = new Map(panels.map((p) => [p.id, `${p.emoji} ${p.name}`]));
  const appIds = latest.filter((r) => r.source === "app").map((r) => r.sourceId);
  const apps = appIds.length ? await prisma.application.findMany({ where: { id: { in: appIds } }, select: { id: true, typeId: true } }) : [];
  const types = await prisma.applicationType.findMany({ where: { guildId }, select: { id: true, name: true, emoji: true } });
  const typeName = new Map(types.map((t) => [t.id, `${t.emoji ?? "📝"} ${t.name} application`]));
  const appName = new Map(apps.map((a) => [a.id, (a.typeId && typeName.get(a.typeId)) || "📝 Application"]));
  res.json({
    panels: panels.map((p) => {
      const c = counts.find((x) => x.source === "panel" && x.sourceId === p.id);
      return { ...p, count: c?._count ?? 0, average: c?._avg.stars ?? null };
    }),
    latest: latest.map((r) => ({
      id: r.id,
      userId: r.userId,
      name: (names as Record<string, string>)[r.userId] ?? r.userId,
      stars: r.stars,
      answers: r.answers,
      result: r.result,
      threadId: r.threadId,
      what: (r.source === "panel" ? panelName.get(r.sourceId) : appName.get(r.sourceId)) ?? "Removed",
      at: r.updatedAt,
    })),
  });
});

router.post("/guilds/:guildId/review-panels", requireAuth, requireGuildPermission, async (req, res) => {
  const row = await prisma.reviewPanel.create({ data: { guildId: req.params.guildId, ...cleanPanel(req.body ?? {}) } });
  const result = row.channelId && req.body?.post !== false ? await post(row.id) : { ok: true, message: "Saved." };
  res.status(201).json({ ...(await prisma.reviewPanel.findUnique({ where: { id: row.id } })), result });
});

router.patch("/guilds/:guildId/review-panels/:id", requireAuth, requireGuildPermission, ownedByGuild("reviewPanel"), async (req, res) => {
  const before = await prisma.reviewPanel.findUnique({ where: { id: req.params.id } });
  const data = cleanPanel({ ...before, ...req.body });
  const moved = before?.channelId && before.channelId !== data.channelId;
  const row = await prisma.reviewPanel.update({ where: { id: req.params.id }, data: { ...data, ...(moved ? { messageId: null } : {}) } });
  if (moved && before) {
    const client = getBotClient();
    if (client) {
      const { removeReviewPanel } = await import("@spartacus/bot");
      await removeReviewPanel(client, before).catch(() => null);
    }
  }
  const result = row.channelId ? await post(row.id) : { ok: true, message: "Saved." };
  res.json({ ...(await prisma.reviewPanel.findUnique({ where: { id: row.id } })), result });
});

router.post("/guilds/:guildId/review-panels/:id/repost", requireAuth, requireGuildPermission, ownedByGuild("reviewPanel"), async (req, res) => {
  const before = await prisma.reviewPanel.findUnique({ where: { id: req.params.id } });
  if (!before) return res.status(404).json({ error: "That review button is gone." });
  const client = getBotClient();
  if (client && before.messageId) {
    const { removeReviewPanel } = await import("@spartacus/bot");
    await removeReviewPanel(client, before).catch(() => null);
  }
  await prisma.reviewPanel.update({ where: { id: before.id }, data: { messageId: null } });
  const result = await post(before.id);
  if (!result.ok) return res.status(400).json({ error: result.message });
  res.json({ message: before.messageId ? "Reposted." : "Posted." });
});

router.delete("/guilds/:guildId/review-panels/:id", requireAuth, requireGuildPermission, ownedByGuild("reviewPanel"), async (req, res) => {
  const row = await prisma.reviewPanel.delete({ where: { id: req.params.id } });
  const client = getBotClient();
  if (client) {
    const { removeReviewPanel } = await import("@spartacus/bot");
    await removeReviewPanel(client, row).catch(() => null);
  }
  res.status(204).send();
});

export default router;

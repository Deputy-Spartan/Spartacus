import { Router } from "express";
import { Prisma, prisma } from "@spartacus/db";
import { appPanelComponents, clanRoleBareName, cleanClanRoles, cleanAppFlow, cleanAppQuestions, cleanAppReview, cleanAppDecide, cleanAppCalls, cleanIdList, cleanRoleIds } from "@spartacus/shared";
import { createGuildRole, deleteChannelMessage, editChannelMessage, forgetGuildRoles, getGuildRoles } from "../lib/discordRest";
import { getBotClient } from "../lib/botClient";
import { memberNames } from "../lib/memberNames";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { ownedByGuild } from "../middleware/ownedByGuild";

const router = Router();

// ---- Panels ----

router.get("/guilds/:guildId/application-panels", requireAuth, requireGuildPermission, async (req, res) => {
  const rows = await prisma.applicationPanel.findMany({ where: { guildId: req.params.guildId } });
  res.json(rows);
});

router.post("/guilds/:guildId/application-panels", requireAuth, requireGuildPermission, async (req, res) => {
  const { name, channelId, description, layout, typeIds, savedEmbedId } = req.body;
  const row = await prisma.applicationPanel.create({
    data: { guildId: req.params.guildId, name, channelId, description, layout: layout ?? "BUTTONS", typeIds: typeIds ?? [], savedEmbedId: savedEmbedId ?? null },
  });
  res.status(201).json(row);
});

// Redraws only the buttons / drop-down of a panel that's already posted, so
// switching an application open or closed changes the message in place.
async function refreshPanelButtons(panelId: string): Promise<void> {
  const panel = await prisma.applicationPanel.findUnique({ where: { id: panelId } });
  if (!panel?.messageId) return;
  const typeIds = cleanIdList(panel.typeIds);
  const types = await prisma.applicationType.findMany({ where: { id: { in: typeIds } } });
  const ordered = typeIds.map((id) => types.find((t) => t.id === id)).filter((t) => t !== undefined);
  if (!ordered.length) return;
  // A type switched off everywhere shows as closed here too.
  const closed = [...cleanIdList(panel.closedTypeIds), ...ordered.filter((t) => !t.enabled).map((t) => t.id)];
  await editChannelMessage(panel.channelId, panel.messageId, { components: appPanelComponents(panel, ordered, closed) });
}

router.patch("/guilds/:guildId/application-panels/:id", requireAuth, requireGuildPermission, ownedByGuild("applicationPanel"), async (req, res) => {
  const { name, description, layout, typeIds, paused, savedEmbedId, closedTypeIds, channelId } = req.body;
  const data: Record<string, unknown> = {};
  // Moving it to another channel: the old message goes and it's posted fresh there.
  if (typeof channelId === "string" && /^\d{5,25}$/.test(channelId)) data.channelId = channelId;
  if (name !== undefined) data.name = name;
  if (description !== undefined) data.description = description;
  if (layout !== undefined) data.layout = layout;
  if (typeIds !== undefined) data.typeIds = typeIds;
  if (savedEmbedId !== undefined) data.savedEmbedId = savedEmbedId;
  const repost = Object.keys(data).length > 0;
  if (paused !== undefined) data.paused = paused === true;
  if (closedTypeIds !== undefined) data.closedTypeIds = cleanIdList(closedTypeIds);

  const before = await prisma.applicationPanel.findUnique({ where: { id: req.params.id }, select: { channelId: true, messageId: true } });
  // A changed look or type list is posted fresh by the poster job (and the
  // old message removed so there's no duplicate); open/closed and pause
  // just redraw the buttons on the message already there.
  if (repost) data.messageId = null;
  const row = await prisma.applicationPanel.update({ where: { id: req.params.id }, data });
  if (repost && before?.messageId) await deleteChannelMessage(before.channelId, before.messageId);
  if (!repost) await refreshPanelButtons(row.id).catch(() => null);
  res.json(row);
});

// Post / Repost button: removes the old message (if any) and posts a fresh
// one now. If the bot is restarting, the poster job posts it within a minute.
router.post("/guilds/:guildId/application-panels/:id/repost", requireAuth, requireGuildPermission, ownedByGuild("applicationPanel"), async (req, res) => {
  const before = await prisma.applicationPanel.findUnique({ where: { id: req.params.id } });
  if (!before) return res.status(404).json({ error: "That panel no longer exists." });
  if (before.paused) return res.status(400).json({ error: 'This panel is closed. Turn on "Taking applications" first.' });
  await prisma.applicationPanel.update({ where: { id: before.id }, data: { messageId: null } });
  if (before.messageId) await deleteChannelMessage(before.channelId, before.messageId).catch(() => null);

  const client = getBotClient();
  if (!client) return res.json({ posted: false, message: "Spartacus is restarting. The panel will post within a minute." });
  const { postApplicationPanelNow } = await import("@spartacus/bot");
  const problem = await postApplicationPanelNow(client, before.id).catch((e: Error) => e.message);
  if (problem) return res.status(400).json({ error: problem });
  res.json({ posted: true, message: before.messageId ? "Reposted." : "Posted." });
});

router.delete("/guilds/:guildId/application-panels/:id", requireAuth, requireGuildPermission, ownedByGuild("applicationPanel"), async (req, res) => {
  await prisma.applicationPanel.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

// ---- Types ----

// Send to DMs: start this application in one person's DMs, no panel needed.
router.post("/guilds/:guildId/application-types/:id/send-dm", requireAuth, requireGuildPermission, ownedByGuild("applicationType"), async (req, res) => {
  const who = typeof req.body?.user === "string" ? req.body.user.slice(0, 100) : "";
  const client = getBotClient();
  if (!client) return res.status(400).json({ error: "Spartacus is restarting. Try again in a minute." });
  const { sendApplicationToUser } = await import("@spartacus/bot");
  const r = await sendApplicationToUser(client, req.params.guildId, req.params.id, who);
  if (!r.ok) return res.status(400).json({ error: r.error });
  res.json({ message: `Sent to ${r.tag}. Their answers show up in your review channel like any other application.`, preview: r.preview });
});

// ---- Join links ----
// A Discord invite per application type: whoever joins with it gets its
// roles and that application in their DMs (apps/bot applicationJoinLinks.ts).

router.get("/guilds/:guildId/application-join-links", requireAuth, requireGuildPermission, async (req, res) => {
  const rows = await prisma.applicationJoinLink.findMany({ where: { guildId: req.params.guildId }, orderBy: { createdAt: "asc" } });
  res.json(rows.map((r) => ({ ...r, roleIds: cleanRoleIds(r.roleIds), url: `https://discord.gg/${r.code}` })));
});

router.post("/guilds/:guildId/application-join-links", requireAuth, requireGuildPermission, async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  if (typeof b.typeId !== "string" || typeof b.channelId !== "string" || !/^\d{5,25}$/.test(b.channelId)) {
    return res.status(400).json({ error: "Pick the channel the link opens." });
  }
  const client = getBotClient();
  if (!client) return res.status(400).json({ error: "Spartacus is restarting. Try again in a minute." });
  const { createJoinLink } = await import("@spartacus/bot");
  const r = await createJoinLink(client, req.params.guildId, {
    typeId: b.typeId,
    channelId: b.channelId,
    label: typeof b.label === "string" ? b.label : "",
    roleIds: cleanRoleIds(b.roleIds),
    sendApp: b.sendApp !== false,
  });
  if (!r.ok) return res.status(400).json({ error: r.error });
  const row = await prisma.applicationJoinLink.findUnique({ where: { id: r.value.id } });
  res.status(201).json({ ...row, roleIds: cleanRoleIds(row?.roleIds), url: `https://discord.gg/${r.value.code}` });
});

router.patch("/guilds/:guildId/application-join-links/:id", requireAuth, requireGuildPermission, ownedByGuild("applicationJoinLink"), async (req, res) => {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const data: Record<string, unknown> = {};
  if (typeof b.label === "string") data.label = b.label.trim().slice(0, 60);
  if (b.roleIds !== undefined) data.roleIds = cleanRoleIds(b.roleIds);
  if (typeof b.sendApp === "boolean") data.sendApp = b.sendApp;
  const row = await prisma.applicationJoinLink.update({ where: { id: req.params.id }, data });
  res.json({ ...row, roleIds: cleanRoleIds(row.roleIds), url: `https://discord.gg/${row.code}` });
});

router.delete("/guilds/:guildId/application-join-links/:id", requireAuth, requireGuildPermission, ownedByGuild("applicationJoinLink"), async (req, res) => {
  const client = getBotClient();
  if (client) {
    const { deleteJoinLink } = await import("@spartacus/bot");
    await deleteJoinLink(client, req.params.guildId, req.params.id);
  } else {
    await prisma.applicationJoinLink.deleteMany({ where: { id: req.params.id, guildId: req.params.guildId } });
  }
  res.status(204).send();
});

// In progress: everyone with an application open in their DMs (panel or sent
// from here), how far along they are, plus the last few finished ones.
async function displayNames(guildId: string, ids: string[]) {
  const names = await memberNames(guildId, ids);
  const client = getBotClient();
  for (const id of ids) {
    if (names[id] !== id || !client) continue;
    const u = await client.users.fetch(id).catch(() => null);
    if (u) names[id] = u.globalName ?? u.username;
  }
  return names;
}

router.get("/guilds/:guildId/application-progress", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const [drafts, done, types] = await Promise.all([
    prisma.applicationDraft.findMany({ where: { guildId }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.application.findMany({ where: { guildId, createdAt: { gte: new Date(Date.now() - 3 * 86_400_000) } }, orderBy: { createdAt: "desc" }, take: 10 }),
    prisma.applicationType.findMany({ where: { guildId }, select: { id: true, name: true, emoji: true, questions: true } }),
  ]);
  const typeOf = new Map(types.map((t) => [t.id, t]));
  const names = await displayNames(guildId, [...drafts.map((d) => d.userId), ...done.map((a) => a.userId)]);
  const label = (id: string | null) => {
    const t = id ? typeOf.get(id) : null;
    return t ? `${t.emoji ? `${t.emoji} ` : ""}${t.name}` : "Deleted application";
  };
  res.json({
    open: drafts.map((d) => ({
      id: d.id,
      userId: d.userId,
      name: names[d.userId] ?? d.userId,
      type: label(d.typeId),
      direct: d.panelId === "direct",
      answered: Array.isArray(d.answers) ? d.answers.length : 0,
      total: cleanAppQuestions(typeOf.get(d.typeId)?.questions).length,
      started: d.questionIndex >= 0,
      sentAt: d.createdAt,
    })),
    finished: done.map((a) => ({ id: a.id, userId: a.userId, name: names[a.userId] ?? a.userId, type: label(a.typeId), status: a.status, direct: a.panelId === "direct", at: a.createdAt })),
  });
});

router.delete("/guilds/:guildId/application-progress/:id", requireAuth, requireGuildPermission, async (req, res) => {
  const draft = await prisma.applicationDraft.findFirst({ where: { id: req.params.id, guildId: req.params.guildId } });
  if (!draft) return res.status(404).json({ error: "They already finished or cancelled it." });
  await prisma.applicationDraft.delete({ where: { id: draft.id } }).catch(() => null);
  const user = await getBotClient()?.users.fetch(draft.userId).catch(() => null);
  await user?.send("This application was cancelled by staff.").catch(() => null);
  res.status(204).send();
});

router.get("/guilds/:guildId/application-types", requireAuth, requireGuildPermission, async (req, res) => {
  const rows = await prisma.applicationType.findMany({ where: { guildId: req.params.guildId }, orderBy: { createdAt: "asc" } });
  res.json(rows);
});

router.post("/guilds/:guildId/application-types", requireAuth, requireGuildPermission, async (req, res) => {
  const { name, emoji, description, reviewChannelId, staffRoleIds, questions, introMessage, submittedMessage, acceptMessage, denyMessage, customResponses } =
    req.body;
  const row = await prisma.applicationType.create({
    data: {
      guildId: req.params.guildId,
      name,
      emoji,
      description,
      reviewChannelId,
      staffRoleIds: staffRoleIds ?? [],
      questions: cleanAppQuestions(questions) as unknown as Prisma.InputJsonValue,
      introMessage,
      submittedMessage,
      acceptMessage,
      denyMessage,
      customResponses: customResponses ?? [],
      flow: cleanAppFlow(req.body.flow) as unknown as Prisma.InputJsonValue,
      acceptRoleIds: cleanRoleIds(req.body.acceptRoleIds),
      removeRoleIds: cleanRoleIds(req.body.removeRoleIds),
      slashCommand: req.body.slashCommand === true,
      decide: req.body.decide === undefined ? Prisma.JsonNull : (cleanAppDecide(req.body.decide) as unknown as Prisma.InputJsonValue),
      review: req.body.review === undefined ? Prisma.JsonNull : (cleanAppReview(req.body.review) as unknown as Prisma.InputJsonValue),
      enabled: req.body.enabled !== false,
    },
  });
  res.status(201).json(row);
});

router.patch("/guilds/:guildId/application-types/:id", requireAuth, requireGuildPermission, ownedByGuild("applicationType"), async (req, res) => {
  const fields = [
    "name",
    "emoji",
    "description",
    "reviewChannelId",
    "staffRoleIds",
    "introMessage",
    "submittedMessage",
    "acceptMessage",
    "denyMessage",
    "customResponses",
    "enabled",
  ];
  if (req.body.slashCommand !== undefined) req.body.slashCommand = req.body.slashCommand === true;
  fields.push("slashCommand");
  const data: Record<string, unknown> = {};
  for (const f of fields) if (req.body[f] !== undefined) data[f] = req.body[f];
  if (req.body.questions !== undefined) data.questions = cleanAppQuestions(req.body.questions);
  if (req.body.flow !== undefined) data.flow = cleanAppFlow(req.body.flow);
  if (req.body.review !== undefined) data.review = cleanAppReview(req.body.review);
  if (req.body.decide !== undefined) data.decide = cleanAppDecide(req.body.decide);
  if (req.body.acceptRoleIds !== undefined) data.acceptRoleIds = cleanRoleIds(req.body.acceptRoleIds);
  if (req.body.removeRoleIds !== undefined) data.removeRoleIds = cleanRoleIds(req.body.removeRoleIds);
  const row = await prisma.applicationType.update({ where: { id: req.params.id }, data });
  // Name, emoji or on/off changes show on every posted panel offering it.
  if (["name", "emoji", "description", "enabled"].some((f) => req.body[f] !== undefined)) {
    const panels = await prisma.applicationPanel.findMany({ where: { guildId: req.params.guildId, messageId: { not: null } }, select: { id: true, typeIds: true } });
    for (const p of panels) if (cleanIdList(p.typeIds).includes(row.id)) await refreshPanelButtons(p.id).catch(() => null);
  }
  res.json(row);
});

// Trial Mod report card: every trial call, and whether a final-say role agreed.
router.get("/guilds/:guildId/application-trial-report", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const since = new Date(Date.now() - 180 * 86_400_000);
  const rows = await prisma.application.findMany({ where: { guildId, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, take: 500 });
  const withCalls = rows.filter((r) => cleanAppCalls(r.calls).length);
  const types = await prisma.applicationType.findMany({ where: { guildId }, select: { id: true, name: true } });
  const ids = [...new Set(withCalls.flatMap((r) => [r.userId, ...(r.reviewedBy ? [r.reviewedBy] : [])]))];
  const names = await memberNames(guildId, ids).catch(() => ({}) as Record<string, string>);
  const calls = withCalls.flatMap((r) =>
    cleanAppCalls(r.calls).map((c) => ({
      ...c,
      applicationId: r.id,
      applicant: names[r.userId] ?? r.userId,
      type: types.find((t) => t.id === r.typeId)?.name ?? "Application",
      final: r.status === "PENDING" ? null : r.status === "ACCEPTED" ? "accept" : "deny",
      finalBy: r.reviewedBy ? (names[r.reviewedBy] ?? r.reviewedBy) : null,
      finalReason: r.reason,
    }))
  );
  res.json({ calls });
});

router.delete("/guilds/:guildId/application-types/:id", requireAuth, requireGuildPermission, ownedByGuild("applicationType"), async (req, res) => {
  // Its join links go too (and their invites stop working).
  const links = await prisma.applicationJoinLink.findMany({ where: { guildId: req.params.guildId, typeId: req.params.id }, select: { id: true } });
  const client = getBotClient();
  if (client && links.length) {
    const { deleteJoinLink } = await import("@spartacus/bot");
    for (const l of links) await deleteJoinLink(client, req.params.guildId, l.id);
  }
  await prisma.applicationJoinLink.deleteMany({ where: { guildId: req.params.guildId, typeId: req.params.id } });
  await prisma.applicationType.delete({ where: { id: req.params.id } });
  res.status(204).send();
});

// ---- ROB RUN clan setup ----
// Makes any clan rank/job role the server doesn't have yet (matched by name,
// emoji ignored) and returns every clan role's id by key.
router.post("/guilds/:guildId/applications/clan-roles", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  let existing: Awaited<ReturnType<typeof getGuildRoles>>;
  try {
    forgetGuildRoles(guildId);
    existing = await getGuildRoles(guildId);
  } catch {
    return res.status(502).json({ error: "Couldn't read this server's roles. Try again in a minute." });
  }
  const wanted = cleanClanRoles(req.body?.roles);
  const ids: Record<string, string> = {};
  const made: string[] = [];
  const failed: string[] = [];
  for (const def of wanted) {
    const found = existing.find((r) => clanRoleBareName(r.name) === clanRoleBareName(def.name));
    if (found) {
      ids[def.key] = found.id;
      continue;
    }
    const role = await createGuildRole(guildId, { name: def.name, color: def.color, hoist: def.hoist, mentionable: false, permissions: "0" });
    if (role) {
      ids[def.key] = role.id;
      made.push(def.name);
    } else failed.push(def.name);
  }
  forgetGuildRoles(guildId);
  if (failed.length === wanted.length) {
    return res.status(400).json({ error: "Spartacus couldn't make the roles. Give it the Manage Roles permission and try again." });
  }
  res.json({ ids, made, failed });
});

// ---- Applications (submissions) ----

router.get("/guilds/:guildId/applications", requireAuth, requireGuildPermission, async (req, res) => {
  const status = req.query.status as string | undefined;
  const rows = await prisma.application.findMany({
    where: { guildId: req.params.guildId, ...(status ? { status: status as "PENDING" | "ACCEPTED" | "DENIED" } : {}) },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json(rows);
});

router.get("/guilds/:guildId/applications/counts", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const [pending, accepted, denied] = await Promise.all([
    prisma.application.count({ where: { guildId, status: "PENDING" } }),
    prisma.application.count({ where: { guildId, status: "ACCEPTED" } }),
    prisma.application.count({ where: { guildId, status: "DENIED" } }),
  ]);
  res.json({ pending, accepted, denied });
});

// ---- Settings ----

const DEFAULT_SETTINGS = {
  logChannelId: null as string | null,
  supportRoleIds: [] as string[],
};

router.get("/guilds/:guildId/application-settings", requireAuth, requireGuildPermission, async (req, res) => {
  const config = await prisma.applicationSettings.findUnique({ where: { guildId: req.params.guildId } });
  res.json(config ?? { guildId: req.params.guildId, ...DEFAULT_SETTINGS });
});

router.put("/guilds/:guildId/application-settings", requireAuth, requireGuildPermission, async (req, res) => {
  const { logChannelId, supportRoleIds } = req.body;
  const data = { logChannelId, supportRoleIds: supportRoleIds ?? [] };
  const row = await prisma.applicationSettings.upsert({
    where: { guildId: req.params.guildId },
    create: { guildId: req.params.guildId, ...DEFAULT_SETTINGS, ...data },
    update: data,
  });
  res.json(row);
});

export default router;

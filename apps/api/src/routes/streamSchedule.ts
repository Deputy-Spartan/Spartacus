import { Router, type Request } from "express";
import { Prisma, prisma } from "@spartacus/db";
import {
  CALENDAR_LAYOUTS,
  CALENDAR_LOOKS,
  SCHEDULE_REPEATS,
  cleanScheduleLook,
  type CalendarLayout,
  type CalendarLook,
  STREAMER_COLORS,
  STREAM_EXTRAS_DEFAULTS,
  type ScheduleRepeat,
  addDaysIso,
  cleanGames,
  cleanScheduleDate,
  cleanSlotPlatforms,
  cleanSocials,
  dayOfDate,
  platformInfo,
  rememberGame,
  schedulePageUrl,
  slotPlatformsFor,
  type StreamerSocial,
} from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";
import { searchGuildMembers } from "../lib/discordRest";
import { lastScheduleNote, refreshScheduleSoon } from "../lib/scheduleRefresh";
import { buildSchedulePage, loadSchedule } from "./publicSchedule";

// Stream Schedule module: streamers set up once, a planner up to a month
// ahead, recent streams and saved games. Streams are still StreamSlot rows, so
// the Discord posts, events and reminders work exactly as before.
const router = Router();
const MAX_SLOTS = 250;
const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const int = (v: unknown, min: number, max: number, fallback: number) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Math.round(Number(v)))) : fallback);
const discordId = (v: unknown) => (typeof v === "string" && /^\d{15,25}$/.test(v) ? v : null);
// How often a stream repeats. Older dashboards sent weekly: true/false.
const repeatOf = (b: Record<string, unknown>): ScheduleRepeat | null =>
  (SCHEDULE_REPEATS as readonly unknown[]).includes(b.repeat) ? (b.repeat as ScheduleRepeat) : b.weekly === true ? "WEEKLY" : b.weekly === false ? "ONCE" : null;
const MANY_DAYS = new Set<string>(["DAILY", "WEEKDAYS", "WEEKENDS"]);
// This API's public address, for the calendar page link.
function publicBase(req: Request): string {
  if (process.env.API_PUBLIC_URL) return process.env.API_PUBLIC_URL.replace(/\/+$/, "");
  try {
    return new URL(process.env.DISCORD_REDIRECT_URI ?? "").origin;
  } catch {
    return `${req.get("x-forwarded-proto")?.split(",")[0] || req.protocol}://${req.get("host")}`;
  }
}

// The Discord posts and events update in the background (they can be slow),
// so saves answer right away with the last known problem, if any.
async function refresh(guildId: string) {
  refreshScheduleSoon(guildId);
  return lastScheduleNote(guildId);
}

async function saveGames(guildId: string, add: Array<string | null | undefined>) {
  const config = await prisma.streamExtrasConfig.findUnique({ where: { guildId }, select: { scheduleGames: true } });
  let games = cleanGames(config?.scheduleGames);
  for (const g of add) games = rememberGame(games, g);
  await prisma.streamExtrasConfig.upsert({
    where: { guildId },
    create: { guildId, scheduleGames: games as unknown as Prisma.InputJsonValue },
    update: { scheduleGames: games as unknown as Prisma.InputJsonValue },
  });
}

async function rememberRecent(guildId: string, s: { streamerId: string; game: string | null; title: string | null; startMinutes: number; durationMin: number; date: string }) {
  const key = [s.streamerId, (s.game ?? "").toLowerCase(), (s.title ?? "").toLowerCase(), s.startMinutes].join("|").slice(0, 300);
  const data = { streamerId: s.streamerId, game: s.game, title: s.title, startMinutes: s.startMinutes, durationMin: s.durationMin, lastDate: s.date };
  await prisma.scheduleRecent.upsert({ where: { guildId_key: { guildId, key } }, create: { guildId, key, ...data }, update: data });
}

function streamerData(b: Record<string, unknown>) {
  const color = typeof b.color === "string" && /^#[0-9a-f]{6}$/i.test(b.color) ? b.color.toUpperCase() : STREAMER_COLORS[0];
  return {
    name: text(b.name, 60) ?? "Streamer",
    color,
    userId: discordId(b.userId),
    socials: cleanSocials(b.socials) as unknown as Prisma.InputJsonValue,
    game: text(b.game, 80),
    title: text(b.title, 100),
    startMinutes: int(b.startMinutes, 0, 1439, 20 * 60),
    durationMin: int(b.durationMin, 15, 1440, 120),
  };
}

// The first time the new page opens, streamers are made from the streams
// already on the schedule, so nothing has to be set up again.
async function adoptOldSlots(guildId: string) {
  if (await prisma.scheduleStreamer.count({ where: { guildId } })) return;
  const slots = await prisma.streamSlot.findMany({ where: { guildId }, orderBy: { createdAt: "asc" } });
  if (!slots.length) return;
  const byName = new Map<string, typeof slots>();
  for (const s of slots) byName.set(s.streamer.toLowerCase(), [...(byName.get(s.streamer.toLowerCase()) ?? []), s]);
  let i = 0;
  for (const group of byName.values()) {
    const first = group[0];
    const socials: StreamerSocial[] = [];
    for (const s of group) for (const p of cleanSlotPlatforms(s.platforms)) {
      if (p.link && !socials.some((x) => x.type === p.platform)) socials.push({ type: p.platform, url: p.link, live: true });
    }
    const streamer = await prisma.scheduleStreamer.create({
      data: {
        guildId,
        name: first.streamer,
        color: STREAMER_COLORS[i++ % STREAMER_COLORS.length],
        userId: first.userId,
        socials: socials as unknown as Prisma.InputJsonValue,
        game: first.title,
        title: first.streamTitle,
        startMinutes: first.startMinutes,
        durationMin: first.durationMin,
      },
    });
    await prisma.streamSlot.updateMany({ where: { id: { in: group.map((s) => s.id) } }, data: { streamerId: streamer.id } });
  }
  await saveGames(guildId, slots.map((s) => s.title).reverse());
}

// A streamer with no Discord account picked gets one when exactly one member
// has the same name (username, display name or nickname), so their real
// avatar shows. Each name is only looked up once per server start.
const triedNames = new Set<string>();
const sameName = (a: string, b: string | null | undefined) => !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
async function linkStreamersToDiscord(guildId: string, streamers: Array<{ id: string; name: string; userId: string | null }>) {
  const subs = await prisma.streamSubscription.findMany({ where: { guildId, discordUserId: { not: null } }, select: { channelName: true, displayName: true, discordUserId: true } });
  for (const s of streamers) {
    if (s.userId) continue;
    const key = `${guildId}:${s.name.toLowerCase()}`;
    if (triedNames.has(key)) continue;
    triedNames.add(key);
    // A Going Live streamer with the same name already knows their account.
    let found = subs.find((x) => sameName(s.name, x.displayName) || sameName(s.name, x.channelName.replace(/^@/, "")))?.discordUserId ?? null;
    if (!found) {
      const hits = (await searchGuildMembers(guildId, s.name, 10).catch(() => [])).filter((m) => sameName(s.name, m.username) || sameName(s.name, m.nickname));
      if (hits.length === 1) found = hits[0].id;
    }
    if (found) {
      await prisma.scheduleStreamer.update({ where: { id: s.id }, data: { userId: found } }).catch(() => null);
      s.userId = found;
    }
  }
}

router.get("/guilds/:guildId/stream-schedule", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  await adoptOldSlots(guildId);
  const [config, streamers, slots, recent, subs] = await Promise.all([
    prisma.streamExtrasConfig.findUnique({ where: { guildId } }),
    prisma.scheduleStreamer.findMany({ where: { guildId }, orderBy: { createdAt: "asc" } }),
    prisma.streamSlot.findMany({ where: { guildId }, orderBy: [{ startMinutes: "asc" }] }),
    prisma.scheduleRecent.findMany({ where: { guildId }, orderBy: { updatedAt: "desc" }, take: 40 }),
    prisma.streamSubscription.findMany({ where: { guildId }, select: { platform: true, channelName: true, displayName: true, discordUserId: true }, take: 200 }),
  ]);
  await linkStreamersToDiscord(guildId, streamers);
  res.json({
    config: {
      scheduleChannelId: config?.scheduleChannelId ?? null,
      scheduleTimezone: config?.scheduleTimezone ?? STREAM_EXTRAS_DEFAULTS.scheduleTimezone,
      scheduleCreateEvents: config?.scheduleCreateEvents ?? STREAM_EXTRAS_DEFAULTS.scheduleCreateEvents,
      scheduleWeeksAhead: config?.scheduleWeeksAhead ?? 0,
      scheduleEmbedId: config?.scheduleEmbedId ?? null,
      schedulePostStyle: config?.schedulePostStyle ?? "calendar",
      scheduleCalendar: config?.scheduleCalendar ?? true,
      scheduleCalendarLayout: config?.scheduleCalendarLayout ?? "month",
      scheduleCalendarLook: config?.scheduleCalendarLook ?? "steel",
      scheduleDayPicker: config?.scheduleDayPicker === "both" || !config ? "buttons" : config.scheduleDayPicker,
      scheduleCalendarPlace: config?.scheduleCalendarPlace ?? "inside",
      schedulePin: config?.schedulePin ?? false,
      scheduleLook: cleanScheduleLook(config?.scheduleLook),
      scheduleEventsMode: config?.scheduleEventsMode ?? "next",
      scheduleAddButton: config?.scheduleAddButton ?? true,
      // The public calendar page (Open full calendar / Add to my calendar).
      pageUrl: schedulePageUrl(publicBase(req), guildId),
    },
    streamers: streamers.map((s) => ({ ...s, socials: cleanSocials(s.socials) })),
    slots: slots.map((s) => ({ ...s, platforms: cleanSlotPlatforms(s.platforms), skipDates: Array.isArray(s.skipDates) ? s.skipDates : [] })),
    games: cleanGames(config?.scheduleGames),
    note: lastScheduleNote(guildId),
    recent: recent.filter((r) => streamers.some((s) => s.id === r.streamerId)),
    // Going Live streamers, to add in one tap.
    goingLive: subs.map((s) => ({ platform: s.platform, name: s.displayName || s.channelName.replace(/^@/, ""), url: platformInfo(s.platform).url(s.channelName), userId: s.discordUserId ?? null })),
  });
});

// ---- Streamers ----
router.post("/guilds/:guildId/stream-schedule/streamers", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  if ((await prisma.scheduleStreamer.count({ where: { guildId } })) >= 50) return res.status(400).json({ error: "That's 50 streamers, the most a schedule can have." });
  const data = streamerData(req.body ?? {});
  const streamer = await prisma.scheduleStreamer.create({ data: { guildId, ...data } });
  await saveGames(guildId, [data.game]);
  res.status(201).json({ streamer: { ...streamer, socials: cleanSocials(streamer.socials) } });
});

router.put("/guilds/:guildId/stream-schedule/streamers/:id", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const existing = await prisma.scheduleStreamer.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.guildId !== guildId) return res.status(404).json({ error: "That streamer is gone." });
  const data = streamerData(req.body ?? {});
  const streamer = await prisma.scheduleStreamer.update({ where: { id: existing.id }, data });
  await saveGames(guildId, [data.game]);
  // Their planned streams pick up the new name and watch links.
  const slots = await prisma.streamSlot.findMany({ where: { guildId, streamerId: existing.id } });
  const socials = cleanSocials(streamer.socials);
  for (const s of slots) {
    const platforms = slotPlatformsFor(socials, s.title);
    await prisma.streamSlot.update({
      where: { id: s.id },
      data: { streamer: streamer.name, userId: streamer.userId ?? s.userId, platforms: platforms as unknown as Prisma.InputJsonValue, link: platforms[0]?.link ?? null },
    });
  }
  res.json({ streamer: { ...streamer, socials }, note: slots.length ? await refresh(guildId) : null });
});

router.delete("/guilds/:guildId/stream-schedule/streamers/:id", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const existing = await prisma.scheduleStreamer.findUnique({ where: { id: req.params.id } });
  if (!existing || existing.guildId !== guildId) return res.status(404).json({ error: "That streamer is gone." });
  const slots = await prisma.streamSlot.findMany({ where: { guildId, streamerId: existing.id }, select: { id: true } });
  const client = getBotClient();
  const { removeStreamSlot } = client ? await import("@spartacus/bot") : { removeStreamSlot: null };
  for (const s of slots) {
    if (client && removeStreamSlot) await removeStreamSlot(client, s.id);
    else await prisma.streamSlot.delete({ where: { id: s.id } }).catch(() => null);
  }
  await prisma.scheduleRecent.deleteMany({ where: { guildId, streamerId: existing.id } });
  await prisma.scheduleStreamer.delete({ where: { id: existing.id } });
  res.json({ note: slots.length ? await refresh(guildId) : null });
});

// ---- Planning streams ----
// One or more days for one streamer. A one-time stream already on that day
// for them is replaced.
router.post("/guilds/:guildId/stream-schedule/streams", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const b = (req.body ?? {}) as Record<string, unknown>;
  const streamer = typeof b.streamerId === "string" ? await prisma.scheduleStreamer.findUnique({ where: { id: b.streamerId } }) : null;
  if (!streamer || streamer.guildId !== guildId) return res.status(400).json({ error: "Pick a streamer first." });
  let dates = [...new Set((Array.isArray(b.dates) ? b.dates : []).map(cleanScheduleDate).filter((d): d is string => !!d))].sort().slice(0, 62);
  if (!dates.length) return res.status(400).json({ error: "Pick at least one day." });
  const repeat = repeatOf(b) ?? "ONCE";
  // Every day / weekdays / weekends already cover the other days: one is enough.
  if (MANY_DAYS.has(repeat)) dates = dates.slice(0, 1);
  const game = text(b.game, 80) ?? streamer.game;
  const title = text(b.title, 100) ?? streamer.title;
  const startMinutes = int(b.startMinutes, 0, 1439, streamer.startMinutes);
  const durationMin = int(b.durationMin, 15, 1440, streamer.durationMin);
  const platforms = slotPlatformsFor(cleanSocials(streamer.socials), game);

  const replaced = await prisma.streamSlot.findMany({ where: { guildId, streamerId: streamer.id, repeat: "ONCE", startDate: { in: dates } }, select: { id: true } });
  if ((await prisma.streamSlot.count({ where: { guildId } })) - replaced.length + dates.length > MAX_SLOTS) {
    return res.status(400).json({ error: `The schedule is full (${MAX_SLOTS} streams). Remove some old ones first.` });
  }
  const client = getBotClient();
  if (replaced.length) {
    const { removeStreamSlot } = client ? await import("@spartacus/bot") : { removeStreamSlot: null };
    for (const r of replaced) {
      if (client && removeStreamSlot) await removeStreamSlot(client, r.id);
      else await prisma.streamSlot.delete({ where: { id: r.id } }).catch(() => null);
    }
  }
  for (const date of dates) {
    await prisma.streamSlot.create({
      data: {
        guildId,
        streamerId: streamer.id,
        streamer: streamer.name,
        userId: streamer.userId,
        title: game,
        streamTitle: title,
        link: platforms[0]?.link ?? null,
        platforms: platforms as unknown as Prisma.InputJsonValue,
        repeat,
        startDate: date,
        dayOfWeek: dayOfDate(date),
        startMinutes,
        durationMin,
      },
    });
  }
  await saveGames(guildId, [game]);
  await rememberRecent(guildId, { streamerId: streamer.id, game, title, startMinutes, durationMin, date: dates[dates.length - 1] });
  res.status(201).json({ added: dates.length, note: await refresh(guildId) });
});

// Change one planned stream (for a repeating one, every week).
router.put("/guilds/:guildId/stream-schedule/streams/:id", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const slot = await prisma.streamSlot.findUnique({ where: { id: req.params.id } });
  if (!slot || slot.guildId !== guildId) return res.status(404).json({ error: "That stream is gone." });
  const b = (req.body ?? {}) as Record<string, unknown>;
  const streamer = slot.streamerId ? await prisma.scheduleStreamer.findUnique({ where: { id: slot.streamerId } }) : null;
  const game = text(b.game, 80) ?? slot.title;
  const title = text(b.title, 100);
  const startMinutes = int(b.startMinutes, 0, 1439, slot.startMinutes);
  const durationMin = int(b.durationMin, 15, 1440, slot.durationMin);
  // A new repeat. "Just once" keeps only the day that was tapped; a repeat
  // starts from its first day (or the tapped day for one that had none).
  const date = cleanScheduleDate(b.date) ?? slot.startDate;
  let repeat = slot.repeat;
  let startDate = slot.startDate;
  const wanted = repeatOf(b);
  if (wanted && wanted !== repeat) {
    if (wanted === "ONCE") {
      if (!date) return res.status(400).json({ error: "Pick the day to keep." });
      startDate = date;
    } else if (repeat === "ONCE" || !startDate) {
      startDate = date;
    }
    repeat = wanted;
  }
  const platforms = streamer ? slotPlatformsFor(cleanSocials(streamer.socials), game) : cleanSlotPlatforms(slot.platforms).map((p) => ({ ...p, category: game }));
  await prisma.streamSlot.update({
    where: { id: slot.id },
    data: {
      title: game,
      streamTitle: title,
      startMinutes,
      durationMin,
      repeat,
      startDate,
      dayOfWeek: startDate ? dayOfDate(startDate) : slot.dayOfWeek,
      platforms: platforms as unknown as Prisma.InputJsonValue,
      link: platforms[0]?.link ?? slot.link,
    },
  });
  await saveGames(guildId, [game]);
  if (slot.streamerId && date) await rememberRecent(guildId, { streamerId: slot.streamerId, game, title, startMinutes, durationMin, date });
  res.json({ note: await refresh(guildId) });
});

// Skip one day of a repeating stream (a one-time stream is just removed).
router.post("/guilds/:guildId/stream-schedule/streams/:id/skip", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const slot = await prisma.streamSlot.findUnique({ where: { id: req.params.id } });
  if (!slot || slot.guildId !== guildId) return res.status(404).json({ error: "That stream is gone." });
  const date = cleanScheduleDate((req.body ?? {}).date);
  if (!date) return res.status(400).json({ error: "Pick the day to skip." });
  if (slot.repeat === "ONCE") {
    const client = getBotClient();
    if (client) await (await import("@spartacus/bot")).removeStreamSlot(client, slot.id);
    else await prisma.streamSlot.delete({ where: { id: slot.id } });
  } else {
    const skip = Array.isArray(slot.skipDates) ? (slot.skipDates as string[]).filter((d) => typeof d === "string" && d >= addDaysIso(date, -90)) : [];
    if (!skip.includes(date)) skip.push(date);
    await prisma.streamSlot.update({ where: { id: slot.id }, data: { skipDates: skip.slice(-60) as unknown as Prisma.InputJsonValue } });
  }
  res.json({ note: await refresh(guildId) });
});

// ---- Post settings preview: the real picture and the real website page, from a draft ----
function draftParts(b: Record<string, unknown>) {
  return {
    look: cleanScheduleLook(b.look),
    theme: ((CALENDAR_LOOKS as readonly unknown[]).includes(b.theme) ? b.theme : "steel") as CalendarLook,
    layout: ((CALENDAR_LAYOUTS as readonly unknown[]).includes(b.layout) ? b.layout : "month") as CalendarLayout,
  };
}
router.post("/guilds/:guildId/stream-schedule/preview/picture", requireAuth, requireGuildPermission, async (req, res) => {
  const s = await loadSchedule(req.params.guildId, false);
  if (!s) return res.status(404).json({ error: "Not found." });
  const d = draftParts((req.body ?? {}) as Record<string, unknown>);
  const { renderScheduleCalendar } = await import("@spartacus/bot");
  const png = await renderScheduleCalendar({ guildName: s.name, timeZone: s.tz, layout: d.layout, look: d.theme, style: d.look, slots: s.slots, colors: s.colors });
  res.setHeader("Cache-Control", "no-store");
  res.type("image/png").send(png);
});
router.post("/guilds/:guildId/stream-schedule/preview/page", requireAuth, requireGuildPermission, async (req, res) => {
  const s = await loadSchedule(req.params.guildId, false);
  if (!s) return res.status(404).json({ error: "Not found." });
  const d = draftParts((req.body ?? {}) as Record<string, unknown>);
  res.setHeader("Cache-Control", "no-store");
  res.type("text/html").send(buildSchedulePage(req.params.guildId, { ...s, look: d.look, theme: d.theme }, publicBase(req)));
});

// ---- Saved games ----
router.put("/guilds/:guildId/stream-schedule/games", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const games = cleanGames((req.body ?? {}).games);
  await prisma.streamExtrasConfig.upsert({
    where: { guildId },
    create: { guildId, scheduleGames: games as unknown as Prisma.InputJsonValue },
    update: { scheduleGames: games as unknown as Prisma.InputJsonValue },
  });
  res.json({ games });
});

export default router;

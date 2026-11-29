import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  GuildScheduledEventEntityType,
  GuildScheduledEventPrivacyLevel,
  StringSelectMenuBuilder,
  type BaseMessageOptions,
  type Client,
  type Guild,
} from "discord.js";
import type { StreamExtrasConfig, StreamSlot } from "@prisma/client";
import {
  CALENDAR_DAYS,
  CALENDAR_LAYOUTS,
  CALENDAR_LOOKS,
  SCHEDULE_DEFAULT_TITLE,
  SCHEDULE_POST_DEFAULTS,
  cleanScheduleLook,
  defaultScheduleText,
  fillScheduleText,
  SCHEDULE_TIPS,
  addDaysIso,
  buildScheduleWeeks,
  cleanSlotPlatforms,
  describeRepeat,
  formatTimeOfDay,
  isValidTimezone,
  nextOccurrence,
  scheduleOccurrences,
  schedulePageUrl,
  todayIn,
  type CalendarLayout,
  type CalendarLook,
  type DayPicker,
  type ScheduleWeek,
} from "@spartacus/shared";
import { renderScheduleCalendar } from "./scheduleCalendar";
import { apiBase } from "./accounts";
import { resolveSavedEmbed, buildSavedEmbedPayload } from "../../lib/savedEmbedRender";
import { createHash } from "node:crypto";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { isModuleEnabled } from "../../lib/moduleGate";

// The stream schedule: one post per week (the active week at the bottom, later
// weeks stacked above it), kept up to date in place, and (if switched on) a
// Discord event for each streamer's next slot so members can tap "Interested".

type ScheduleConfig = Pick<StreamExtrasConfig, "guildId" | "scheduleTimezone" | "scheduleEmbedId"> &
  Partial<Pick<StreamExtrasConfig, "scheduleWeeksAhead" | "schedulePostStyle" | "scheduleCalendar" | "scheduleCalendarLayout" | "scheduleCalendarLook" | "scheduleDayPicker" | "scheduleAddButton" | "scheduleCalendarPlace" | "scheduleLook">>;

// The day buttons, the "Pick a day…" dropdown and the calendar links, under
// this week's post. Discord allows 5 rows, counting any the post's design has.
function scheduleComponents(config: ScheduleConfig, slots: StreamSlot[], tz: string, used: number): ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] {
  const rows: ActionRowBuilder<ButtonBuilder | StringSelectMenuBuilder>[] = [];
  let room = 5 - used;
  const links = config.scheduleAddButton !== false;
  if (links) room--;
  // "both" was an older choice: buttons now.
  const picker = (config.scheduleDayPicker === "both" ? "buttons" : (config.scheduleDayPicker ?? "buttons")) as DayPicker;
  const layout = (CALENDAR_LAYOUTS as readonly string[]).includes(config.scheduleCalendarLayout ?? "") ? (config.scheduleCalendarLayout as CalendarLayout) : "month";
  const today = todayIn(tz);
  // The days with a stream, from today, as far as the calendar goes (at least two weeks).
  const dow = (new Date(`${today}T12:00:00Z`).getUTCDay() + 6) % 7;
  const span = Math.max(14, layout === "month" ? CALENDAR_DAYS.month - dow : CALENDAR_DAYS[layout]);
  const occ = scheduleOccurrences(slots, tz, today, span);
  const days = [...new Set(occ.map((o) => o.date))];
  const nice = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...o });

  if (days.length && picker === "buttons") {
    const buttonRows = Math.min(room, 4);
    const buttons = days.slice(0, Math.max(0, buttonRows) * 5).map((d) =>
      new ButtonBuilder().setCustomId(`sched:day:${d}`).setLabel(`${nice(d, { weekday: "short" })} ${Number(d.slice(8))}`).setStyle(ButtonStyle.Secondary)
    );
    for (let i = 0; i < buttons.length; i += 5) {
      rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(buttons.slice(i, i + 5)));
      room--;
    }
  }
  if (days.length && room > 0 && picker === "dropdown") {
    const menu = new StringSelectMenuBuilder()
      .setCustomId("sched:pick")
      .setPlaceholder("Pick a day…")
      .addOptions(
        days.slice(0, 25).map((d) => {
          const what = occ
            .filter((o) => o.date === d)
            .map((o) => `${formatTimeOfDay(o.slot.startMinutes)} · ${o.slot.title || o.slot.streamTitle || o.slot.streamer}`)
            .join(" · ");
          return { label: nice(d, { weekday: "short", month: "short", day: "numeric" }), description: what.slice(0, 100) || "Streams", value: d };
        })
      );
    rows.push(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu));
    room--;
  }
  if (links) {
    // One button at the very bottom: the calendar page, where members can also add it to their own calendar.
    const open = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Open full calendar").setEmoji("🌐").setURL(schedulePageUrl(apiBase(), config.guildId));
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(open));
  }
  return rows;
}

// The calendar post's text: what the picture shows and what each button does,
// worded for what's actually under the post.
// Your own words (Post words), or the default that matches what's under the post.
export function calendarHowTo(config: ScheduleConfig, tz: string, slots: StreamSlot[] = []): string {
  const look = cleanScheduleLook(config.scheduleLook);
  const layout = ((CALENDAR_LAYOUTS as readonly string[]).includes(config.scheduleCalendarLayout ?? "") ? config.scheduleCalendarLayout : "month") as CalendarLayout;
  const text = look.text || defaultScheduleText({ layout, picker: (config.scheduleDayPicker ?? "buttons") as DayPicker, websiteButton: config.scheduleAddButton !== false });
  const zone = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "long" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? tz;
  const today = todayIn(tz);
  const days = layout === "month" ? 35 : CALENDAR_DAYS[layout];
  const nice = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  return fillScheduleText(text, { timezone: zone, range: `${nice(today)} – ${nice(addDaysIso(today, days - 1))}`, count: scheduleOccurrences(slots, tz, today, days).length });
}

// One week's post: the look built in the dashboard (or a library embed, or the
// default), with that week's days added under its first embed. This week's
// post also gets the calendar picture and the buttons.
async function weekPayload(config: ScheduleConfig, week: ScheduleWeek, tz: string, extras?: { calendar?: Buffer | null; slots: StreamSlot[] }): Promise<BaseMessageOptions> {
  const tokens: Record<string, string> = {
    "{timezone}": tz,
    "{when}": week.when,
    "{week}": week.label,
    "{count}": `${week.total} stream${week.total === 1 ? "" : "s"}`,
    // The tips only go on the active week, the bottom post.
    "{tips}": week.index === 0 ? SCHEDULE_TIPS : "",
  };
  const design = await resolveSavedEmbed(config.scheduleEmbedId);
  const built = design ? await buildSavedEmbedPayload(config.guildId, design, tokens) : null;
  // The calendar style: just the picture, with how to use the buttons. (Needs the picture.)
  const calendarOnly = (config.schedulePostStyle ?? "calendar") === "calendar" && !!extras?.calendar;
  let first: EmbedBuilder;
  const rest: EmbedBuilder[] = [];
  if (built?.embeds?.length) {
    first = EmbedBuilder.from(built.embeds[0] as EmbedBuilder);
    for (const e of built.embeds.slice(1)) rest.push(EmbedBuilder.from(e as EmbedBuilder));
  } else if (calendarOnly) {
    const look = cleanScheduleLook(config.scheduleLook);
    first = new EmbedBuilder().setColor(look.side as `#${string}`).setTitle(look.title || SCHEDULE_DEFAULT_TITLE);
  } else {
    const d = SCHEDULE_POST_DEFAULTS;
    const fill = (s: string) => Object.entries(tokens).reduce((out, [k, v]) => out.split(k).join(v), s);
    first = new EmbedBuilder().setColor((week.index === 0 ? "#5865F2" : "#7B99BC") as `#${string}`).setTitle(fill(d.title)).setDescription(fill(d.description));
    if (d.footer) first.setFooter({ text: fill(d.footer) });
  }
  if (calendarOnly) {
    const top = built?.embeds?.length ? (first.data.description?.trim() ?? "") : "";
    first.setDescription(`${top ? `${top}\n\n` : ""}${calendarHowTo(config, tz, extras?.slots ?? [])}`.slice(0, 4096));
  } else if (config.schedulePostStyle === "classic") {
    // A box per day under the post.
    const room = 25 - (first.data.fields?.length ?? 0);
    if (room > 0) first.addFields(week.fields.slice(0, room));
  } else {
    // Clean: the week as text under the post's own description.
    const top = first.data.description?.trim() ?? "";
    first.setDescription(`${top ? `${top}\n\n` : ""}${week.text}`.slice(0, 4096));
  }
  const components = [...(built?.components ?? [])];
  const files: AttachmentBuilder[] = [];
  if (extras) {
    if (extras.calendar) {
      files.push(new AttachmentBuilder(extras.calendar, { name: "stream-calendar.png" }));
      // Inside the embed box, or attached to the message on its own (outside the box).
      if (config.scheduleCalendarPlace === "inside") first.setImage("attachment://stream-calendar.png");
    }
    components.push(...(scheduleComponents(config, extras.slots, tz, components.length) as typeof components));
  }
  return { content: built?.content || undefined, embeds: [first, ...rest].slice(0, 10), components: components.slice(0, 5), files, allowedMentions: { parse: [] as never[] } };
}

// Every week's post, active week first. This week's gets the calendar picture.
export async function schedulePayloads(config: ScheduleConfig, slots: StreamSlot[], guildName = "Stream"): Promise<BaseMessageOptions[]> {
  const tz = isValidTimezone(config.scheduleTimezone) ? config.scheduleTimezone : "UTC";
  const weeks = buildScheduleWeeks(slots, tz, config.scheduleWeeksAhead ?? 1);
  let calendar: Buffer | null = null;
  if (config.scheduleCalendar !== false) {
    const streamers = await prisma.scheduleStreamer.findMany({ where: { guildId: config.guildId }, select: { id: true, color: true } }).catch(() => []);
    calendar = await renderScheduleCalendar({
      guildName,
      timeZone: tz,
      layout: ((CALENDAR_LAYOUTS as readonly string[]).includes(config.scheduleCalendarLayout ?? "") ? config.scheduleCalendarLayout : "month") as CalendarLayout,
      look: ((CALENDAR_LOOKS as readonly string[]).includes(config.scheduleCalendarLook ?? "") ? config.scheduleCalendarLook : "steel") as CalendarLook,
      slots,
      colors: new Map(streamers.map((s) => [s.id, s.color])),
    }).catch((err) => {
      logError("bot", err, config.guildId);
      return null;
    });
  }
  return Promise.all(weeks.map((w) => weekPayload(config, w, tz, w.index === 0 ? { calendar, slots } : undefined)));
}

// Kept for /schedule view and anything that wants one message: the active week.
export async function schedulePayload(config: ScheduleConfig, slots: StreamSlot[], guildName?: string): Promise<BaseMessageOptions> {
  return (await schedulePayloads({ ...config, scheduleWeeksAhead: 0 }, slots, guildName))[0];
}

const idList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

// The week posts. Posted once in reverse (the furthest week first, so the
// active week ends up at the bottom), then edited in place, so as weeks finish
// everything moves up a post without reposting. Only reposted when the number
// of weeks changes or a post was deleted.
export async function refreshSchedule(client: Client, guildId: string, force = false): Promise<{ ok: boolean; error?: string }> {
  const config = await prisma.streamExtrasConfig.findUnique({ where: { guildId } });
  if (!config?.scheduleChannelId) return { ok: false, error: "Pick a schedule channel first." };
  const slots = await prisma.streamSlot.findMany({ where: { guildId }, orderBy: [{ dayOfWeek: "asc" }, { startMinutes: "asc" }] });
  const ids = idList(config.scheduleMessageIds);
  const hash = createHash("sha1")
    // The hour is in it so "Today" and the weeks move along by themselves.
    .update(JSON.stringify([config.scheduleTimezone, config.scheduleEmbedId, config.scheduleWeeksAhead, config.schedulePostStyle, config.scheduleCalendar, config.scheduleCalendarLayout, config.scheduleCalendarLook, config.scheduleDayPicker, config.scheduleAddButton, config.scheduleCalendarPlace, config.schedulePin, config.scheduleLook, new Date().toISOString().slice(0, 13), slots.map((s) => [s.id, s.streamer, s.title, s.link, s.dayOfWeek, s.startMinutes, s.durationMin, s.repeat, s.startDate, s.skipDates, s.streamTitle, s.message, s.platforms])]))
    .digest("hex");
  if (!force && hash === config.scheduleHash && ids.length) return { ok: true };
  const channel = await client.channels.fetch(config.scheduleChannelId).catch(() => null);
  if (!isSendableChannel(channel) || !("messages" in channel)) return { ok: false, error: "Spartacus can't post in the schedule channel." };

  // Top to bottom: the furthest week first, the active week last.
  const guildName = client.guilds.cache.get(guildId)?.name ?? "Stream";
  const ordered = (await schedulePayloads(config, slots, guildName)).reverse();

  let kept = ids.length === ordered.length;
  if (kept) {
    for (let i = 0; i < ordered.length && kept; i++) {
      const msg = await channel.messages.fetch(ids[i]).catch(() => null);
      // attachments: [] swaps the old calendar picture for the new one.
      if (!msg || !(await msg.edit({ ...ordered[i], attachments: [] }).then(() => true).catch(() => false))) kept = false;
      // Pinned only when the switch is on.
      else if (msg.pinned !== config.schedulePin) await (config.schedulePin ? msg.pin() : msg.unpin()).catch(() => null);
    }
  }
  let newIds = ids;
  if (!kept) {
    // Clear the old posts (and the single post from before) and post them fresh, in order.
    for (const id of new Set([...ids, ...(config.scheduleMessageId ? [config.scheduleMessageId] : [])])) {
      const old = await channel.messages.fetch(id).catch(() => null);
      await old?.delete().catch(() => null);
    }
    newIds = [];
    for (const payload of ordered) {
      const msg = await channel.send(payload).catch((err) => {
        logError("bot", err, guildId);
        return null;
      });
      if (!msg) return { ok: false, error: "Discord wouldn't take the post." };
      newIds.push(msg.id);
    }
    // Pin this week's post (the bottom one), only if that's switched on.
    if (config.schedulePin) {
      const bottom = await channel.messages.fetch(newIds[newIds.length - 1]).catch(() => null);
      await bottom?.pin().catch(() => null);
    }
  }
  await prisma.streamExtrasConfig.update({
    where: { id: config.id },
    data: { scheduleMessageIds: newIds, scheduleMessageId: newIds[newIds.length - 1] ?? null, scheduleHash: hash },
  });
  return { ok: true };
}

async function dropEvent(guild: Guild, slot: StreamSlot) {
  if (!slot.discordEventId) return;
  await guild.scheduledEvents.delete(slot.discordEventId).catch(() => null);
  await prisma.streamSlot.update({ where: { id: slot.id }, data: { discordEventId: null, eventAt: null } }).catch(() => null);
}

// Discord events for the coming streams, each for its next start, so the
// Events list stays short: just the next stream (the default), the next for
// each streamer, the next 7 days, or every planned stream. When one passes,
// the next is made. Turning it off removes them all.
export async function syncScheduleEvents(client: Client, guildId: string): Promise<string | null> {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) return null;
  const config = await prisma.streamExtrasConfig.findUnique({ where: { guildId } });
  const slots = await prisma.streamSlot.findMany({ where: { guildId } });
  if (!config?.scheduleCreateEvents) {
    for (const s of slots) await dropEvent(guild, s);
    return null;
  }
  const tz = isValidTimezone(config.scheduleTimezone) ? config.scheduleTimezone : "UTC";
  const upcoming = slots
    .map((slot) => ({ slot, next: nextOccurrence(tz, slot) }))
    .filter((x): x is { slot: StreamSlot; next: Date } => !!x.next)
    .sort((a, b) => a.next.getTime() - b.next.getTime());
  const mode = config.scheduleEventsMode;
  let chosen = upcoming;
  if (mode === "week") chosen = upcoming.filter((x) => x.next.getTime() - Date.now() <= 7 * 86_400_000);
  else if (mode === "each") {
    const seen = new Set<string>();
    chosen = upcoming.filter((x) => {
      const who = x.slot.streamerId ?? x.slot.streamer.toLowerCase();
      if (seen.has(who)) return false;
      seen.add(who);
      return true;
    });
  } else if (mode !== "all") chosen = upcoming.slice(0, 1);
  // Discord allows 100 events per server; stay well under it.
  chosen = chosen.slice(0, 50);
  const keep = new Map(chosen.map((x) => [x.slot.id, x.next]));
  let problem: string | null = null;
  for (const slot of slots) {
    const next = keep.get(slot.id);
    if (!next) {
      await dropEvent(guild, slot);
      continue;
    }
    if (slot.discordEventId && slot.eventAt && slot.eventAt.getTime() === next.getTime()) continue;
    await dropEvent(guild, slot);
    const name = `${slot.streamer}${slot.streamTitle || slot.title ? `: ${slot.streamTitle || slot.title}` : ""}`.slice(0, 100);
    const firstLink = slot.link || cleanSlotPlatforms(slot.platforms).find((p) => p.link)?.link || null;
    try {
      const event = await guild.scheduledEvents.create({
        name,
        scheduledStartTime: next,
        scheduledEndTime: new Date(next.getTime() + slot.durationMin * 60_000),
        privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
        entityType: GuildScheduledEventEntityType.External,
        entityMetadata: { location: (firstLink || "Live stream").slice(0, 100) },
        description: [slot.message, `${describeRepeat(slot)} (${tz})`].filter(Boolean).join("\n\n").slice(0, 1000),
        reason: "Stream schedule",
      });
      await prisma.streamSlot.update({ where: { id: slot.id }, data: { discordEventId: event.id, eventAt: next } });
    } catch (err) {
      problem = err instanceof Error ? err.message : String(err);
      logError("bot", err, guildId);
    }
  }
  return problem;
}

export async function removeSlot(client: Client, slotId: string) {
  const slot = await prisma.streamSlot.findUnique({ where: { id: slotId } });
  if (!slot) return;
  const guild = client.guilds.cache.get(slot.guildId);
  if (guild) await dropEvent(guild, slot);
  await prisma.streamSlot.delete({ where: { id: slotId } }).catch(() => null);
}

// Everything after a change: the message, then the events.
export async function updateSchedule(client: Client, guildId: string, force = true) {
  const message = await refreshSchedule(client, guildId, force).catch((err) => ({ ok: false, error: String(err) }));
  const eventProblem = await syncScheduleEvents(client, guildId).catch((err) => String(err));
  return { message, eventProblem };
}

// One-time streams that are over stay for 60 days (the website and planner
// show them crossed out as past streams), then come off by themselves. Their
// Discord event goes as soon as they're over.
const KEEP_PAST_DAYS = 60;
async function dropFinished(client: Client, guildId: string, tz: string): Promise<boolean> {
  const once = await prisma.streamSlot.findMany({ where: { guildId, repeat: "ONCE" } });
  const cutoff = addDaysIso(todayIn(tz), -KEEP_PAST_DAYS);
  const guild = client.guilds.cache.get(guildId);
  let removed = false;
  for (const s of once) {
    if (nextOccurrence(tz, s, new Date(), s.durationMin * 60_000)) continue;
    if (s.startDate && s.startDate >= cutoff) {
      if (guild && s.discordEventId) await dropEvent(guild, s);
      continue;
    }
    await removeSlot(client, s.id);
    removed = true;
  }
  return removed;
}

// Every 10 minutes: keeps the message fresh, clears finished one-time streams
// and makes the next events.
export async function scheduleTick(client: Client) {
  const configs = await prisma.streamExtrasConfig.findMany({ where: { OR: [{ scheduleChannelId: { not: null } }, { scheduleCreateEvents: true }] } });
  for (const config of configs) {
    try {
      if (!(await isModuleEnabled(config.guildId, "STREAM_SCHEDULE"))) continue;
      const tz = isValidTimezone(config.scheduleTimezone) ? config.scheduleTimezone : "UTC";
      const removed = await dropFinished(client, config.guildId, tz);
      if (config.scheduleChannelId) await refreshSchedule(client, config.guildId, removed);
      if (config.scheduleCreateEvents) await syncScheduleEvents(client, config.guildId);
    } catch (err) {
      logError("bot", err, config.guildId);
    }
  }
}
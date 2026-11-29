// Stream Schedule module: repeats and skipped days, socials, saved games.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SCHEDULE_LOOK_DEFAULTS, cleanScheduleLook, defaultScheduleText, fillScheduleText, addDaysIso, cleanWeekText, cleanGames, cleanSocials, nextOccurrence, occursOn, rememberGame, slotPlatformsFor, socialHandle, socialHandleOk, streamerSocialUrl } from "../packages/shared";

test("stream schedule: weekly from a start date, with a skipped day", () => {
  // 2026-12-01 is a Tuesday (dayOfWeek 2).
  const slot = { repeat: "WEEKLY", dayOfWeek: 2, startMinutes: 20 * 60, startDate: "2026-12-01", skipDates: ["2026-12-08"] };
  assert.equal(occursOn(slot, "2026-11-24"), false, "not before the first one");
  assert.equal(occursOn(slot, "2026-12-01"), true);
  assert.equal(occursOn(slot, "2026-12-08"), false, "skipped");
  assert.equal(occursOn(slot, "2026-12-15"), true, "back the week after");
  assert.equal(occursOn(slot, "2026-12-02"), false, "only Tuesdays");
  // The bot's next stream after Dec 2 jumps over the skipped day.
  const next = nextOccurrence("UTC", slot, new Date("2026-12-02T00:00:00Z"));
  assert.equal(next?.toISOString(), "2026-12-15T20:00:00.000Z");
});

test("stream schedule: every other week, monthly and weekdays from a start day", () => {
  const biweekly = { repeat: "BIWEEKLY", dayOfWeek: 1, startMinutes: 1320, startDate: "2026-11-30", skipDates: ["2026-12-28"] };
  assert.deepEqual(["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-28", "2027-01-11"].map((d) => occursOn(biweekly, d)), [true, false, true, false, true]);
  const monthly = { repeat: "MONTHLY", dayOfWeek: 1, startMinutes: 1320, startDate: "2026-11-30" };
  assert.ok(occursOn(monthly, "2026-12-30"));
  assert.ok(occursOn(monthly, "2027-02-28"), "the last day when the month is shorter");
  const weekdays = { repeat: "WEEKDAYS", dayOfWeek: 1, startMinutes: 1320, startDate: "2026-11-30" };
  assert.deepEqual(["2026-11-27", "2026-12-04", "2026-12-05"].map((d) => occursOn(weekdays, d)), [false, true, false]);
});

test("stream schedule: a one-time stream is only on its day", () => {
  const slot = { repeat: "ONCE", dayOfWeek: 6, startMinutes: 18 * 60, startDate: "2026-12-05" };
  assert.equal(occursOn(slot, "2026-12-05"), true);
  assert.equal(occursOn(slot, "2026-12-12"), false);
  assert.equal(addDaysIso("2026-12-29", 7), "2027-01-05");
});

test("stream schedule: socials from a link, a site or a username", () => {
  assert.equal(streamerSocialUrl("twitch", "deputyspartan"), "https://twitch.tv/deputyspartan");
  assert.equal(streamerSocialUrl("tiktok", "@deputy"), "https://tiktok.com/@deputy");
  assert.equal(streamerSocialUrl("kick", "kick.com/deputy"), "https://kick.com/deputy");
  assert.equal(streamerSocialUrl("website", "https://outpost.gg"), "https://outpost.gg");
  assert.equal(streamerSocialUrl("x", "  "), null);

  const socials = cleanSocials([
    { type: "kick", url: "deputy", live: true },
    { type: "x", url: "deputy", live: true }, // X can't be a watch link
    { type: "nope", url: "https://example.com" },
    { type: "twitch", url: "" },
  ]);
  assert.deepEqual(socials, [
    { type: "kick", url: "https://kick.com/deputy", live: true },
    { type: "x", url: "https://x.com/deputy", live: false },
    { type: "other", url: "https://example.com", live: false },
  ]);
  // Only live stream platforms become watch links, with the game as the category.
  assert.deepEqual(slotPlatformsFor(socials, "GTA V"), [{ platform: "kick", link: "https://kick.com/deputy", category: "GTA V" }]);
});

test("stream schedule: just the username, from typing or a pasted link", () => {
  assert.equal(socialHandle("tiktok", "https://www.tiktok.com/@deputyspartan?lang=en"), "deputyspartan");
  assert.equal(socialHandle("youtube", "youtube.com/@DeputySpartan/videos"), "DeputySpartan");
  assert.equal(socialHandle("discord", "https://discord.com/invite/abc123"), "abc123");
  assert.equal(socialHandle("x", "https://twitter.com/Deputy"), "Deputy");
  assert.equal(socialHandle("bluesky", "https://bsky.app/profile/deputy.bsky.social"), "deputy.bsky.social");
  assert.equal(socialHandle("kick", "@DeputySpartan"), "DeputySpartan");
  assert.equal(socialHandle("website", "https://outpost.gg/store"), "outpost.gg/store");
  // Typed names stay as they are, and are checked against each site's rules.
  assert.equal(socialHandle("twitch", "deputyspartan"), "deputyspartan");
  assert.ok(socialHandleOk("twitch", "deputyspartan"));
  assert.ok(!socialHandleOk("twitch", "no spaces"));
  assert.ok(!socialHandleOk("x", "waytoolonghandle123"));
  assert.ok(socialHandleOk("bluesky", "deputy.bsky.social"));
  // New socials build their links too.
  assert.equal(streamerSocialUrl("bluesky", "deputy.bsky.social"), "https://bsky.app/profile/deputy.bsky.social");
  assert.equal(streamerSocialUrl("snapchat", "deputy"), "https://snapchat.com/add/deputy");
  assert.equal(streamerSocialUrl("kofi", "https://ko-fi.com/deputy"), "https://ko-fi.com/deputy");
  assert.equal(streamerSocialUrl("website", "outpost.gg"), "https://outpost.gg");
});

test("stream schedule: the clean post (next up, big days, game small, links once)", () => {
  const kick = [{ platform: "kick", link: "https://kick.com/deputy", category: "Rob Run" }];
  const base = { id: "a", streamer: "Deputy_Spartan", title: "Rob Run", streamTitle: "New server wipe", platforms: kick, dayOfWeek: 1, startMinutes: 22 * 60, durationMin: 180, link: null };
  const all = [
    { s: { ...base, message: "The grind for a Lamborghini!" }, at: new Date("2026-12-01T03:00:00Z"), day: "Monday, Nov 30" },
    { s: { ...base, id: "b" }, at: new Date("2026-12-02T03:00:00Z"), day: "Tuesday, Dec 1" },
  ];
  const text = cleanWeekText(all, true, new Date("2026-11-29T12:00:00Z"), ["Monday, Nov 30", "Tuesday, Dec 1", "Wednesday, Dec 2"]);
  assert.match(text, /^### Wednesday, Dec 2\n-# No stream$/m, "a day with no stream still shows");
  assert.match(text, /^### Monday, Nov 30\n-# ↑ Next up$/m, "next up's day points up to it");
  assert.match(text, /🔴 \*\*NEXT UP\*\* · <t:1796094000:R>/);
  assert.match(text, /^## Monday, Nov 30 · <t:1796094000:t>$/m, "the next stream's day is a big heading");
  assert.match(text, /^### Tuesday, Dec 1 · <t:1796180400:t>$/m, "later days are a heading too");
  assert.match(text, /^New server wipe$/m, "the title is plain text under the day");
  assert.match(text, /^-# 🎮 Rob Run$/m, "the game is small text");
  assert.match(text, /^-# 💬 The grind for a Lamborghini!$/m);
  assert.equal(text.match(/\[Kick\]/g)?.length, 2, "links: once under next up, once at the bottom");
  assert.equal(cleanWeekText([], true), "-# Nothing planned yet.");
  // A later week has no next up.
  assert.ok(!cleanWeekText(all, false).includes("NEXT UP"));
});

test("stream schedule: post words and look are kept to what's allowed", () => {
  const look = cleanScheduleLook({ title: "  My streams ", side: "#ff0000", accent: "red", weekStart: "mon", chip: "nope", rounded: false, webBtn: "   ", text: "Hi\r\nthere" });
  assert.equal(look.title, "My streams");
  assert.equal(look.side, "#FF0000");
  assert.equal(look.accent, SCHEDULE_LOOK_DEFAULTS.accent, "a bad color falls back");
  assert.equal(look.weekStart, "mon");
  assert.equal(look.chip, "game");
  assert.equal(look.rounded, false);
  assert.equal(look.webBtn, SCHEDULE_LOOK_DEFAULTS.webBtn, "an empty button gets its default text");
  assert.equal(look.text, "Hi\nthere");
  assert.deepEqual(cleanScheduleLook(null), SCHEDULE_LOOK_DEFAULTS);

  // The default words match what's under the post.
  const buttons = defaultScheduleText({ layout: "month", picker: "buttons", websiteButton: true });
  assert.match(buttons, /Tap a day/);
  assert.match(buttons, /Open full calendar/);
  const none = defaultScheduleText({ layout: "two", picker: "off", websiteButton: false });
  assert.ok(!none.includes("Remind me") && !none.includes("Open full calendar"));
  assert.match(none, /the next 2 weeks/);
  assert.equal(fillScheduleText("In {timezone}: {count} ({range})", { timezone: "Eastern", range: "Nov 29 – Dec 5", count: 1 }), "In Eastern: 1 stream (Nov 29 – Dec 5)");
});

test("stream schedule: saved games, newest first, no repeats", () => {
  let games: string[] = [];
  games = rememberGame(games, "Fortnite");
  games = rememberGame(games, "GTA V");
  games = rememberGame(games, "fortnite");
  games = rememberGame(games, "   ");
  assert.deepEqual(games, ["fortnite", "GTA V"]);
  assert.deepEqual(cleanGames(["A", "B", "a", 5]), ["A", "B"]);
});

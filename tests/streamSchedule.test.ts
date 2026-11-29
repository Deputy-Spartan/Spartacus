// Stream Schedule module: repeats and skipped days, socials, saved games.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addDaysIso, cleanGames, cleanSocials, nextOccurrence, occursOn, rememberGame, slotPlatformsFor, socialHandle, socialHandleOk, streamerSocialUrl } from "../packages/shared";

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

test("stream schedule: saved games, newest first, no repeats", () => {
  let games: string[] = [];
  games = rememberGame(games, "Fortnite");
  games = rememberGame(games, "GTA V");
  games = rememberGame(games, "fortnite");
  games = rememberGame(games, "   ");
  assert.deepEqual(games, ["fortnite", "GTA V"]);
  assert.deepEqual(cleanGames(["A", "B", "a", 5]), ["A", "B"]);
});

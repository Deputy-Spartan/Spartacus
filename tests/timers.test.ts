import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTimerInput, fillTimerText, timerClock, timerElapsed, timerEndMessage, timerMessage, TIMER_DEFAULTS, TIMER_NO_END } from "../packages/shared/timers";

test("the big clock counts to the minute", () => {
  assert.equal(timerClock(29 * 60_000 + 1), "30m left");
  assert.equal(timerClock(29 * 60_000), "29m left");
  assert.equal(timerClock(65 * 60_000), "1h 5m left");
  assert.equal(timerClock(26 * 3600_000), "1d 2h 0m left");
  assert.equal(timerClock(0), "Time's up");
});

test("tags become Discord time codes", () => {
  const end = Date.UTC(2026, 11, 5, 20, 0, 0);
  const u = end / 1000;
  assert.equal(fillTimerText("{name} {countdown} at {time} on {date}", end, "Movie"), `Movie <t:${u}:R> at <t:${u}:t> on <t:${u}:D>`);
});

test("pings only on the first post, and on the end post only when asked", () => {
  const end = Date.now() + 10 * 60_000;
  const t = { ...TIMER_DEFAULTS, ping: "123456789012345678", endsAt: end };
  assert.equal(timerMessage(t).content, "<@&123456789012345678>");
  assert.ok(!timerEndMessage(t).includes("<@&"));
  assert.ok(timerEndMessage({ ...t, rePing: true }).startsWith("<@&123456789012345678>"));
});

test("the big clock is in the post only when switched on", () => {
  const end = Date.now() + 10 * 60_000;
  assert.match(timerMessage({ ...TIMER_DEFAULTS, endsAt: end }).embed!.description!, /## 10m left/);
  assert.doesNotMatch(timerMessage({ ...TIMER_DEFAULTS, bigClock: false, endsAt: end }).embed!.description!, /left/);
});

test("count-up timers count from the start and never end", () => {
  const now = Date.now();
  const start = now - (18 * 60 + 51) * 60_000;
  const m = timerMessage({ ...TIMER_DEFAULTS, mode: "up", startsAt: start, endsAt: TIMER_NO_END }, now);
  assert.match(m.embed!.description!, /## 18h 51m\n/);
  assert.equal(m.embed!.footer, "Started");
  assert.equal(m.embed!.timestamp, new Date(start).toISOString());
  assert.equal(timerElapsed(26 * 3600_000), "1d 2h 0m");
  const ok = cleanTimerInput({ ...TIMER_DEFAULTS, mode: "up", channelId: "123456789012345678", startsAt: new Date(start).toISOString(), endOn: true }, now);
  assert.ok(typeof ok === "object");
  assert.equal(ok.endsAt, TIMER_NO_END);
  assert.equal(ok.endOn, false);
  assert.equal(cleanTimerInput({ ...TIMER_DEFAULTS, mode: "up", channelId: "123456789012345678", startsAt: new Date(now + 3600_000).toISOString() }, now), "Pick a start time that is now or earlier.");
});

test("bad input is refused with a plain reason", () => {
  const now = Date.now();
  assert.equal(cleanTimerInput({ ...TIMER_DEFAULTS, endsAt: new Date(now + 600_000).toISOString() }, now), "Pick a channel to post in.");
  assert.equal(cleanTimerInput({ ...TIMER_DEFAULTS, channelId: "123456789012345678", endsAt: new Date(now - 1).toISOString() }, now), "Pick a time at least a minute from now.");
  const ok = cleanTimerInput({ ...TIMER_DEFAULTS, channelId: "123456789012345678", ping: "everyone", endsAt: new Date(now + 600_000).toISOString() }, now);
  assert.equal(typeof ok, "object");
});

test("long timer messages: embeds take up to 4000, plain posts stop before Discord's 2000", () => {
  const now = Date.UTC(2026, 11, 13, 12);
  const base = { ...TIMER_DEFAULTS, channelId: "123456789012345678", endsAt: new Date(now + 600_000).toISOString() };
  const ok = cleanTimerInput({ ...base, style: "embed", body: "x".repeat(2100) }, now);
  assert.ok(typeof ok !== "string" && ok.body.length === 2100, "a 2100-character embed is kept whole");
  assert.match(String(cleanTimerInput({ ...base, style: "plain", body: "x".repeat(2100) }, now)), /2100 characters.*Embed/);
  assert.match(String(cleanTimerInput({ ...base, style: "embed", body: "x".repeat(4001) }, now)), /4001 characters/);
  assert.match(String(cleanTimerInput({ ...base, endMessage: "x".repeat(1901) }, now)), /time's up message/);
});

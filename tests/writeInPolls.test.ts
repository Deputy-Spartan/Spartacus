// Posts & Stats › Write-in Polls rules that don't need Discord or the database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanWipInput, wipBar, wipFooter, wipGroups, wipNextUnix, wipResultsText, wipRoot, wipTextKey, wipTimeKey, wipTimeLabel, wipZoneOffset } from "../packages/shared";

const base = { title: "Wipe vote", channelId: "123456789012345678" };

test("write-in poll input is cleaned, and bad input explains itself", () => {
  const ok = cleanWipInput({ ...base, mode: "nope", top: 7, color: "gold", pingAll: "admins" });
  assert.ok(typeof ok === "object");
  assert.equal(ok.mode, "time", "day & time is the default");
  assert.equal(ok.top, 10);
  assert.equal(ok.color, "#f2b632");
  assert.equal(ok.pingAll, null);
  assert.equal(ok.oneEach, true);
  assert.equal(ok.button, "Add your answer");
  const text = cleanWipInput({ ...base, mode: "text", top: 5 });
  assert.ok(typeof text === "object" && text.mode === "text" && text.top === 5);
  assert.match(String(cleanWipInput({ ...base, title: " " })), /title/);
  assert.match(String(cleanWipInput({ ...base, channelId: "" })), /channel/);
  assert.match(String(cleanWipInput({ ...base, question: "x".repeat(2005) })), /5 characters too long/);
});

test("free-text answers that say the same thing count together", () => {
  const same = ["Friday 7pm", "friday 7 PM", "Friday 7:00pm", "  FRIDAY   7pm!! ", "friday at 7pm"].map(wipTextKey);
  assert.equal(new Set(same).size, 1, same.join(" | "));
  assert.notEqual(wipTextKey("Friday 7pm"), wipTextKey("Friday 8pm"));
  assert.notEqual(wipTextKey("Friday 7:30pm"), wipTextKey("Friday 7pm"));
  assert.notEqual(wipTextKey("Saturday noon"), wipTextKey("Friday 7pm"));
  assert.ok(wipTextKey("!!!").length > 1, "an answer of only symbols still gets a key");
});

test("day & time answers from different time zones land on the same moment", () => {
  const now = new Date("2026-12-17T12:00:00Z"); // winter: ET is UTC-5, CT UTC-6, PT UTC-8
  assert.equal(wipZoneOffset("America/New_York", now), -300);
  assert.equal(wipZoneOffset("Europe/London", now), 0);
  const et = wipTimeKey(4, 19, "America/New_York", now); // Friday 7 PM Eastern
  assert.equal(et, wipTimeKey(4, 18, "America/Chicago", now));
  assert.equal(et, wipTimeKey(4, 16, "America/Los_Angeles", now));
  assert.equal(et, wipTimeKey(5, 0, "Europe/London", now), "Friday 7 PM ET is Saturday midnight in London");
  assert.notEqual(et, wipTimeKey(4, 19, "America/Chicago", now));
  assert.equal(et, "T" + (5 * 1440 + 0), "Saturday 00:00 UTC");
  // Summer time is counted too: in July ET is UTC-4 and London UTC+1.
  const july = new Date("2026-07-01T12:00:00Z");
  assert.equal(wipTimeKey(4, 19, "America/New_York", july), "T" + (4 * 1440 + 23 * 60));
  assert.equal(wipTimeKey(4, 19, "America/New_York", july), wipTimeKey(5, 0, "Europe/London", july));
});

test("the next time a moment comes round, and how it reads", () => {
  const now = new Date("2026-12-17T12:00:00Z"); // a Thursday
  const key = wipTimeKey(4, 19, "America/New_York", now);
  const next = new Date(wipNextUnix(key, now) * 1000);
  assert.equal(next.toISOString(), "2026-12-19T00:00:00.000Z");
  assert.equal(wipTimeLabel(key, "America/New_York", now), "Friday 7 PM");
  assert.equal(wipTimeLabel(key, "America/Chicago", now), "Friday 6 PM");
  // Earlier in the week than now: next week.
  const mon = wipTimeKey(0, 9, "Europe/London", now);
  assert.equal(new Date(wipNextUnix(mon, now) * 1000).toISOString(), "2026-12-21T09:00:00.000Z");
});

test("answers are counted, merges add votes together, and results read well", () => {
  const v = (userId: string, label: string) => ({ userId, name: `P${userId.slice(-1)}`, key: wipTextKey(label), label });
  const votes = [v("100000000000000001", "Friday 7pm"), v("100000000000000002", "friday 7 PM"), v("100000000000000003", "Fri 7pm EST"), v("100000000000000004", "Saturday noon")];
  const g = wipGroups(votes);
  assert.deepEqual(
    g.map((x) => [x.label, x.votes]),
    [
      ["Friday 7pm", 2],
      ["Fri 7pm EST", 1],
      ["Saturday noon", 1],
    ],
  );
  const merges = { [wipTextKey("Fri 7pm EST")]: wipTextKey("Friday 7pm") };
  const merged = wipGroups(votes, merges);
  assert.deepEqual(merged[0], { key: wipTextKey("Friday 7pm"), label: "Friday 7pm", votes: 3, users: merged[0].users });
  assert.equal(merged.length, 2);
  assert.equal(wipRoot("a", { a: "b", b: "a" }), "a", "a merge loop can't hang");

  assert.equal(wipBar(0.5), "▰▰▰▰▰▱▱▱▱▱");
  assert.equal(wipBar(0), "▱".repeat(10));
  const { text, shown } = wipResultsText(merged, { top: 10, names: true });
  assert.equal(shown, 2);
  assert.match(text, /^\*\*1\.\*\* 🥇 Friday 7pm\n▰▰▰▰▰▰▰▰▱▱ \*\*3\*\* votes · 75%\n<@100000000000000001> <@100000000000000002> <@100000000000000003>/);
  assert.ok(!wipResultsText(merged, { top: 10, names: false }).text.includes("<@"), "names off hides who");
  assert.equal(wipResultsText(merged, { top: 1, names: false }).shown, 1);
  assert.match(wipFooter({ votes: 4, people: 4, answers: 2, shown: 1, open: false, mode: "text" }), /4 answers from 4 members · 2 different · top 1 shown.*closed/);
});

test("time answers show as Discord timestamps", () => {
  const now = new Date("2026-12-17T12:00:00Z");
  const key = wipTimeKey(4, 19, "America/New_York", now);
  const { text } = wipResultsText([{ key, label: "", votes: 1, users: [] }], { top: 10, names: true, now });
  assert.match(text, /<t:1797638400:F>/);
});

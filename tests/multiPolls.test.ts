// Multi-part Polls and the applications "Who decides" rules that don't need Discord or the database.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  appNeedsReason,
  appReasonWords,
  appTierOf,
  cleanAppDecide,
  cleanMpInput,
  cleanMpParts,
  mpCurrentPart,
  mpLongest,
  mpProblems,
  mpTally,
  type MpPart,
} from "../packages/shared";

const o = (label: string, next: string) => ({ emoji: "", label, next });
const parts: MpPart[] = [
  { id: "p1", q: "Which night?", options: [o("Wednesday", "p2"), o("Neither", "p3")], writeIn: false, writeLabel: "Write my own", writeNext: "end" },
  { id: "p2", q: "What time?", options: [o("8 PM", "end")], writeIn: true, writeLabel: "Another time", writeNext: "end" },
  { id: "p3", q: "What night instead?", options: [o("Friday", "end")], writeIn: true, writeLabel: "Write my own", writeNext: "end" },
];

test("each answer leads to its own next part, and the path ends at Finish", () => {
  assert.equal(mpCurrentPart(parts, [])?.id, "p1");
  assert.equal(mpCurrentPart(parts, [{ partId: "p1", label: "Wednesday" }])?.id, "p2");
  assert.equal(mpCurrentPart(parts, [{ partId: "p1", label: "Neither" }])?.id, "p3");
  assert.equal(mpCurrentPart(parts, [{ partId: "p1", label: "Neither" }, { partId: "p3", text: "Monday" }]), null);
  assert.equal(mpLongest(parts), 2);
});

test("a 'then' can't point back, so a vote can't loop", () => {
  const looped = cleanMpParts([{ ...parts[0] }, { ...parts[1], options: [o("8 PM", "p1")] }, parts[2]]);
  assert.equal(looped[1].options[0].next, "p3");
});

test("a part nothing leads to is a problem, and so is a blank button", () => {
  const lonely = cleanMpParts([{ ...parts[0], options: [o("Wednesday", "end")] }, parts[1]]);
  assert.match(mpProblems(lonely).join(" "), /Nothing leads to Part 2/);
  assert.match(mpProblems(cleanMpParts([{ ...parts[0], options: [o("", "end")] }])).join(" "), /blank button/);
  assert.equal(typeof cleanMpInput({ title: "Vote", channelId: "123456789012345678", parts }), "object");
  assert.equal(cleanMpInput({ title: "Vote", channelId: "", parts }), "Pick a channel to post it in.");
});

test("written answers that match count together, and each part only counts who reached it", () => {
  const t = mpTally(parts, [
    { userId: "1", name: "Kaden", answers: [{ partId: "p1", label: "Neither" }, { partId: "p3", text: "friday!" }] },
    { userId: "2", name: "Mia", answers: [{ partId: "p1", label: "Neither" }, { partId: "p3", text: "Friday" }] },
    { userId: "3", name: "Rook", answers: [{ partId: "p1", label: "Wednesday" }, { partId: "p2", label: "8 PM" }] },
  ]);
  assert.equal(t[0].total, 3);
  assert.equal(t[1].total, 1);
  assert.equal(t[2].written.length, 1);
  assert.equal(t[2].written[0].count, 2);
});

test("who decides: final say, needs a check, and reasons", () => {
  const d = cleanAppDecide({ finalRoleIds: ["111111111111111111"], trialRoleIds: ["222222222222222222", "111111111111111111"], reasonOn: true, reasonWho: "trial", minWords: 15 });
  assert.deepEqual(d.trialRoleIds, ["222222222222222222"]);
  assert.equal(appTierOf(d, ["222222222222222222"], false), "trial");
  assert.equal(appTierOf(d, ["222222222222222222", "111111111111111111"], false), "final");
  assert.equal(appTierOf(d, [], true), "final");
  assert.equal(appTierOf(d, ["333333333333333333"], false), null);
  assert.equal(appNeedsReason(d, "trial", "accept"), true);
  assert.equal(appNeedsReason(d, "final", "accept"), false);
  assert.equal(appReasonWords("  good answers,   clear   reasons "), 4);
});

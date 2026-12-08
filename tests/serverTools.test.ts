import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanLockRoleIds, lockAllows, lockMode } from "../packages/shared/commandLocks";
import { cleanMemberTools, cleanOneEmoji, cleanStaffTools, countRuns, lootMoney, parseAmount, sameEmoji, snoozeUntil, splitLoot, waitedFor } from "../packages/shared/serverTools";

test("amounts can be written the way people type them", () => {
  assert.equal(parseAmount("250000"), 250000);
  assert.equal(parseAmount("250k"), 250000);
  assert.equal(parseAmount("1.5m"), 1500000);
  assert.equal(parseAmount("$250,000"), 250000);
  assert.equal(parseAmount(" 2B "), 2000000000);
  assert.equal(parseAmount("abc"), null);
  assert.equal(parseAmount("0"), null);
  assert.equal(parseAmount("-5"), null);
});

test("loot is split in whole shares and nothing goes missing", () => {
  const a = splitLoot(250000, 4, 0);
  assert.deepEqual([a.each, a.bank], [62500, 0]);
  const b = splitLoot(100, 3, 0);
  assert.deepEqual([b.each, b.bank, b.left], [33, 1, 1]);
  const c = splitLoot(1000, 3, 10);
  assert.equal(c.each * 3 + c.bank, 1000);
  assert.deepEqual([c.each, c.bank], [300, 100]);
  assert.equal(splitLoot(50, 0, 0).people, 1);
  assert.equal(lootMoney(62500), "$62,500");
  assert.equal(lootMoney(5, ""), "5");
});

test("a run counts once per person, whether they called it, joined it or both", () => {
  const runs = countRuns([
    { reporterId: "A", coming: ["B", "C"] },
    { reporterId: "B", coming: ["A", "B"] },
    { reporterId: "A", coming: [] },
  ]);
  const by = Object.fromEntries(runs.map((r) => [r.userId, r]));
  assert.deepEqual([by.A.runs, by.A.called, by.A.joined], [3, 2, 1]);
  assert.deepEqual([by.B.runs, by.B.called, by.B.joined], [2, 1, 2]);
  assert.deepEqual([by.C.runs, by.C.called, by.C.joined], [1, 0, 1]);
  assert.equal(runs[0].userId, "A");
});

test("find topics need a name and a channel, and keep to Discord's 25 buttons", () => {
  const ch = "123456789012345678";
  const s = cleanMemberTools({
    findTopics: [{ label: "  Join   runs ", emoji: "🎯", channelId: ch }, { label: "No channel", channelId: "" }, { label: "", channelId: ch }, ...Array.from({ length: 30 }, (_, i) => ({ label: `T${i}`, channelId: ch, emoji: "nope" }))],
    splitCut: 150,
    saveEmoji: "x",
  });
  assert.equal(s.findTopics.length, 25);
  assert.deepEqual(s.findTopics[0], { label: "Join runs", emoji: "🎯", channelId: ch, note: "" });
  assert.equal(s.findTopics[1].emoji, "");
  assert.equal(s.splitCut, 100);
  assert.equal(s.saveEmoji, "🔖");
  assert.equal(cleanMemberTools({}).splitOn, true);
});

test("emojis are checked and matched the way Discord sends them", () => {
  assert.equal(cleanOneEmoji("🔖"), "🔖");
  assert.equal(cleanOneEmoji("👍🏽"), "👍🏽");
  assert.equal(cleanOneEmoji("<:pin:123456789012345678>"), "<:pin:123456789012345678>");
  assert.equal(cleanOneEmoji("🔖🔖"), "");
  assert.ok(sameEmoji("❤️", "❤"));
});

test("staff inbox only shows known kinds", () => {
  assert.equal(cleanStaffTools({}).inboxKinds.length, 6);
  assert.deepEqual(cleanStaffTools({ inboxKinds: ["ticket", "bogus", "ticket", "appeal"] }).inboxKinds, ["ticket", "appeal"]);
  assert.deepEqual(cleanStaffTools({ inboxKinds: [] }).inboxKinds, []);
});

test("snooze lengths and waiting times read right", () => {
  const now = Date.UTC(2026, 0, 1);
  assert.equal(snoozeUntil("2h", now).getTime() - now, 2 * 3600_000);
  assert.equal(snoozeUntil("tomorrow", now).getTime() - now, 24 * 3600_000);
  assert.equal(waitedFor(new Date(now - 5 * 60_000), now), "5 min");
  assert.equal(waitedFor(new Date(now - 3 * 3600_000), now), "3 hours");
  assert.equal(waitedFor(new Date(now - 3 * 86400_000), now), "3 days");
});

test("a command locked to some roles lets only those roles in", () => {
  const roles = new Map([["111111111111111111", { position: 5 }], ["222222222222222222", { position: 2 }], ["333333333333333333", { position: 9 }]]);
  const member = (ids: string[], top: number) => ({ boss: false, roleIds: ids, topPosition: top });
  const only = { minRoleId: null, roleIds: ["222222222222222222"] };
  assert.equal(lockAllows(only, member(["222222222222222222"], 2), roles), true);
  // A higher role is not enough when the lock lists exact roles.
  assert.equal(lockAllows(only, member(["333333333333333333"], 9), roles), false);
  assert.equal(lockAllows(only, { boss: true, roleIds: [], topPosition: 0 }, roles), true);
  const higher = { minRoleId: "111111111111111111", roleIds: [] };
  assert.equal(lockAllows(higher, member(["333333333333333333"], 9), roles), true);
  assert.equal(lockAllows(higher, member(["222222222222222222"], 2), roles), false);
  // A deleted role doesn't lock everyone out.
  assert.equal(lockAllows({ minRoleId: null, roleIds: ["999999999999999999"] }, member([], 0), roles), true);
  assert.equal(lockMode(only), "roles");
  assert.equal(lockMode(higher), "higher");
  assert.equal(lockMode({ minRoleId: null, roleIds: [] }), "everyone");
  assert.deepEqual(cleanLockRoleIds(["111111111111111111", "x", "111111111111111111"]), ["111111111111111111"]);
});

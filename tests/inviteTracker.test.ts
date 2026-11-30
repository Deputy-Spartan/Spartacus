// Invite Tracker: who counts, goal progress, and giveaway tickets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanInviteCommandName, cleanInviteSubs, goalRounds, inviteJoinStatus, nextInviteGoal, pickWeightedWinners, tallyInvites } from "../packages/shared";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const day = (n: number) => new Date(NOW - n * 86_400_000);
const OLD = day(400); // an old Discord account
const rules = { minAccountDays: 7, countLeft: false, countRejoins: false };

test("invite tracker: who counts", () => {
  assert.equal(inviteJoinStatus({ joinedAt: day(10), accountAt: OLD }, rules, 7, NOW), "counts");
  assert.equal(inviteJoinStatus({ joinedAt: day(3), accountAt: OLD }, rules, 7, NOW), "waiting");
  assert.equal(inviteJoinStatus({ joinedAt: day(10), accountAt: day(12) }, rules, 7, NOW), "fake", "account 2 days old when they joined");
  assert.equal(inviteJoinStatus({ joinedAt: day(10), accountAt: OLD, rejoin: true }, rules, 7, NOW), "rejoin");
  assert.equal(inviteJoinStatus({ joinedAt: day(10), accountAt: OLD, rejoin: true }, { ...rules, countRejoins: true }, 7, NOW), "counts");
  // Left after 9 days: lost unless "still count people who leave" is on.
  const left = { joinedAt: day(20), leftAt: day(11), accountAt: OLD };
  assert.equal(inviteJoinStatus(left, rules, 7, NOW), "left");
  assert.equal(inviteJoinStatus(left, { ...rules, countLeft: true }, 7, NOW), "counts");
  assert.equal(inviteJoinStatus(left, { ...rules, countLeft: true }, 14, NOW), "left", "they didn't stay long enough before leaving");
});

test("invite tracker: goals, repeats and the next goal", () => {
  const joins = [10, 9, 8, 2].map((d) => ({ joinedAt: day(d), accountAt: OLD }));
  assert.deepEqual(tallyInvites(joins, rules, 7, NOW), { joins: 4, counts: 3, waiting: 1, left: 0, fake: 0, rejoins: 0 });
  const recruiter = { id: "a", name: "Recruiter", count: 3, stayDays: 7, repeat: false, enabled: true };
  const legend = { id: "b", name: "Legend", count: 10, stayDays: 30, repeat: false, enabled: true };
  const entry = { id: "c", name: "Entry", count: 2, stayDays: 7, repeat: true, enabled: true };
  assert.equal(goalRounds(recruiter, joins, rules, NOW), 1);
  assert.equal(goalRounds(entry, joins, rules, NOW), 1, "3 stayed = 1 round of 2");
  assert.equal(goalRounds({ ...entry, enabled: false }, joins, rules, NOW), 0);
  assert.deepEqual(nextInviteGoal([recruiter, legend, entry], joins, rules, NOW), { goal: legend, have: 0, need: 10 }, "the next milestone, not the repeating one");
  assert.deepEqual(nextInviteGoal([recruiter, entry], joins, rules, NOW), { goal: entry, have: 1, need: 2 }, "all milestones done: the repeating goal");
});

test("invite tracker: command names and parts", () => {
  assert.equal(cleanInviteCommandName("/Invites"), "invites");
  assert.equal(cleanInviteCommandName("my invites"), "my-invites");
  assert.equal(cleanInviteCommandName("💥"), null);
  assert.deepEqual(cleanInviteSubs({ me: false, user: false, leaderboard: false, link: false }), { me: true, user: false, leaderboard: false, link: false }, "one part always stays on");
});

test("giveaways: bonus tickets make a win more likely, and nobody wins twice", () => {
  const entries = [{ userId: "a" }, { userId: "b", bonus: 9 }];
  let b = 0;
  let seed = 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2000; i++) if (pickWeightedWinners(entries, 1, rand)[0] === "b") b++;
  assert.ok(b > 1700 && b < 1900, `b has 10 of 11 tickets, won ${b}/2000`);
  assert.deepEqual(pickWeightedWinners(entries, 5, rand).sort(), ["a", "b"]);
  assert.deepEqual(pickWeightedWinners([], 1), []);
});

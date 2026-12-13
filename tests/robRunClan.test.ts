import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAppFlow, cleanAppQuestions } from "../packages/shared/applicationFlow";
import { CLAN_ACCEPT_KEYS, CLAN_FLOW, CLAN_QUESTIONS, CLAN_REVIEWER_KEYS, CLAN_ROLES, clanRoleBareName, cleanClanRoles } from "../packages/shared/robRunClan";

test("the clan application saves exactly as written", () => {
  assert.deepEqual(cleanAppQuestions(CLAN_QUESTIONS), CLAN_QUESTIONS);
  assert.deepEqual(cleanAppFlow(CLAN_FLOW), CLAN_FLOW);
});

test("clan roles have different names and the keys it uses exist", () => {
  const names = CLAN_ROLES.map((r) => clanRoleBareName(r.name));
  assert.equal(new Set(names).size, names.length);
  assert.ok(names.every((n) => n.length > 0));
  const keys = new Set(CLAN_ROLES.map((r) => r.key));
  for (const k of [...CLAN_ACCEPT_KEYS, ...CLAN_REVIEWER_KEYS]) assert.ok(keys.has(k), k);
});

test("a hand-made role with no emoji is matched", () => {
  assert.equal(clanRoleBareName("Co-Leader"), clanRoleBareName("⭐ Co-Leader"));
  assert.equal(clanRoleBareName("recruit"), clanRoleBareName("🆕 Recruit"));
});

test("an edited role list keeps good rows and drops bad ones", () => {
  const out = cleanClanRoles([
    { key: "a", name: "👑 Boss", color: 0xff0000, group: "leadership", hoist: true },
    { key: "b", name: "boss", color: 1 },
    { key: "c", name: "   ", color: 1 },
    { key: "bad key!", name: "Grunt" },
    { key: "d", name: "Grunt", color: -5, group: "nope", hoist: false },
  ]);
  assert.deepEqual(out.map((r) => r.name), ["👑 Boss", "Grunt"]);
  assert.equal(out[1].color, 0x99aab5);
  assert.equal(out[1].group, "rank");
  assert.equal(out[1].hoist, false);
});

test("no list or an empty list means the default clan roles", () => {
  assert.equal(cleanClanRoles(undefined), CLAN_ROLES);
  assert.equal(cleanClanRoles([]), CLAN_ROLES);
});

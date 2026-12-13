import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAppFlow, cleanAppQuestions } from "../packages/shared/applicationFlow";
import { CLAN_ACCEPT_KEYS, CLAN_FLOW, CLAN_QUESTIONS, CLAN_REVIEWER_KEYS, CLAN_ROLES, clanRoleBareName } from "../packages/shared/robRunClan";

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

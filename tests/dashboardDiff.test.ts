import { test } from "node:test";
import assert from "node:assert/strict";
import { diffLines, pageName, thingName } from "../apps/api/src/lib/dashboardDiff";

test("page names skip ids", () => {
  assert.equal(pageName("/temp-channels/lobbies/clx9abcdefghijklmnopqrstu"), "Temp channels › lobbies");
  assert.equal(pageName(""), "Server settings");
});

test("only changed settings are listed, old → new", () => {
  const before = { id: "a", name: "Create a VC", squadPlacement: "UNDER_LOBBY", userLimit: 0, categoryId: "111111111111111111", updatedAt: "x" };
  const after = { id: "a", name: "Create a VC", squadPlacement: "BOTTOM", userLimit: 5, categoryId: "222222222222222222", updatedAt: "y" };
  assert.deepEqual(diffLines(before, after, {}), [
    "**Squad placement:** UNDER_LOBBY → BOTTOM",
    "**User limit:** 0 → 5",
    "**Category id:** <#111111111111111111> → <#222222222222222222>",
  ]);
});

test("secrets are never shown", () => {
  assert.deepEqual(diffLines({ apiKey: "old" }, { apiKey: "new" }, {}), ["**Api key:** (hidden) → (hidden)"]);
});

test("without a before, what was sent is listed", () => {
  assert.deepEqual(diffLines(null, null, { name: "Raid", roleIds: ["111111111111111111"] }), ["**Name:** Raid", "**Role ids:** <@&111111111111111111>"]);
});

test("grouped settings list each part, with channel names instead of raw code", () => {
  const before = { logChannels: { messages: "111111111111111111" } };
  const after = { logChannels: { messages: "111111111111111111", mod: "222222222222222222", voice: "333333333333333333" } };
  assert.deepEqual(diffLines(before, after, {}), [
    "**Log channels › Moderation:** none → <#222222222222222222>",
    "**Log channels › Voice:** none → <#333333333333333333>",
  ]);
  assert.equal(pageName("/logging"), "Moderation › Audit Log settings");
});

test("the thing's name is picked up", () => {
  assert.equal(thingName(null, { title: "Rules" }), "Rules");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTool, READ_ONLY_NOTICE, toolNeeds } from "@spartacus/shared";

test("read-only posts: safe defaults", () => {
  const v = cleanTool("readOnlyPosts", {});
  assert.equal(v.enabled, false);
  assert.deepEqual(v.forums, []);
  assert.equal(v.allowMods, true);
  assert.equal(v.allowOwner, true);
  assert.equal(v.notice, READ_ONLY_NOTICE);
  assert.equal(v.buttonText, "Make a suggestion post");
  assert.equal(v.where, "post");
  assert.equal(v.seconds, 10);
  assert.equal(v.logChannelId, null);
});

test("read-only posts: bad values are cleaned", () => {
  const v = cleanTool("readOnlyPosts", {
    enabled: true,
    forums: [
      { channelId: "111111111111111111", mode: "nope", postIds: ["222222222222222222", "x"] },
      { channelId: "bad" },
      { channelId: "333333333333333333", mode: "picked", on: false },
    ],
    where: "everywhere",
    seconds: 999,
    notice: "   ",
  });
  assert.deepEqual(v.forums, [
    { channelId: "111111111111111111", on: true, mode: "pinned", postIds: ["222222222222222222"] },
    { channelId: "333333333333333333", on: false, mode: "picked", postIds: [] },
  ]);
  assert.equal(v.where, "post");
  assert.equal(v.seconds, 60);
  assert.equal(v.notice, READ_ONLY_NOTICE);
});

test("read-only posts: switched on with no forum needs setup", () => {
  assert.deepEqual(toolNeeds("readOnlyPosts", cleanTool("readOnlyPosts", { enabled: true })), ["Add a forum"]);
});

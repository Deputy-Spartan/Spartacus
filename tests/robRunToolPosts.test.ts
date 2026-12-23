import { test } from "node:test";
import assert from "node:assert/strict";
import { cmpVersion, FORUM_TITLE, updatePost } from "../apps/bot/src/modules/tools/robRunToolPosts";

test("ROB RUN Tool versions compare as numbers", () => {
  assert.ok(cmpVersion("1.3.10", "1.3.9") > 0);
  assert.ok(cmpVersion("1.4.0", "1.3.9") > 0);
  assert.equal(cmpVersion("1.3.5", "1.3.5"), 0);
  assert.ok(cmpVersion("1.3.4", "1.3.5") < 0);
});

test("update post has the version, notes, Download link and Suggest button", () => {
  const p = updatePost("1.3.6", "• Court Ruling page", null);
  const e = p.embeds[0].toJSON();
  assert.match(e.title ?? "", /v1\.3\.6/);
  assert.match(e.description ?? "", /Court Ruling page/);
  const buttons = p.components[0].toJSON().components as Array<{ url?: string; custom_id?: string }>;
  assert.equal(buttons[0].url, "https://spartc.us/rob-run-tool");
  assert.equal(buttons[1].custom_id, "rrt:sug");
  assert.equal(p.content, undefined);
  assert.deepEqual(p.allowedMentions.roles, []);
});

test("the forum title has no version in it, so it never needs renaming, and we can still find our post by it", () => {
  assert.doesNotMatch(FORUM_TITLE, /\d/);
  assert.ok(FORUM_TITLE.startsWith("ROB RUN Tool"));
});

test("update post pings only the chosen role, and falls back to default notes", () => {
  const p = updatePost("1.3.6", null, "123456789012345678");
  assert.equal(p.content, "<@&123456789012345678>");
  assert.deepEqual(p.allowedMentions.roles, ["123456789012345678"]);
  assert.match(p.embeds[0].toJSON().description ?? "", /Fixes and improvements/);
});

// Stuck posts (no permission, channel gone) wait longer between tries, so the
// bot never sends Discord a failed request every few seconds forever.
import { test } from "node:test";
import assert from "node:assert/strict";
import { markChange } from "../packages/db";
import { canTryPost, postFailed, postWorked, _resetStuck } from "../apps/bot/src/lib/postBackoff";

const quiet = { guildId: "1", what: "test post", channelId: "2", mark: "2", why: "test" };

test("a failing post waits 1, then 5, then 10 minutes between tries", () => {
  _resetStuck();
  const t0 = Date.now() + 86_400_000; // later than any save in this run
  assert.equal(canTryPost("p", "2", t0), true);
  postFailed("p", quiet, t0);
  assert.equal(canTryPost("p", "2", t0 + 5_000), false);
  assert.equal(canTryPost("p", "2", t0 + 60_000), true);
  postFailed("p", quiet, t0 + 60_000);
  assert.equal(canTryPost("p", "2", t0 + 120_000), false);
  assert.equal(canTryPost("p", "2", t0 + 360_000), true);
  postFailed("p", quiet, t0 + 360_000);
  postFailed("p", quiet, t0 + 960_000);
  assert.equal(canTryPost("p", "2", t0 + 960_000 + 9 * 60_000), false); // stays at 10 minutes
  assert.equal(canTryPost("p", "2", t0 + 960_000 + 10 * 60_000), true);
});

test("moving it to another channel or a post that works tries straight away", () => {
  _resetStuck();
  const t0 = Date.now() + 86_400_000;
  postFailed("p", quiet, t0);
  assert.equal(canTryPost("p", "3", t0 + 1_000), true); // new channel
  postFailed("q", quiet, t0);
  postWorked("q");
  assert.equal(canTryPost("q", "2", t0 + 1_000), true);
});

test("a save on the dashboard after it failed lets it try again (but not more than every 15 s)", () => {
  _resetStuck();
  const t0 = Date.now() - 120_000; // failed 2 minutes ago, before the save below
  postFailed("p", quiet, t0);
  markChange();
  assert.equal(canTryPost("p", "2"), true);
  postFailed("p", quiet); // failed again just now
  markChange();
  assert.equal(canTryPost("p", "2"), false); // too soon
});
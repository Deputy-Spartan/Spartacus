import { test } from "node:test";
import assert from "node:assert/strict";
import { canUpdatePost, cleanInfoPost, infoFieldInline, infoFieldValue, upForMs } from "../packages/shared/infoPosts";
import { cleanTimerInput } from "../packages/shared/timers";

const CH = "123456789012345678";
const R1 = "223456789012345678";
const R2 = "323456789012345678";

test("info posts: cleaned, 5 fields at most, a channel needed", () => {
  assert.equal(cleanInfoPost({ fields: [{ name: "Server:", value: "x" }] }), "Pick a channel to post in.");
  assert.equal(cleanInfoPost({ channelId: CH, fields: [{ name: "", value: "x" }] }), "Add at least one field with a heading.");
  const p = cleanInfoPost({ channelId: CH, fields: Array.from({ length: 8 }, (_, i) => ({ name: `F${i}`, value: "v" })), editRoleIds: [R1, R1, "bad"], logoUrl: "http://no", color: "red" });
  assert.ok(typeof p !== "string");
  assert.equal(p.fields.length, 5);
  assert.deepEqual(p.editRoleIds, [R1]);
  assert.equal(p.logoUrl, "");
  assert.equal(p.color, "#5865f2");
});

test("info posts: several lines become a list with the name bold", () => {
  assert.equal(infoFieldValue("US-0 04868"), "US-0 04868");
  assert.equal(infoFieldValue("T1: Chuds - Fairfield #1\nT2: ULTRA - Rivertown #30"), "• T1: **Chuds - Fairfield #1**\n• T2: **ULTRA - Rivertown #30**");
  assert.equal(infoFieldValue("one\ntwo"), "• one\n• two");
  assert.equal(infoFieldValue("  "), "-");
  assert.equal(infoFieldInline("FUBAR"), true);
  assert.equal(infoFieldInline("a\nb"), false);
});

test("only picked roles (or Manage Server) can update", () => {
  assert.equal(canUpdatePost([R2], false, [R1]), false);
  assert.equal(canUpdatePost([R1, R2], false, [R1]), true);
  assert.equal(canUpdatePost([], true, [R1]), true);
  assert.equal(canUpdatePost([R1], false, []), false);
});

test("the timer pop-up: days, hours and minutes up", () => {
  assert.equal(upForMs("6", "19", "6"), ((6 * 24 + 19) * 60 + 6) * 60_000);
  assert.equal(upForMs("", "", "5"), 5 * 60_000);
  assert.equal(upForMs("x", "1", "1"), null);
  assert.equal(upForMs("-1", "0", "0"), null);
});

test("timer buttons and following the clan server are count-up only", () => {
  const now = Date.now();
  const up = cleanTimerInput({ channelId: CH, mode: "up", body: "x", buttons: true, followClan: true, editRoleIds: [R1] }, now);
  assert.ok(typeof up !== "string");
  assert.equal(up.buttons, true);
  assert.equal(up.followClan, true);
  assert.deepEqual(up.editRoleIds, [R1]);
  const down = cleanTimerInput({ channelId: CH, body: "x", buttons: true, followClan: true, endsAt: new Date(now + 3600_000).toISOString() }, now);
  assert.ok(typeof down !== "string");
  assert.equal(down.buttons, false);
  assert.equal(down.followClan, false);
});

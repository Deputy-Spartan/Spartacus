import { test } from "node:test";
import assert from "node:assert/strict";
import { canUpdatePost, cleanInfoPost, infoBoardLayout, cleanInfoTimer, infoFieldInline, infoFieldValue, infoTimerText, parseSpan, upForMs } from "../packages/shared/infoPosts";

test("info board timer: typed spans", () => {
  assert.equal(parseSpan("6d 19h 6m"), ((6 * 24 + 19) * 60 + 6) * 60_000);
  assert.equal(parseSpan("2h30m"), 150 * 60_000);
  assert.equal(parseSpan("45"), 45 * 60_000);
  assert.equal(parseSpan("29m left"), 29 * 60_000);
  assert.equal(parseSpan("soon"), null);
  assert.equal(parseSpan(""), null);
});

test("info board timer: counts up and down, start never in the future", () => {
  const now = Date.UTC(2026, 11, 12, 20, 0, 0);
  const up = cleanInfoTimer({ on: true, mode: "up", at: new Date(now - (6 * 1440 + 19 * 60 + 6) * 60_000).toISOString(), label: "Server Lifetime:" }, now);
  assert.ok(typeof up !== "string");
  assert.equal(infoTimerText(up, now)?.clock, "6d 19h 6m");
  assert.match(infoTimerText(up, now)!.text, /^\*\*Server Lifetime:\*\*\n## 6d 19h 6m/);
  const future = cleanInfoTimer({ on: true, mode: "up", at: new Date(now + 3600_000).toISOString() }, now);
  assert.ok(typeof future !== "string" && future.at === new Date(now).toISOString());
  assert.equal(cleanInfoTimer({ on: true, mode: "down" }, now), "Pick when the timer ends.");
  const down = cleanInfoTimer({ on: true, mode: "down", at: new Date(now + 90 * 60_000).toISOString(), followClan: true }, now);
  assert.ok(typeof down !== "string");
  assert.equal(down.followClan, false); // only count-up timers follow the clan server
  assert.equal(infoTimerText(down, now)?.clock, "1h 30m left");
  assert.equal(infoTimerText({ ...down, on: false }, now), null);
});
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

test("info board styles: bold, big and code box stick on every update", () => {
  assert.equal(infoFieldValue("US-0 04868", "bold"), "**US-0 04868**");
  assert.equal(infoFieldValue("**already**", "bold"), "**already**");
  assert.equal(infoFieldValue("Meds\nArmor", "bold"), "• **Meds**\n• **Armor**");
  assert.equal(infoFieldValue("Meds\n-# bring two", "bold"), "• **Meds**\n-# bring two");
  assert.equal(infoFieldValue("6d 19h", "big"), "### 6d 19h");
  assert.equal(infoFieldValue("04868", "code"), "```\n04868\n```");
  assert.equal(infoFieldValue("Raid night"), "Raid night");
  assert.equal(infoFieldInline("04868", "code"), false);
  assert.equal(infoFieldInline("04868", "bold"), true);
  const p = cleanInfoPost({ channelId: "123456789012345678", fields: [{ name: "Server:", value: "x", style: "bold" }, { name: "B:", value: "y", style: "huge" }] });
  assert.ok(typeof p !== "string");
  assert.deepEqual(p.fields.map((f) => f.style), ["bold", "plain"]);
});

test("info board: the timer can sit at the top or between fields", () => {
  const fields = [{ name: "Server:", value: "04868" }, { name: "Clan:", value: "FUBAR" }];
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const top = infoBoardLayout(fields, { on: true, label: "Life:", mode: "up", at, followClan: false, pos: 0 });
  assert.ok(top.description?.includes("## "));
  assert.equal(top.fields.length, 2);
  const mid = infoBoardLayout(fields, { on: true, label: "Life:", mode: "up", at, followClan: false, pos: 1 });
  assert.equal(mid.description, null);
  assert.deepEqual(mid.fields.map((f) => f.name), ["__Server:__", "__Life:__", "__Clan:__"]);
  const end = infoBoardLayout(fields, { on: true, label: "Life:", mode: "up", at, followClan: false, pos: 9 });
  assert.equal(end.fields[2].name, "__Life:__");
  const off = infoBoardLayout(fields, { on: false, label: "Life:", mode: "up", at, followClan: false, pos: 1 });
  assert.equal(off.fields.length, 2);
  const p = cleanInfoPost({ channelId: "123456789012345678", fields, timer: { on: true, mode: "up", at, pos: 7 } });
  assert.ok(typeof p !== "string");
  assert.equal(p.timer.pos, 2);
});
test("info board timer: your own small line, or none", () => {
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const base = { on: true, label: "Life:", mode: "up" as const, at, followClan: false, pos: 0, note: "", showNote: true };
  assert.ok(infoTimerText(base)?.text.includes("-# Started <t:"));
  const own = infoTimerText({ ...base, note: "Wiped {relative}, on {date}" });
  assert.match(own?.text ?? "", /-# Wiped <t:\d+:R>, on <t:\d+:f>$/);
  const none = infoTimerText({ ...base, showNote: false });
  assert.equal(none?.text.includes("-#"), false);
  const c = cleanInfoTimer({ on: true, mode: "up", at, note: "  two\nlines ", showNote: false });
  assert.ok(typeof c !== "string");
  assert.equal(c.note, "two lines");
  assert.equal(c.showNote, false);
  const old = cleanInfoTimer({ on: true, mode: "up", at });
  assert.ok(typeof old !== "string" && old.showNote === true && old.note === "");
});

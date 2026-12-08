import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanRobRun, findHeist, gearLines, matchNames, playersChannelName, securityLine } from "../packages/shared/robRun";

const H = [
  { name: "Looty Bay Bank", slug: "looty-bay-bank" },
  { name: "Police Station", slug: "police-station" },
  { name: "Gun Shop: East", slug: "gun-shop-east" },
  { name: "Gun Shop: West", slug: "gun-shop-west" },
];

test("an alert button or place finds its heist", () => {
  assert.equal(findHeist(H, "Looty Bay Bank")?.slug, "looty-bay-bank");
  assert.equal(findHeist(H, "rob the looty bay bank!")?.slug, "looty-bay-bank");
  assert.equal(findHeist(H, "police")?.slug, "police-station");
  assert.equal(findHeist(H, "gun-shop-west")?.slug, "gun-shop-west");
  // "Gun shop" could be either one, so no guess.
  assert.equal(findHeist(H, "Gun Shop"), null);
  assert.equal(findHeist(H, "T1 Sale Center"), null);
  assert.equal(findHeist(H, "ab"), null);
});

test("type-ahead puts names that start with what you typed first", () => {
  const items = [{ name: "Gold Bar" }, { name: "Rose Gold Ring" }, { name: "Goldfish" }, { name: "Keycard" }];
  assert.deepEqual(matchNames(items, "gold").map((x) => x.name), ["Gold Bar", "Goldfish", "Rose Gold Ring"]);
  assert.equal(matchNames(items, "").length, 4);
});

test("the players channel name fills in the count and stays short", () => {
  assert.equal(playersChannelName("🎮 ROB RUN: {count} playing", 143262), "🎮 ROB RUN: 143,262 playing");
  assert.ok(playersChannelName("x".repeat(95) + "{count}", 1000000).length <= 100);
  assert.equal(cleanRobRun({ playersFormat: "no number here" }).playersFormat, "🎮 ROB RUN: {count} playing");
  assert.equal(cleanRobRun({ boardRegion: "na" }).boardRegion, "na");
  assert.equal(cleanRobRun({ boardRegion: "mars" }).boardRegion, "eu");
  assert.equal(cleanRobRun({}).alertGear, true);
});

test("heist gear and security read plainly", () => {
  const h = { name: "Police Station", slug: "p", gear: [{ name: "Keycard", why: "Opens the locked room." }], security: { cameras: 1, alarms: 0 }, usb: 2 };
  assert.equal(gearLines(h), "🔑 **Keycard**: Opens the locked room.");
  assert.equal(gearLines({ name: "Cafe", slug: "c" }), "Nothing special. Just walk in.");
  assert.equal(securityLine(h), "1 camera · 0 alarms · 2 USB hacks");
});

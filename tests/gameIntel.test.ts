import { test } from "node:test";
import assert from "node:assert/strict";
import { INTEL_GAMES, cleanGameIntel, findHeist, gearLines, intelAllowed, intelCats, intelEntries, intelWrongPlace, matchNames, playersChannelName, securityLine } from "../packages/shared";

const H = [
  { name: "Looty Bay Bank", slug: "looty-bay-bank" },
  { name: "Police Station", slug: "police-station" },
  { name: "Gun Shop: East", slug: "gun-shop-east" },
  { name: "Gun Shop: West", slug: "gun-shop-west" },
];
const A = "111111111111111111";
const B = "222222222222222222";
const CAT = "333333333333333333";

test("an alert button or place finds its heist", () => {
  assert.equal(findHeist(H, "Looty Bay Bank")?.slug, "looty-bay-bank");
  assert.equal(findHeist(H, "rob the looty bay bank!")?.slug, "looty-bay-bank");
  assert.equal(findHeist(H, "police")?.slug, "police-station");
  assert.equal(findHeist(H, "Gun Shop"), null);
  assert.equal(findHeist(H, "ab"), null);
});

test("type-ahead puts names that start with what you typed first", () => {
  const items = [{ name: "Gold Bar" }, { name: "Rose Gold Ring" }, { name: "Goldfish" }, { name: "Keycard" }];
  assert.deepEqual(matchNames(items, "gold").map((x) => x.name), ["Gold Bar", "Goldfish", "Rose Gold Ring"]);
  assert.equal(matchNames(items, "").length, 4);
});

test("settings: ROB RUN starts on, the rest off, bad ids dropped", () => {
  const s = cleanGameIntel({ games: { "arc-raiders": { on: true, channelIds: [A, "nope", A], categoryIds: [CAT] } }, boardRegion: "mars", playersFormat: "no number" });
  assert.equal(s.games["rob-run"].on, true);
  assert.equal(s.games["wardogs"].on, false);
  assert.deepEqual(s.games["arc-raiders"].channelIds, [A]);
  assert.equal(cleanGameIntel({ games: { "rob-run": { shareChannelId: B } } }).games["rob-run"].shareChannelId, B);
  assert.equal(s.games["rob-run"].shareChannelId, null);
  assert.equal(s.boardRegion, "eu");
  assert.equal(s.playersFormat, "🎮 ROB RUN: {count} playing");
  assert.equal(s.boardShow, 5); // servers with room on the board
  assert.equal(cleanGameIntel({ boardShow: 0 }).boardShow, 0);
  assert.equal(cleanGameIntel({ boardShow: 50 }).boardShow, 12);
  assert.equal(cleanGameIntel({ boardShow: "lots" }).boardShow, 5);
  assert.equal(Object.keys(s.games).length, INTEL_GAMES.length);
  assert.equal(new Set(INTEL_GAMES.map((g) => g.code)).size, INTEL_GAMES.length);
});

test("a game only works in its channels and categories", () => {
  const open = { on: true, channelIds: [], categoryIds: [], panelChannelId: null, shareChannelId: null };
  const locked = { on: true, channelIds: [A], categoryIds: [CAT], panelChannelId: null, shareChannelId: null };
  assert.equal(intelAllowed(open, B, []), true);
  assert.equal(intelAllowed({ ...open, on: false }, B, []), false);
  assert.equal(intelAllowed(locked, A, []), true);
  assert.equal(intelAllowed(locked, B, []), false);
  assert.equal(intelAllowed(locked, B, [CAT]), true); // a channel in the category
  assert.equal(intelAllowed(locked, "999999999999999999", [A]), true); // a thread in the channel
  const rr = INTEL_GAMES[0];
  assert.equal(intelWrongPlace(rr, locked), `🔒 **ROB RUN** lookups only work in <#${A}> or any channel in <#${CAT}>. Head over there and try again.`);
});

test("any game's data becomes entries with groups and facts", () => {
  const tabs = { tabs: { weapons: [{ slug: "ak", name: "AK", description: "<p>Loud.</p>", damage: 40, weight: 0, internalName: "W_AK", stats: { range: 50, recoil: 0 }, icon: "x.png" }], armor: [{ slug: "vest", name: "Vest", tags: ["Light", "Cheap"] }] } };
  const e = intelEntries(tabs);
  assert.deepEqual(intelCats(e), ["Weapons", "Armor"]);
  assert.equal(e[0].desc, "Loud.");
  assert.deepEqual(e[0].facts, [
    ["Damage", "40"],
    ["Stats", "Range: 50"],
  ]);
  assert.deepEqual(e[1].facts, [["Tags", "Light, Cheap"]]);
  const flat = intelEntries({ data: [{ id: "a", name: "Ferro", item_type: "Weapon" }, { id: "a", name: "Ferro", item_type: "Weapon" }] });
  assert.deepEqual(flat.map((x) => [x.id, x.cat]), [["a", "Weapon"], ["a-2", "Weapon"]]);
});

test("the players channel name fills in the count and stays short", () => {
  assert.equal(playersChannelName("🎮 ROB RUN: {count} playing", 143262), "🎮 ROB RUN: 143,262 playing");
  assert.ok(playersChannelName("x".repeat(95) + "{count}", 1000000).length <= 100);
});

test("heist gear and security read plainly", () => {
  const h = { name: "Police Station", slug: "p", gear: [{ name: "Keycard", why: "Opens the locked room." }], security: { cameras: 1, alarms: 0 }, usb: 2 };
  assert.equal(gearLines(h), "🔑 **Keycard**: Opens the locked room.");
  assert.equal(securityLine(h), "1 camera · 0 alarms · 2 USB hacks");
});

test("ROB RUN servers: fill levels 0-2, filters and kinds", async () => {
  const { pickServers, serverLevel, duration } = await import("../packages/shared");
  const sv = (id: number, occupancy: number, startTs: number, vet = false) => ({ id, name: `S${id}`, occupancy, startTs, vet });
  const list = [sv(1, 0, 100), sv(2, 1, 300), sv(3, 2, 200), sv(4, 0, 400, true)];
  assert.deepEqual(serverLevel(0), ["🟩", "Low"]);
  assert.deepEqual(serverLevel(2), ["🟥", "High"]);
  assert.deepEqual(serverLevel(9), ["🟥", "High"]);
  assert.deepEqual(pickServers(list, "0", "all").map((s) => s.id), [4, 1]);
  assert.deepEqual(pickServers(list, "0", "ft").map((s) => s.id), [1]);
  assert.deepEqual(pickServers(list, "new", "all").map((s) => s.id), [4, 2, 3, 1]);
  assert.deepEqual(pickServers(list, "new", "vet").map((s) => s.id), [4]);
  assert.equal(duration(26 * 3600_000 + 5 * 60_000), "1d 2h");
  assert.equal(duration(3 * 3600_000 + 7 * 60_000), "3h 7m");
});

test("the clan server setting is kept only when it's complete", () => {
  assert.deepEqual(cleanGameIntel({ clanServer: { region: "na", id: 3617, name: " Burning Rios " } }).clanServer, { region: "na", id: 3617, name: "Burning Rios" });
  assert.equal(cleanGameIntel({ clanServer: { region: "na", id: "x", name: "A" } }).clanServer, null);
  assert.equal(cleanGameIntel({ clanServer: { id: 5 } }).clanServer, null);
  assert.equal(cleanGameIntel({}).clanServer, null);
});

test("find a ROB RUN server by name or code", async () => {
  const { findServers } = await import("../packages/shared");
  const list = [{ id: 3617, name: "Burning Rios" }, { id: 5325, name: "Sunny Creek" }, { id: 361, name: "Rios Grande" }];
  assert.deepEqual(findServers(list, "3617").map((s) => s.id), [3617]);
  assert.deepEqual(findServers(list, "#361").map((s) => s.id), [361]);
  assert.deepEqual(findServers(list, "rios").map((s) => s.id), [361, 3617]);
  assert.deepEqual(findServers(list, "9999"), []);
  assert.deepEqual(findServers(list, "  "), []);
});

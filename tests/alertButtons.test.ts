import { test } from "node:test";
import assert from "node:assert/strict";
import { ALERT_PRESETS_MAX, ALERT_ROW_PRESETS, alertRowsFromConfig, alertRowsMissing, cleanAlertEmoji, cleanRaidAlerts, legacyAlertIndex } from "../packages/shared/raidAlerts";

const ROLE = "123456789012345678";
const CHAN = "223456789012345678";

test("a server set up before rows keeps its raid buttons as row 1", () => {
  const rows = alertRowsFromConfig({ groups: [], bases: ["T1", "T2", "T3"], roleId: ROLE, alertChannelId: CHAN, buttonColor: "red", cooldownSeconds: 0, undo: false, onMyWay: true });
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].buttons, ["T1", "T2", "T3"]);
  assert.equal(rows[0].name, "Raid");
  assert.equal(rows[0].roleId, ROLE);
  assert.equal(rows[0].undo, false);
  assert.deepEqual(rows[0].answers, ["1-2", "3-5", "6+"]);
});

test("more than 5 old bases are split into rows of 5, and old button numbers still find them", () => {
  const bases = Array.from({ length: 7 }, (_, i) => `Base ${i + 1}`);
  const rows = alertRowsFromConfig({ groups: [], bases });
  assert.deepEqual(rows.map((r) => r.buttons.length), [5, 2]);
  const [g, b] = legacyAlertIndex(6);
  assert.equal(rows[g].buttons[b], "Base 7");
});

test("rows are kept to Discord's limits and cleaned", () => {
  const many = Array.from({ length: 8 }, () => ({ name: "  Sale   Run ", buttons: ["A", "a", "B", "", "C", "D", "E", "F"], color: "pink", cooldownSeconds: 7, emoji: "not an emoji" }));
  const s = cleanRaidAlerts({ rows: many });
  assert.equal(s.rows.length, 5);
  assert.equal(s.rows[0].name, "Sale Run");
  assert.deepEqual(s.rows[0].buttons, ["A", "B", "C", "D", "E"]);
  assert.equal(s.rows[0].color, "red");
  assert.equal(s.rows[0].cooldownSeconds, 0);
  assert.equal(s.rows[0].emoji, "");
});

test("only one real emoji is allowed on buttons", () => {
  assert.equal(cleanAlertEmoji("💰"), "💰");
  assert.equal(cleanAlertEmoji("⚔️"), "⚔️");
  assert.equal(cleanAlertEmoji("💰💰x"), "");
  assert.equal(cleanAlertEmoji("<script>"), "");
  for (const p of ALERT_ROW_PRESETS) assert.equal(cleanAlertEmoji(p.emoji), p.emoji, `${p.name} emoji`);
});

test("there are 10 ready rows and each says what it still needs", () => {
  assert.equal(ALERT_ROW_PRESETS.length, 10);
  const s = cleanRaidAlerts({ rows: [{ ...ALERT_ROW_PRESETS[0], roleId: ROLE, alertChannelId: CHAN }, { ...ALERT_ROW_PRESETS[1] }] });
  assert.deepEqual(alertRowsMissing(s.rows), ["Pick the role to ping for Sale Run", "Pick the alerts channel for Sale Run"]);
});

test("presets start as the 10 defaults, and the server's own list is kept as saved", () => {
  assert.deepEqual(cleanRaidAlerts({}).presets.map((p) => p.name), ALERT_ROW_PRESETS.map((p) => p.name));
  assert.deepEqual(cleanRaidAlerts({ presets: null }).presets.length, 10);
  // Deleting them all is allowed.
  assert.deepEqual(cleanRaidAlerts({ presets: [] }).presets, []);
  const mine = cleanRaidAlerts({ presets: [{ ...ALERT_ROW_PRESETS[1], name: "Big Sale", buttons: ["Dome"], roleId: ROLE }] }).presets;
  assert.equal(mine.length, 1);
  assert.equal(mine[0].name, "Big Sale");
  assert.deepEqual(mine[0].buttons, ["Dome"]);
  assert.equal(mine[0].roleId, ROLE);
  const lots = Array.from({ length: 30 }, (_, i) => ({ name: `P${i}` }));
  assert.equal(cleanRaidAlerts({ presets: lots }).presets.length, ALERT_PRESETS_MAX);
});
test("each panel has its own name, kept short and never blank", () => {
  assert.equal(cleanRaidAlerts({ name: "  Trading   panel " }).name, "Trading panel");
  assert.equal(cleanRaidAlerts({ name: "   " }).name, "Alert Buttons");
  assert.equal(cleanRaidAlerts({ name: "x".repeat(100) }).name.length, 60);
});
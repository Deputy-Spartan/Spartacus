import { test } from "node:test";
import assert from "node:assert/strict";
import { ALERT_PANEL_PARTS_MAX, ALERT_PRESETS_MAX, ALERT_ROW_PRESETS, alertAsksWhere, alertPanelGrouped, alertPanelParts, alertPanelPlan, splitEven, alertRowsFromConfig, alertRowsMissing, cleanAlertEmoji, cleanRaidAlerts, fillAlertTags, legacyAlertIndex, renderAlertEmbed } from "../packages/shared/raidAlerts";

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
test("each button keeps its own real places, even when a button is dropped", () => {
  const s = cleanRaidAlerts({ rows: [{ ...ALERT_ROW_PRESETS[1], buttons: ["T1 Sale Center", "", "T2 Sale Center"], locations: [["Fairfield", "Port Hale", "fairfield"], ["lost"], ["Riverside"]] }] });
  assert.deepEqual(s.rows[0].buttons, ["T1 Sale Center", "T2 Sale Center"]);
  assert.deepEqual(s.rows[0].locations, [["Fairfield", "Port Hale"], ["Riverside"]]);
  assert.equal(alertAsksWhere(s.rows[0], 0), true);
  assert.equal(alertAsksWhere(s.rows[0], 1), false);
  assert.equal(alertAsksWhere({ ...s.rows[0], askLocation: true }, 1), true);
});

test("rows saved before the message editor get the same alert as before", () => {
  const row = cleanRaidAlerts({ rows: [{ ...ALERT_ROW_PRESETS[1], spotLabel: "Location", question: "Answer" }] }).rows[0];
  const values = { button: "T1 Sale Center", location: "T1 Sale Center", answer: "6+", reporter: "<@1>", coming: "Nobody yet", count: "0", note: "" };
  const e = renderAlertEmbed(row, values, false);
  assert.equal(e.title, "💰 Sale run to T1 Sale Center");
  assert.equal(e.description, "");
  assert.deepEqual(e.fields.map((f) => [f.name, f.value]), [["Location", "T1 Sale Center"], ["Answer", "6+"], ["Reported by", "<@1>"], [row.joinLabel, "Nobody yet"]]);
  const done = renderAlertEmbed(row, { ...values, note: "Bring bags" }, true);
  assert.equal(done.title, "✅ Run done");
  assert.equal(done.description, "> Bring bags");
  assert.equal(done.color, "#4e5058");
});

test("the alert message fills tags and hides empty fields", () => {
  const row = cleanRaidAlerts({
    rows: [{ ...ALERT_ROW_PRESETS[1], embed: { title: "Run to **{location}**", fields: [{ name: "Spot", value: "{button} at {location}" }, { name: "Answer", value: "{answer}" }, { name: "", value: "" }], color: "#ABCDEF", footer: "{row}" } }],
  }).rows[0];
  assert.equal(row.embed.fields.length, 2);
  const e = renderAlertEmbed(row, { button: "T1", location: "Fairfield", answer: "", reporter: "x", coming: "", count: "0", note: "" }, false);
  assert.equal(e.title, "Run to **Fairfield**");
  assert.deepEqual(e.fields.map((f) => f.value), ["T1 at Fairfield"]);
  assert.equal(e.color, "#abcdef");
  assert.equal(e.footer, "Sale Run");
  assert.equal(fillAlertTags("Hi\n> {note}\n{unknown}", { note: "" }), "Hi\n{unknown}");
});

test("grouped panel: each place is its own button under its heading (one tap)", () => {
  const T1 = ["Fairfield", "Port Hale", "Pine Ridge", "Old Mill", "Riverside", "North Dam"];
  const row = cleanRaidAlerts({ rows: [{ ...ALERT_ROW_PRESETS[1], buttons: ["T1 Sale Center", "T2 Sale Center", "T3 Sale Center"], locations: [T1, ["Kingsport", "Ash Valley", "Crossroads"], ["Summit"]] }] }).rows;
  assert.equal(alertPanelGrouped(row, "tap"), true);
  assert.equal(alertPanelGrouped(row, "ask"), false);
  const [s] = alertPanelPlan(row);
  assert.deepEqual(s.groups.map((g) => g.heading), ["T1 Sale Center", "T2 Sale Center", "T3 Sale Center"]);
  assert.deepEqual(s.groups[0].lines.map((l) => l.length), [3, 3]); // 6 = 3 + 3
  assert.deepEqual(s.groups[1].lines.map((l) => l.map((x) => x.label)), [["Kingsport", "Ash Valley", "Crossroads"]]);
  assert.deepEqual(s.groups[2].lines[0][0], { label: "Summit", b: 2, place: 0 });
  assert.ok(alertPanelParts(row) <= ALERT_PANEL_PARTS_MAX);
  // Typing allowed adds an Other button to each group.
  const other = alertPanelPlan([{ ...row[0], askLocation: true }])[0].groups[1].lines[0].at(-1);
  assert.equal(other?.other, true);
  // Rows with one place per button keep the plain look.
  const plain = cleanRaidAlerts({ rows: [{ ...ALERT_ROW_PRESETS[0], locations: [["Hill"], [], []] }] }).rows;
  assert.equal(alertPanelGrouped(plain, "tap"), false);
});

test("too many place buttons for one panel is flagged", () => {
  const many = Array.from({ length: 5 }, (_, i) => `B${i}`);
  const locs = many.map(() => Array.from({ length: 10 }, (_, k) => `P${k}`));
  const rows = cleanRaidAlerts({ rows: [{ ...ALERT_ROW_PRESETS[1], buttons: many, locations: locs, roleId: ROLE, alertChannelId: CHAN }] }).rows;
  assert.ok(alertPanelParts(rows) > ALERT_PANEL_PARTS_MAX);
  assert.equal(alertRowsMissing(rows, "tap").length, 1);
  assert.equal(alertRowsMissing(rows, "ask").length, 0);
  assert.deepEqual(splitEven([1, 2, 3, 4, 5, 6, 7]), [[1, 2, 3, 4], [5, 6, 7]]);
});

test("each panel has its own name, kept short and never blank", () => {
  assert.equal(cleanRaidAlerts({ name: "  Trading   panel " }).name, "Trading panel");
  assert.equal(cleanRaidAlerts({ name: "   " }).name, "Alert Buttons");
  assert.equal(cleanRaidAlerts({ name: "x".repeat(100) }).name.length, 60);
});
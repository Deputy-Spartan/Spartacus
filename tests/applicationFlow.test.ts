import { test } from "node:test";
import assert from "node:assert/strict";
import {
  APP_FLOW_DEFAULTS,
  appFillTokens,
  appHowToAnswer,
  appWordCount,
  appWordTag,
  appPanelComponents,
  appProgressBar,
  cleanAppFlow,
  cleanAppQuestions,
  cleanRoleIds,
} from "../packages/shared/applicationFlow";

test("old saved questions read as typed answers", () => {
  const [a, b] = cleanAppQuestions([
    { label: "Name?", style: "SHORT", required: true },
    { label: "Why?", style: "PARAGRAPH", required: false },
  ]);
  assert.equal(a.kind, "short");
  assert.equal(a.required, true);
  assert.equal(b.kind, "long");
  assert.equal(b.required, false);
});

test("choice questions keep clean, unique choices", () => {
  const [q] = cleanAppQuestions([{ label: "Play?", kind: "buttons", options: [" PvP ", "pvp", "", "PvE"], btnStyle: "success" }]);
  assert.deepEqual(q.options, ["PvP", "PvE"]);
  assert.equal(q.btnStyle, "success");
});

test("a choice question with under 2 choices becomes a short answer", () => {
  const [q] = cleanAppQuestions([{ label: "Pick", kind: "menu", options: ["Only one"], multi: true }]);
  assert.equal(q.kind, "short");
  assert.deepEqual(q.options, []);
  assert.equal(q.multi, false);
});

test("choice limits: 20 buttons, 25 menu options; blank questions dropped", () => {
  const many = Array.from({ length: 30 }, (_, i) => `Opt ${i}`);
  const [b, m] = cleanAppQuestions([
    { label: "B", kind: "buttons", options: many },
    { label: "M", kind: "menu", options: many, multi: true },
    { label: "   ", kind: "short" },
    null,
  ]);
  assert.equal(b.options.length, 20);
  assert.equal(m.options.length, 25);
  assert.equal(m.multi, true);
});

test("flow falls back to defaults for missing or bad values", () => {
  assert.deepEqual(cleanAppFlow(null), APP_FLOW_DEFAULTS);
  const f = cleanAppFlow({ introColor: "red", introMode: "auto", startLabel: "  ", showBar: false, questionColor: "#112233" });
  assert.equal(f.introColor, APP_FLOW_DEFAULTS.introColor);
  assert.equal(f.introMode, "auto");
  assert.equal(f.startLabel, "Start");
  assert.equal(f.showBar, false);
  assert.equal(f.questionColor, "#112233");
});

test("role ids are deduped and must look like Discord ids", () => {
  assert.deepEqual(cleanRoleIds(["123456789012345678", "123456789012345678", "abc", 5]), ["123456789012345678"]);
});

test("panel buttons: closed types are grey and untappable, pause closes all", () => {
  const types = [
    { id: "a", name: "Clan", emoji: "⚔️", description: null },
    { id: "b", name: "Staff", emoji: "<:shield:123456789012>", description: "Mods" },
  ];
  const [row] = appPanelComponents({ id: "p", layout: "BUTTONS", paused: false }, types, ["b"]) as Array<{ components: Array<Record<string, unknown>> }>;
  assert.equal(row.components[0].disabled, false);
  assert.equal(row.components[0].style, 1);
  assert.deepEqual(row.components[0].emoji, { name: "⚔️" });
  assert.equal(row.components[1].disabled, true);
  assert.equal(row.components[1].label, "Staff · Closed");
  assert.deepEqual(row.components[1].emoji, { id: "123456789012", name: "shield", animated: false });

  const [paused] = appPanelComponents({ id: "p", layout: "BUTTONS", paused: true }, types, []) as Array<{ components: Array<Record<string, unknown>> }>;
  assert.ok(paused.components.every((c) => c.disabled === true));
});

test("panel drop-down leaves closed types out, and closes when none are open", () => {
  const types = [
    { id: "a", name: "Clan", emoji: null, description: null },
    { id: "b", name: "Staff", emoji: null, description: null },
  ];
  const menu = (closed: string[]) =>
    (appPanelComponents({ id: "p", layout: "DROPDOWN", paused: false }, types, closed)[0] as { components: Array<Record<string, any>> }).components[0];
  assert.deepEqual(menu(["b"]).options.map((o: { value: string }) => o.value), ["a"]);
  assert.equal(menu(["b"]).disabled, false);
  assert.equal(menu(["a", "b"]).disabled, true);
  assert.equal(menu(["a", "b"]).placeholder, "Applications are closed right now");
});

test("progress bar and tokens", () => {
  assert.equal(appProgressBar(1, 5), "▰▰▱▱▱");
  assert.equal(appProgressBar(4, 5), "▰▰▰▰▰");
  assert.equal(appProgressBar(0, 40).length, 20);
  assert.equal(appFillTokens("{type}: {count} · {start}", { type: "Clan", count: 3, start: "Go" }), "Clan: 3 · Go");
});

test("minimum words: kept on typed answers, dropped on choices, capped", () => {
  const [long, short, buttons, off, big] = cleanAppQuestions([
    { label: "Why?", kind: "long", minWords: 50 },
    { label: "Name?", kind: "short", minWords: "3" },
    { label: "Age?", kind: "buttons", options: ["A", "B"], minWords: 10 },
    { label: "Hi?", kind: "long", minWords: 0 },
    { label: "Essay?", kind: "long", minWords: 99999 },
  ]);
  assert.equal(long.minWords, 50);
  assert.equal(short.minWords, 3);
  assert.equal(buttons.minWords, undefined);
  assert.equal(off.minWords, undefined);
  assert.equal(big.minWords, 500);
  assert.match(appHowToAnswer(long), /at least 50 words/);
  assert.doesNotMatch(appHowToAnswer(off), /at least/);
});

test("word count ignores extra spaces and new lines", () => {
  assert.equal(appWordCount(""), 0);
  assert.equal(appWordCount("  one   two\nthree  "), 3);
});

test("word count tag in each style", () => {
  assert.equal(appWordTag(62, 50, "short"), "62 words");
  assert.equal(appWordTag(1, 0, "short"), "1 word");
  assert.equal(appWordTag(62, 50, "vs"), "62 / 50 words");
  assert.equal(appWordTag(12, 0, "vs"), "12 words");
  assert.equal(appWordTag(62, 50, "check"), "✓ 62 words");
  assert.equal(appWordTag(12, 50, "check"), "✗ 12 words");
});

test("minimum words are enforced unless switched off, and the hint says so", () => {
  assert.equal(cleanAppFlow({}).enforceMinWords, true);
  assert.equal(cleanAppFlow({ enforceMinWords: false }).enforceMinWords, false);
  assert.equal(cleanAppFlow({ wordCountStyle: "nope" }).wordCountStyle, "short");
  const [q] = cleanAppQuestions([{ label: "Why?", kind: "long", minWords: 30 }]);
  assert.match(appHowToAnswer(q, { enforceMinWords: false }), /aim for at least 30 words/);
  assert.match(appHowToAnswer(q, { enforceMinWords: true }), /\(at least 30 words\)/);
});

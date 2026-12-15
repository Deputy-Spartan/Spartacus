// Streaming › Overlays rules that don't need Discord or the database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOverlayAction, cleanCycle, cleanMoney, cleanOverlay, cleanToolSettings, counterShared, cycleShared, messageStep, messageText, onScreen, patchOnScreen, toolShared, type OverlayState } from "../packages/shared";

const msg = (patch: Record<string, unknown> = {}) => cleanOverlay("message", { msgs: ["NEED {n} TO JOIN", "DROP A FOLLOW", "TYPE !discord TO JOIN"], ...patch });
const act = (st: OverlayState, a: Record<string, unknown>, now = 1_000_000) => {
  const r = applyOverlayAction("message", st, a, now);
  assert.ok(!("error" in r), JSON.stringify(r));
  return r as OverlayState;
};

test("message box: next, last, +1, -1 and squad full", () => {
  let st = msg();
  assert.equal(messageText(st), "NEED 1 TO JOIN");
  st = act(st, { op: "next" });
  assert.equal(messageText(st), "DROP A FOLLOW");
  st = act(st, { op: "prev" });
  st = act(st, { op: "prev" });
  assert.equal(messageText(st), "TYPE !discord TO JOIN", "ALL CAPS keeps chat commands as typed");
  st = act(st, { op: "plus" });
  assert.equal(messageText(st), "NEED 2 TO JOIN", "+1 jumps back to the message with the number");
  st = act(st, { op: "minus" });
  st = act(st, { op: "minus" });
  assert.equal(messageText(st), "SQUAD FULL ✅");
  st = act(st, { op: "minus" });
  assert.equal(st.need, 0, "never below 0");
  st = act(st, { op: "say", text: "brb 5 min" });
  assert.equal(messageText(st), "BRB 5 MIN");
  st = act(st, { op: "clear" });
  assert.equal(messageText(st), "SQUAD FULL ✅");
});

test("message box: cycling moves on with the clock and stops where it got to", () => {
  const t0 = 1_700_000_000_000;
  let st = act(msg({ every: 10 }), { op: "cycle", on: true }, t0);
  assert.equal(messageStep(st, t0 + 9_999), 0);
  assert.equal(messageText(st, t0 + 10_000), "DROP A FOLLOW");
  assert.equal(messageText(st, t0 + 25_000), "TYPE !discord TO JOIN");
  assert.equal(messageText(st, t0 + 30_000), "NEED 1 TO JOIN", "wraps round to the first");
  st = act(st, { op: "cycle", on: false }, t0 + 25_000);
  assert.equal(messageText(st, t0 + 99_000), "TYPE !discord TO JOIN", "stopping keeps the one on stream");
  st = act(st, { op: "next" }, t0 + 99_000);
  assert.equal(messageText(st), "NEED 1 TO JOIN");
});

test("message box: bad input is refused or cleaned", () => {
  const st = msg({ msgs: ["  ", "A".repeat(80), 5, ...Array(20).fill("X")], every: 7, extra: "boom" });
  assert.equal((st.msgs as string[]).length, 10);
  assert.equal((st.msgs as string[])[0].length, 60);
  assert.equal(st.every, 10);
  assert.equal(st.extra, "pop");
  assert.ok("error" in applyOverlayAction("message", st, { op: "say", text: "  " }));
  assert.ok("error" in applyOverlayAction("message", st, { op: "go", to: 99 }));
  assert.ok("error" in applyOverlayAction("message", st, { op: "nope" }));
});

test("canvas size is kept, and kept within limits", () => {
  assert.deepEqual([cleanOverlay("game", {}).canvasW, cleanOverlay("game", {}).canvasH], [1400, 500]);
  const big = cleanOverlay("game", { canvasW: 99999, canvasH: 1 });
  assert.deepEqual([big.canvasW, big.canvasH], [3840, 100]);
  const tool = cleanToolSettings("chat", { canvasW: 1280, canvasH: 720 });
  assert.deepEqual([tool.canvasW, tool.canvasH], [1280, 720]);
  assert.deepEqual([cleanToolSettings("chat", {}).canvasW, cleanToolSettings("chat", {}).canvasH], [1920, 1080]);
});

test("dragged position is kept, rounded and kept on the canvas", () => {
  assert.deepEqual([cleanOverlay("game", {}).ox, cleanOverlay("game", {}).oy], [0, 0]);
  const moved = cleanOverlay("timer", { ox: 12.345, oy: -40.06 });
  assert.deepEqual([moved.ox, moved.oy], [12.3, -40.1]);
  const far = cleanToolSettings("chat", { ox: 500, oy: "nope" });
  assert.deepEqual([far.ox, far.oy], [100, 0]);
  const c = cleanCycle({ ox: -7.5, oy: -300 });
  assert.deepEqual([c.ox, c.oy], [-7.5, -100]);
  assert.equal(cleanMoney({ ox: 3 }).ox, 3);
});

test("each screen keeps its own size, 30-250 %, 100 when unset", () => {
  assert.deepEqual([cleanOverlay("game", {}).zw, cleanOverlay("game", {}).zt], [100, 100]);
  const o = cleanOverlay("message", { zw: 72.4, zt: 999 });
  assert.deepEqual([o.zw, o.zt], [72, 250]);
  const t = cleanToolSettings("wheel", { zw: 10, zt: "big" });
  assert.deepEqual([t.zw, t.zt], [30, 100]);
  const c = cleanCycle({ zw: 140 });
  assert.deepEqual([c.zw, c.zt], [140, 100]);
  assert.equal(cleanMoney({ zt: 55 }).zt, 55);
});

test("the Tall link has its own canvas, 1080x1920 when unset", () => {
  assert.deepEqual([cleanOverlay("game", {}).tallW, cleanOverlay("game", {}).tallH], [1080, 1920]);
  const o = cleanOverlay("message", { tallW: 720, tallH: 1280 });
  assert.deepEqual([o.tallW, o.tallH], [720, 1280]);
  const t = cleanToolSettings("wheel", { tallW: 99999, tallH: "x" });
  assert.deepEqual([t.tallW, t.tallH], [3840, 1920]);
  const c = cleanCycle({ canvasW: 1920, canvasH: 1080, tallW: 1440, tallH: 2560 });
  assert.deepEqual([c.canvasW, c.canvasH, c.tallW, c.tallH], [1920, 1080, 1440, 2560]);
  assert.deepEqual([cleanCycle({}).canvasW, cleanCycle({}).canvasH], [1400, 500]);
});

// ---- Overlay cycle ----
import { cleanCycle, cycleMode, withMode, CYCLE_DEFAULTS } from "../packages/shared";

test("overlay cycle: cleans the list, seconds and effect", () => {
  const c = cleanCycle({ list: ["kd", "money", "kd", "chat", 5, "message"], sec: 1, fx: "spin", dots: false });
  assert.deepEqual(c.list, ["kd", "money", "message"]);
  assert.equal(c.sec, 3);
  assert.equal(c.fx, "fade");
  assert.equal(c.dots, false);
  assert.equal(c.jump, true);
  assert.equal(cleanCycle({ sec: 9999 }).sec, 120);
  assert.deepEqual(cleanCycle(null), CYCLE_DEFAULTS);
});

test("overlay cycle: Off / Always / Cycle", () => {
  let c = cleanCycle({ list: ["kd"] });
  assert.equal(cycleMode(c, true, "kd"), "cycle");
  assert.equal(cycleMode(c, true, "money"), "always");
  assert.equal(cycleMode(c, false, "money"), "off");
  c = withMode(c, "money", "cycle");
  assert.deepEqual(c.list, ["kd", "money"]);
  c = withMode(c, "kd", "off");
  assert.deepEqual(c.list, ["money"]);
});

test("Wide and Tall: look and words changed on Tall stay on Tall, live numbers are shared", () => {
  const wide = cleanMoney({ look: "glass", label: "TOTAL", size: 100 });
  const t = patchOnScreen(wide, { look: "neon", size: 160, label: "BANK", zt: 140, amount: 50 }, true, counterShared);
  assert.equal(t.look, "glass"); // Wide keeps its look
  assert.equal(t.size, 100);
  assert.equal(t.label, "TOTAL"); // Wide keeps its words
  assert.equal(t.amount, 50); // the number is shared
  assert.equal(t.zt, 140); // already per screen
  assert.deepEqual(t.vt, { look: "neon", size: 160, label: "BANK" });
  const tall = onScreen(t, true);
  assert.equal(tall.look, "neon");
  assert.equal(tall.size, 160);
  assert.equal(onScreen(t, false).look, "glass");
  // Saved and read back, the Tall look survives; junk in it is cleaned or dropped.
  const back = cleanMoney({ ...t, vt: { ...(t.vt as object), size: 9999, amount: 5, nope: 1 } });
  assert.equal(back.vt?.look, "neon");
  assert.ok(Number(back.vt?.size) <= 250);
  assert.ok(!("amount" in (back.vt ?? {})) && !("nope" in (back.vt ?? {})));
});

test("Wide and Tall: overlays, tools and the cycle each keep a Tall look", () => {
  const ov = cleanOverlay("game", { vt: { look: "neon", game: "nope" } });
  assert.deepEqual(ov.vt, { look: "neon" });
  const tool = cleanToolSettings("afk", patchOnScreen(cleanToolSettings("afk", {}), { pos: "tr" }, true, toolShared("afk")));
  assert.equal(typeof tool.vt, "string"); // tools keep it as text
  assert.equal(onScreen(tool, true).pos === "tr" || !("pos" in tool), true);
  const cy = cleanCycle(patchOnScreen(cleanCycle(null), { fx: "fade", sec: 20 }, true, cycleShared));
  assert.equal(cy.sec, 20); // timing is shared
  assert.equal(cy.vt.fx ?? cy.fx, onScreen(cy, true).fx);
});
test("Wide and Tall: the message box can have its own list on Tall", () => {
  const st = msg({ vt: { msgs: ["TALL ONE", "TALL TWO", "TALL THREE", "TALL FOUR"] } });
  assert.equal(st.vt?.msgs && (st.vt.msgs as string[]).length, 4);
  // "go" to message 4 only works against the Tall list
  assert.ok("error" in applyOverlayAction("message", st, { op: "go", to: 3 }));
  const r = act(st, { op: "go", to: 3, vert: true });
  assert.equal(r.idx, 3);
  assert.equal(messageText(onScreen(r, true)), "TALL FOUR");
});
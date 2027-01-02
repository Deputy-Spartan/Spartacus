// The GoXLR-style keys and dials: voice presets, Megaphone, Robot, HardTune, FX,
// Bleep, Cough, channel mutes, sample banks and the fader / effect dials.
// Everything runs on this PC. Sound is changed by src/sampler/voice.mjs, and
// volumes and mutes go through Wave Link (src/wavelink.ts).
import streamDeck, { type Action } from "@elgato/streamdeck";
import type { JsonObject, JsonValue } from "@elgato/utils";
import { fork, type ChildProcess } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ALL } from "./actions";
import { iconImage, litImage } from "./draw";
import { beep, getBank, listDevices, recorderSays, SAMPLER_DIR, setBank, setVoiceRecorder } from "./sampler";
import { wl, type WlChannel } from "./wavelink";

type Settings = JsonObject & Record<string, string | number | boolean | undefined>;
interface Preset {
  name: string; rs: number; rev: number; es: number; echo: number; pitch: number; gender: number;
  mega: boolean; ms: number; robot: boolean; bs: number; hard: boolean; hs: number;
}
interface VKey {
  action: Action<Settings>; kind: string; s: Settings; shown: boolean; held: boolean;
  timer: ReturnType<typeof setTimeout> | null; note: string; noteUntil: number; last: string; drawT: ReturnType<typeof setTimeout> | null; lastDraw: number;
}

export const VOICE_IDS = ["vpower", "vpreset", "vmega", "vrobot", "vhard", "vfx", "vbleep", "vcough", "vmute", "vhear", "vbank", "vdials", "vdial"];
const REV = ["Library", "Dark Bloom", "Music Club", "Real Plate", "Chapel", "Hockey Arena"];
const ECHO = ["Quarter", "Eighth", "Triplet", "Ping Pong", "Classic Slap", "Multi Tap"];
const MEGA = ["Megaphone", "Radio", "On the Phone", "Overdrive", "Buzz Cutt", "Tweed"];
const ROBOT = ["Robot 1", "Robot 2", "Robot 3"];
const HARD = ["Natural", "Medium", "Hard"];
const EQ = ["31", "63", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
const KNOBS = [["rev", "Reverb"], ["echo", "Echo"], ["pitch", "Pitch"], ["gender", "Gender"]] as const;
const COLOR: Record<string, string> = { vpower: "#9ce07a", vpreset: "#ffb84d", vmega: "#ff8a5c", vrobot: "#ff8a5c", vhard: "#ff8a5c", vfx: "#ffe066", vbleep: "#ff5c5c", vcough: "#ff5c5c", vmute: "#58bdff", vhear: "#9ce07a", vbank: "#ff7ac0", vdials: "#9ce07a" };
const MIC = "@mic";

const preset = (name: string, o: Partial<Preset> = {}): Preset => ({ name, rs: 0, rev: 0, es: 0, echo: 0, pitch: 0, gender: 0, mega: false, ms: 0, robot: false, bs: 0, hard: false, hs: 2, ...o });
// Kept in its own file, so turning a dial never touches the connection settings.
const FILE = join(SAMPLER_DIR, "voice.json");
const V = {
  power: false, fx: true, pre: 0, hear: false, knobs: false, out: "",
  presets: [preset("Arena", { rs: 5, rev: 55, echo: 25 }), preset("Deep", { pitch: -5, gender: -3 }), preset("Chipmunk", { pitch: 8, gender: 5 }), preset("Radio", { mega: true, ms: 1 }), preset("Robot", { robot: true, rev: 15 }), preset("Auto-Tune", { hard: true, rs: 3, rev: 30, es: 1, echo: 15 })],
  gate: 25, comp: 35, ess: 0, boost: 0, bleepVol: 50, eq: Array(10).fill(0) as number[],
  cough: "hold", coughTo: "all",
  over: [] as string[], // "channel|mix" mutes made here, to undo later
};
try {
  const o = JSON.parse(readFileSync(FILE, "utf8")) as Partial<typeof V>;
  Object.assign(V, o, { presets: V.presets.map((p, i) => ({ ...p, ...o.presets?.[i] })) });
} catch {
  /* first time */
}
let saveT: ReturnType<typeof setTimeout> | null = null;
function saveNow() {
  saveT = null;
  try {
    mkdirSync(SAMPLER_DIR, { recursive: true });
    writeFileSync(`${FILE}.tmp`, JSON.stringify(V, null, 1));
    renameSync(`${FILE}.tmp`, FILE);
  } catch (e) {
    streamDeck.logger.warn(`voice settings: ${(e as Error).message}`);
  }
}
const save = () => void (saveT ??= setTimeout(saveNow, 400));
process.on("exit", () => saveT && saveNow());

const keys = new Map<string, VKey>();
let sampMic = ""; // the mic picked for the Sampler is used here too
let coughing = false;
let bleeping = false;
let coughWas = false;
let bleepWas = false;
let mutedBefore = false;
const micMix = new Set<string>(); // mixes the mic is muted in by a mute key
const cur = () => V.presets[V.pre];

// ---- the live voice helper ----
let child: ChildProcess | null = null;
let live = false;
let fails = 0;
let quietFor = 0;
let quitting = false;
process.on("exit", () => { quitting = true; });
const params = () => {
  const p: Omit<Preset, "name"> = V.fx ? cur() : preset("");
  return { ...p, gate: V.gate, comp: V.comp, ess: V.ess, eq: V.eq, boost: V.boost, bleepVol: V.bleepVol, bleep: bleeping, cut: coughing && V.coughTo === "all" };
};
function tell(m: object) { if (child?.connected) child.send(m); }
const tune = () => tell({ t: "set", p: params() });
function startVoice() {
  if (child || quitting || !V.power) return;
  const since = Date.now();
  let why = "";
  // detached: Windows would otherwise end it together with this plugin, before it
  // can switch the plain mic back on in Wave Link. It ends itself when we're gone.
  const c = (child = fork(join(dirname(fileURLToPath(import.meta.url)), "sampler", "voice.mjs"), [], { detached: true, execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true } as object));
  c.on("message", (m: { t: string; why?: string; peak?: number; mic?: string }) => {
    if (m.t === "ready") { tune(); tell({ t: "start", mic: sampMic, out: V.out }); }
    if (m.t === "on") {
      live = true;
      quietFor = 0;
      recheck = true;
      streamDeck.logger.info(`voice: ${m.mic} to ${V.out}`);
      route();
      paintAll();
    }
    if (m.t === "level") {
      const was = quietFor >= 8;
      quietFor = (m.peak ?? 0) > 0 ? 0 : quietFor + 1;
      if (was !== quietFor >= 8) paintAll();
    }
    if (m.t === "dead") why = m.why ?? "";
    if (m.t === "live" || m.t === "saved" || m.t === "failed") recorderSays(m);
  });
  c.on("error", (e) => streamDeck.logger.error(`voice: ${e.message}`));
  c.on("exit", () => {
    if (child !== c) return;
    child = null;
    live = false;
    recorderSays({ t: "failed", why: "voice stopped" }, true);
    if (quitting) return;
    route();
    if (!V.power) return paintAll();
    streamDeck.logger.warn(`voice stopped: ${why}`);
    // A missing mic or output won't fix itself quickly, so say so and stop trying.
    const gone = why === "output missing" ? "No output" : why === "mic missing" ? "No mic" : "";
    fails = Date.now() - since > 60_000 ? 0 : fails + 1;
    if (gone || fails > 5) {
      V.power = false;
      fails = 0;
      save();
      for (const k of keys.values()) if (k.kind === "vpower") note(k, gone || "Problem");
      return paintAll();
    }
    setTimeout(startVoice, 500 * 2 ** fails);
  });
}
function setPower(on: boolean) {
  if (on && !V.out) {
    for (const k of keys.values()) if (k.kind === "vpower" || k.held) note(k, "Pick output");
    return false;
  }
  V.power = on;
  save();
  if (on) startVoice();
  else {
    const c = child;
    child = null;
    live = false;
    recorderSays({ t: "failed", why: "voice stopped" }, true);
    route();
    if (c?.connected) { c.send({ t: "undo", undo: null }); c.send({ t: "bye" }); }
  }
  paintAll();
  return true;
}
setVoiceRecorder((m) => {
  if (!live) return false;
  tell(m);
  return true;
});

// ---- Wave Link: where the mic and the voice go ----
const bare = (t: string) => t.replace(/^\d+- /, "");
const voiceCh = () => (V.out ? wl.channels.find((c) => V.out.startsWith(`${c.name} (`)) : undefined);
// "Mic In (Elgato XLR Dock)" is Wave Link's "2- Elgato XLR Dock". The closest name wins.
const micInput = () =>
  sampMic
    ? wl.inputs.find((d) => d.name === sampMic) ?? wl.inputs.filter((d) => sampMic.includes(`(${bare(d.name)})`))[0]
    : wl.inputs.find((d) => /elgato (xlr|wave)|^wave[: ]/i.test(d.name));
const micCh = () => { const d = micInput(); return d && wl.channels.find((c) => c.type === "Hardware" && (c.id === d.id || bare(c.name) === bare(d.name))); };
let recheck = true; // mutes remembered from last time may have been undone since
const stillMuted = (k: string) => {
  const at = k.lastIndexOf("|");
  return wl.channels.find((c) => c.id === k.slice(0, at))?.mixes.find((m) => m.id === k.slice(at + 1))?.isMuted;
};
// While Voice is on, the plain mic is muted in every mix that already gets the
// changed voice, so nobody hears both. Only mutes made here are ever undone.
function route() {
  if (!wl.ready) return;
  if (recheck) { V.over = V.over.filter(stillMuted); recheck = false; }
  const want = new Set<string>(), mic = micCh(), vc = voiceCh(), over = new Set(V.over);
  const inMix = (c: WlChannel | undefined, id: string) => c?.mixes.find((m) => m.id === id);
  for (const { id } of wl.mixes) {
    const cut = micMix.has(id) || (coughing && V.coughTo === id), v = inMix(vc, id);
    const voiceHeard = live && v && !vc?.isMuted && (!v.isMuted || over.has(`${vc?.id}|${id}`)) && (id !== wl.personal || V.hear);
    if (inMix(mic, id) && (cut || voiceHeard)) want.add(`${mic?.id}|${id}`);
    if (live && v && (cut || (id === wl.personal && !V.hear))) want.add(`${vc?.id}|${id}`);
  }
  const set = (k: string, isMuted: boolean) => {
    const at = k.lastIndexOf("|"), c = wl.channels.find((x) => x.id === k.slice(0, at)), id = k.slice(at + 1), m = inMix(c, id);
    if (!c || !m) return false;
    if (m.isMuted === isMuted) return !isMuted; // already muted by you: leave it that way later too
    wl.setChannel(c, { mixes: [{ id, isMuted }] });
    return true;
  };
  for (const k of want) if (!over.has(k) && set(k, true)) over.add(k);
  for (const k of [...over]) if (!want.has(k)) { set(k, false); over.delete(k); }
  const next = [...over];
  if (next.join() !== V.over.join()) { V.over = next; saveNow(); }
  tell({ t: "undo", undo: { port: wl.port, calls: next.map((k) => ({ id: k.slice(0, k.lastIndexOf("|")), mixes: [{ id: k.slice(k.lastIndexOf("|") + 1), isMuted: false }] })) } });
}
wl.onChange = () => { route(); paintAll(); };

// A fader: one channel, or one whole mix.
const target = (k: VKey) => String(k.s.vChan || MIC);
const chanOf = (name: string) => (name === MIC ? (live ? voiceCh() : undefined) ?? micCh() : wl.channel(name));
const mixOf = (name: string) => (name.startsWith("mix:") ? wl.mixes.find((m) => m.name === name.slice(4)) : undefined);
const label = (name: string) => (name === MIC ? "Mic" : name.replace(/^mix:/, ""));
const toMix = (k: VKey) => wl.mixes.find((m) => m.name === k.s.vTo);
function muteState(k: VKey): "" | "all" | "some" {
  const t = target(k), x = mixOf(t), m = toMix(k);
  if (x) return x.isMuted ? "all" : "";
  if (t === MIC) return micInput()?.inputs.some((i) => i.isMuted) ? "all" : m && micMix.has(m.id) ? "some" : "";
  const c = chanOf(t);
  return c?.isMuted ? "all" : m && c?.mixes.find((y) => y.id === m.id)?.isMuted ? "some" : "";
}
function setMute(k: VKey, to: "" | "all" | "some") {
  const t = target(k), x = mixOf(t), m = toMix(k), c = chanOf(t);
  if (x) return wl.setMix(x, { isMuted: to !== "" });
  if (t === MIC) {
    const d = micInput();
    if (d) wl.muteInput(d, to === "all");
    if (m) { if (to === "some") micMix.add(m.id); else micMix.delete(m.id); }
    return route();
  }
  if (!c) return;
  if (to === "all") return wl.setChannel(c, { isMuted: true });
  const inIt = m && c.mixes.some((y) => y.id === m.id);
  if (to === "some" && m) return inIt ? wl.setChannel(c, { mixes: [{ id: m.id, isMuted: true }] }) : note(k, "Not in mix");
  wl.setChannel(c, { isMuted: false, ...(m && inIt ? { mixes: [{ id: m.id, isMuted: false }] } : {}) });
}
const level = (name: string) => Math.round(((mixOf(name) ?? chanOf(name))?.level ?? 0) * 100);
function setLevel(name: string, pct: number) {
  const v = Math.max(0, Math.min(100, pct)) / 100, x = mixOf(name), c = chanOf(name);
  if (x) wl.setMix(x, { level: v });
  else if (c) wl.setChannel(c, { level: v });
}

// ---- what the keys and dials show ----
const slot = (k: VKey) => Math.max(0, Math.min(5, Number(k.s.vSlot ?? 1) - 1));
const bankOf = (k: VKey) => Math.max(0, "ABC".indexOf(String(k.s.vBank || "A")));
const styleLine = (on: boolean, name: string) => (on && V.fx ? name : "Off");
function face(k: VKey): { title: string; big?: string; on: boolean; line: string } {
  const p = cur(), run = V.power;
  switch (k.kind) {
    case "vpower": return { title: "Voice", on: live, line: !run ? "Off" : !live ? "Starting" : quietFor >= 8 ? "No sound" : "On" };
    case "vpreset": { const i = slot(k); return { title: V.presets[i].name, big: String(i + 1), on: run && V.fx && V.pre === i, line: "" }; }
    case "vmega": return { title: "Megaphone", on: run && V.fx && p.mega, line: styleLine(p.mega, MEGA[p.ms]) };
    case "vrobot": return { title: "Robot", on: run && V.fx && p.robot, line: styleLine(p.robot, ROBOT[p.bs]) };
    case "vhard": return { title: "HardTune", on: run && V.fx && p.hard, line: styleLine(p.hard, HARD[p.hs]) };
    case "vfx": return { title: "Voice FX", big: "FX", on: run && V.fx, line: V.fx ? "On" : "Off" };
    case "vbleep": return { title: "Bleep", big: "!@#$*", on: bleeping, line: "" };
    case "vcough": return { title: "Cough", on: coughing, line: coughing ? "Mic off" : "" };
    case "vhear": return { title: "Hear Me", on: V.hear && live, line: V.hear ? "On" : "Off" };
    case "vbank": { const b = bankOf(k); return { title: "Bank", big: "ABC"[b], on: getBank() === b, line: "" }; }
    case "vdials": return { title: "Dials", on: V.knobs, line: V.knobs ? "FX Knobs" : "Faders" };
    default: {
      const t = target(k), m = muteState(k);
      return { title: label(t), on: !!m, line: !wl.ready ? "No Wave Link" : !(mixOf(t) ?? chanOf(t)) ? "Not found" : m === "all" ? "Muted" : m ? `Off ${String(k.s.vTo).replace(/ mix$/i, "")}` : "" };
    }
  }
}
function paint(k: VKey) {
  if (!k.shown || k.drawT) return;
  const wait = k.lastDraw + 90 - Date.now();
  if (wait > 0) { k.drawT = setTimeout(() => { k.drawT = null; paint(k); }, wait); return; }
  k.lastDraw = Date.now();
  if (k.action.isDial()) {
    const f = dialFace(k), sig = JSON.stringify(f);
    if (sig === k.last) return;
    k.last = sig;
    return void k.action.setFeedback({ icon: iconImage(f.glyph, f.off ? "off" : ""), title: f.title, value: f.value, indicator: { value: f.pct } }).catch(() => {});
  }
  const f = face(k), glyph = k.kind === "vmute" && f.on ? "volume-x" : ALL.find((a) => a.id === k.kind)?.glyph;
  const img = litImage({ ...f, glyph, color: /^#[0-9a-f]{6}$/i.test(String(k.s.vCol)) ? String(k.s.vCol) : COLOR[k.kind] ?? "#8fb3dc", line: Date.now() < k.noteUntil ? k.note : f.line });
  if (img === k.last) return;
  k.last = img;
  if (k.action.isKey()) void k.action.setImage(img).catch(() => {});
}
function paintAll() { for (const k of keys.values()) paint(k); }
function note(k: VKey, text: string) {
  k.note = text;
  k.noteUntil = Date.now() + 2500;
  paint(k);
  setTimeout(() => paint(k), 2600);
}
const knobOf = (k: VKey) => KNOBS[Math.max(0, Math.min(3, Number(k.s.vKnob ?? 0)))];
function dialFace(k: VKey) {
  if (V.knobs) {
    const [f, name] = knobOf(k), p = cur(), v = p[f], off = !V.power || !V.fx;
    return f === "rev" || f === "echo"
      ? { glyph: "audio-lines", title: `${name}: ${f === "rev" ? REV[p.rs] : ECHO[p.es]}`, value: `${v}%`, pct: v, off }
      : { glyph: "audio-lines", title: name, value: v ? `${v > 0 ? "+" : ""}${v}` : "Normal", pct: Math.round(((v + 12) / 24) * 100), off };
  }
  const t = target(k), m = muteState(k), found = !!(mixOf(t) ?? chanOf(t)), v = found ? level(t) : 0;
  return { glyph: m ? "volume-x" : "volume-2", title: label(t), value: !wl.ready ? "No Wave Link" : !found ? "Not found" : m === "all" ? "Muted" : m ? `${v}% ·  off ${k.s.vTo}` : `${v}%`, pct: v, off: !!m };
}

// ---- presses and turns ----
function fxChanged() { tune(); save(); paintAll(); pushForms(); }
// Picking a voice while Voice is off turns it on first.
const wake = () => V.power || setPower(true);
function setCough(on: boolean) {
  if (coughing === on) return;
  coughing = on;
  const d = micInput();
  if (V.coughTo === "all" && d) {
    if (on) coughWas = d.inputs.some((i) => i.isMuted);
    if (!coughWas) wl.muteInput(d, on);
  }
  tune();
  route();
  paintAll();
}
function setBleep(on: boolean) {
  if (bleeping === on) return;
  bleeping = on;
  tune();
  // With Voice off, the mic is muted in Wave Link and the beep plays like a sample.
  if (!live || bleepWas) {
    const d = micInput();
    if (on) { bleepWas = true; mutedBefore = !!d?.inputs.some((i) => i.isMuted); }
    if (d && !mutedBefore) wl.muteInput(d, on);
    beep(on ? V.bleepVol / 300 : 0);
    if (!on) bleepWas = false;
  }
  paintAll();
}
export function voiceDown(id: string, inMulti = false) {
  const k = keys.get(id);
  if (!k || k.action.isDial()) return;
  k.held = true;
  const p = cur();
  const flip = (f: "mega" | "robot" | "hard") => { if (!wake()) return; p[f] = V.fx && live ? !p[f] : true; V.fx = true; fxChanged(); };
  switch (k.kind) {
    case "vpower": return void setPower(!V.power);
    case "vpreset": if (wake()) { V.pre = slot(k); V.fx = true; fxChanged(); } return;
    case "vmega": return flip("mega");
    case "vrobot": return flip("robot");
    case "vhard": return flip("hard");
    case "vfx": if (!V.power) { if (wake()) { V.fx = true; fxChanged(); } } else { V.fx = !V.fx; fxChanged(); } return;
    case "vbleep": setBleep(true); if (inMulti) setTimeout(() => setBleep(false), 700); return;
    case "vcough":
      if (!live && !micInput()) return note(k, "No Wave Link");
      return setCough(V.cough === "hold" && !inMulti ? true : !coughing);
    case "vhear": V.hear = !V.hear; save(); route(); return paintAll();
    case "vbank": if (!setBank(bankOf(k))) note(k, "Recording"); return paintAll();
    case "vdials": V.knobs = !V.knobs; save(); return paintAll();
    case "vmute":
      if (!wl.ready) return;
      if (inMulti) return setMute(k, muteState(k) ? "" : toMix(k) ? "some" : "all");
      k.timer = setTimeout(() => { k.timer = null; setMute(k, "all"); paintAll(); }, 500);
  }
}
export function voiceUp(id: string) {
  const k = keys.get(id);
  if (!k?.held) return;
  k.held = false;
  if (k.kind === "vbleep") setBleep(false);
  if (k.kind === "vcough" && V.cough === "hold") setCough(false);
  if (k.kind === "vmute" && k.timer) {
    clearTimeout(k.timer);
    k.timer = null;
    setMute(k, muteState(k) ? "" : toMix(k) ? "some" : "all");
    paintAll();
  }
}
export function voiceTurn(id: string, ticks: number) {
  const k = keys.get(id);
  if (!k) return false;
  if (V.knobs) {
    const [f] = knobOf(k), wide = f === "rev" || f === "echo", p = cur();
    if (!wake()) return true;
    p[f] = Math.max(wide ? 0 : -12, Math.min(wide ? 100 : 12, p[f] + ticks * (wide ? 5 : 1)));
    V.fx = true;
    fxChanged();
  } else if (wl.ready) {
    setLevel(target(k), level(target(k)) + ticks * 2);
    paintAll();
  }
  return true;
}
export function voicePush(id: string) {
  const k = keys.get(id);
  if (!k) return false;
  if (V.knobs) { cur()[knobOf(k)[0]] = 0; fxChanged(); }
  else if (wl.ready) { setMute(k, muteState(k) ? "" : toMix(k) ? "some" : "all"); paintAll(); }
  return true;
}
// A tap on the screen above a dial flips all four between faders and knobs.
export function voiceTap(id: string) {
  if (!keys.has(id)) return false;
  V.knobs = !V.knobs;
  save();
  paintAll();
  return true;
}

// ---- called by plugin.ts ----
export function voiceAppear(action: Action<Settings>, kind: string, s: Settings) {
  const old = keys.get(action.id);
  const k: VKey = old ?? { action, kind, s, shown: true, held: false, timer: null, note: "", noteUntil: 0, last: "", drawT: null, lastDraw: 0 };
  Object.assign(k, { action, s: { ...s }, shown: true, last: "" });
  keys.set(action.id, k);
  wl.start();
  if (action.isKey()) void action.setTitle("").catch(() => {});
  paint(k);
}
export function voiceGone(id: string) {
  const k = keys.get(id);
  if (!k) return;
  if (k.timer) { clearTimeout(k.timer); k.timer = null; k.held = false; }
  voiceUp(id); // the let-go never arrives once the key is off the deck
  k.shown = false;
}
export function voiceSettings(id: string, s: Settings) {
  const k = keys.get(id);
  if (k) { k.s = { ...s }; paint(k); }
}
export function voiceGlobals(g: { sampMic?: unknown }) {
  const m = String(g.sampMic || "");
  if (m === sampMic) return;
  sampMic = m;
  if (V.power && child) { child.send({ t: "bye" }); } // starts again with the new mic
}
// Called once the plugin is connected: carries on where it was before a restart.
export function voiceBoot() {
  if (V.power || V.over.length) wl.start();
  startVoice();
}

// ---- the settings panel: a list of rows drawn by settings.html ----
type Row = { k: string; label: string; type: "range" | "select" | "text" | "color" | "note"; val?: string | number; min?: number; max?: number; opts?: Array<[string, string]> };
const idx = (a: readonly string[]): Array<[string, string]> => a.map((x, i) => [String(i), x]);
const range = (k: string, label: string, val: number, min: number, max: number): Row => ({ k, label, type: "range", val, min, max });
const pick = (k: string, label: string, val: string | number, opts: Array<[string, string]>): Row => ({ k, label, type: "select", val: String(val), opts });
const people = (): Array<[string, string]> => [["all", "Everyone"], ...wl.mixes.map((m): [string, string] => [m.id, `Only ${m.name}`])];
const withSaved = (o: Array<[string, string]>, v: string): Array<[string, string]> => (!v || o.some(([a]) => a === v) ? o : [...o, [v, label(v)]]);
const channels = (v: string) => withSaved([[MIC, "Mic (your voice)"], ...wl.channels.filter((c) => c.type !== "Hardware").map((c): [string, string] => [c.name, c.name]), ...wl.mixes.map((m): [string, string] => [`mix:${m.name}`, `${m.name} (all of it)`])], v);
const tapTo = (k: VKey): Row => pick("s.vTo", "A tap mutes", String(k.s.vTo ?? ""), withSaved([["", "For everyone"], ...wl.mixes.map((m): [string, string] => [m.name, `Only in ${m.name}`])], String(k.s.vTo ?? "")));
async function form(k: VKey): Promise<Row[]> {
  const p = k.kind === "vpreset" ? V.presets[slot(k)] : cur(), rows: Row[] = [];
  const color: Row = { k: "s.vCol", label: "Light color", type: "color", val: String(k.s.vCol || COLOR[k.kind] || "#8fb3dc") };
  switch (k.kind) {
    case "vpower": {
      const d = await listDevices();
      rows.push(
        pick("g.mic", "Your mic", sampMic, withSaved([["", "Automatic"], ...d.mics.map((x): [string, string] => [x, x])], sampMic)),
        pick("g.out", "Send voice to", V.out, withSaved([["", "Pick one"], ...d.outs.map((x): [string, string] => [x, x])], V.out)),
        { k: "n1", label: "Pick a Wave Link channel nothing else uses. In Wave Link, add that channel to the mixes that should hear you.", type: "note" },
        range("g.boost", "Mic boost", V.boost, 0, 30), range("g.gate", "Noise gate", V.gate, 0, 100), range("g.comp", "Compressor", V.comp, 0, 100), range("g.ess", "De-esser", V.ess, 0, 100),
        { k: "n2", label: "EQ, from deep to sharp:", type: "note" }, ...EQ.map((f, i) => range(`e.${i}`, `${f} Hz`, V.eq[i], -9, 9)),
      );
      break;
    }
    case "vpreset":
      rows.push(
        pick("s.vSlot", "Preset", slot(k) + 1, V.presets.map((x, i) => [String(i + 1), `${i + 1}. ${x.name}`])), { k: "p.name", label: "Name", type: "text", val: p.name },
        range("p.rev", "Reverb", p.rev, 0, 100), pick("p.rs", "Reverb style", p.rs, idx(REV)), range("p.echo", "Echo", p.echo, 0, 100), pick("p.es", "Echo style", p.es, idx(ECHO)),
        range("p.pitch", "Pitch", p.pitch, -12, 12), range("p.gender", "Gender", p.gender, -12, 12),
        pick("p.mega", "Megaphone", p.mega ? p.ms : "off", [["off", "Off"], ...idx(MEGA)]), pick("p.robot", "Robot", p.robot ? p.bs : "off", [["off", "Off"], ...idx(ROBOT)]), pick("p.hard", "HardTune", p.hard ? p.hs : "off", [["off", "Off"], ...idx(HARD)]),
      );
      break;
    case "vmega": rows.push(pick("p.ms", "Style", p.ms, idx(MEGA))); break;
    case "vrobot": rows.push(pick("p.bs", "Style", p.bs, idx(ROBOT))); break;
    case "vhard": rows.push(pick("p.hs", "Style", p.hs, idx(HARD))); break;
    case "vbleep": rows.push(range("g.bleepVol", "Beep volume", V.bleepVol, 5, 100)); break;
    case "vcough": rows.push(pick("g.cough", "How it works", V.cough, [["hold", "Mic is off while you hold it"], ["toggle", "Press for off, press again for on"]]), pick("g.coughTo", "Mutes you for", V.coughTo, people())); break;
    case "vmute": rows.push(pick("s.vChan", "Channel", target(k), channels(target(k))), tapTo(k)); break;
    case "vbank": rows.push(pick("s.vBank", "Bank", "ABC"[bankOf(k)], [["A", "A"], ["B", "B"], ["C", "C"]])); break;
    case "vdial": rows.push(pick("s.vChan", "As a fader", target(k), channels(target(k))), pick("s.vKnob", "As a knob", Number(k.s.vKnob ?? 0), KNOBS.map(([, n], i) => [String(i), n])), tapTo(k)); break;
  }
  return k.kind === "vdial" ? rows : [...rows, color];
}
let openPanel: VKey | null = null;
async function pushForm(k: VKey) {
  await streamDeck.ui.sendToPropertyInspector({ event: "vform", id: k.action.id, rows: (await form(k)) as unknown as JsonValue }).catch(() => {});
}
let formT: ReturnType<typeof setTimeout> | null = null;
function pushForms() { if (openPanel) formT ??= setTimeout(() => { formT = null; if (openPanel) void pushForm(openPanel); }, 250); }
export function voicePanelClosed() { openPanel = null; }
export async function voicePanel(id: string, m: { event?: string; k?: string; v?: string }, setMic: (v: string) => Promise<void>): Promise<boolean> {
  if (m.event !== "vopen" && m.event !== "vset") return false;
  const k = keys.get(id);
  if (!k) return true;
  openPanel = k;
  if (m.event === "vset" && m.k) {
    const [where, f] = m.k.split("."), v = String(m.v ?? ""), n = Number(v) || 0;
    if (where === "s") { k.s = { ...k.s, [f]: v }; await k.action.setSettings(k.s); paint(k); }
    if (where === "e") V.eq[Number(f)] = Math.max(-9, Math.min(9, n));
    if (where === "p") {
      const p = (k.kind === "vpreset" ? V.presets[slot(k)] : cur()) as unknown as Record<string, string | number | boolean>;
      const styleOf: Record<string, string> = { mega: "ms", robot: "bs", hard: "hs" };
      if (f === "name") p.name = v.trim().slice(0, 14) || `Preset ${slot(k) + 1}`;
      else if (styleOf[f]) { p[f] = v !== "off"; if (v !== "off") p[styleOf[f]] = n; }
      else p[f] = n;
    }
    if (where === "g") {
      if (f === "mic") await setMic(v);
      else if (f === "out") { V.out = v; if (V.power) { setPower(false); if (v) setTimeout(() => setPower(true), 600); } }
      else if (f === "cough" || f === "coughTo") { setCough(false); V[f] = v; }
      else if (f === "boost" || f === "gate" || f === "comp" || f === "ess" || f === "bleepVol") V[f] = n;
    }
    tune();
    save();
    paintAll();
    if (["s.vSlot", "p.mega", "p.robot", "p.hard", "g.out"].includes(m.k)) await pushForm(k);
    return true;
  }
  await pushForm(k);
  return true;
}

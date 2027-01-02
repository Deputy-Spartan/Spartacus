// The Sampler key: press an empty key to record your mic, press again to stop,
// then hold, tap or spam it to play it back. Like a GoXLR's sampler. Everything
// runs on this PC; it needs no connection key. Sound is handled by two small
// helper processes (src/sampler/), this file decides what a press means and
// what the key shows.
import streamDeck, { type Action } from "@elgato/streamdeck";
import type { JsonObject } from "@elgato/utils";
import { fork, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { keyImage, sampleImage, type Face } from "./draw";
// @ts-expect-error plain JS, shared with the helper processes
import { peaksOf, readWav } from "./sampler/wav.mjs";

type Settings = JsonObject & Record<string, string | number | boolean | undefined>;
type Store = Record<string, Settings>; // what a pad holds in the banks not showing
type Phase = "empty" | "opening" | "rec" | "saving" | "ready";
interface Key {
  action: Action<Settings>;
  kind: "sampler" | "sampclear" | "sampstop";
  s: Settings;
  shown: boolean;
  phase: Phase;
  file: string; // the sample's file name, without .wav
  turn: number; // which of the pad's sounds played last
  secs: number;
  peaks: number[];
  playing: boolean;
  held: boolean;
  n: number; // which play this is, so a late "ended" can't stop a newer one
  at: number; // when this play or recording started
  note: string; // a short message shown instead of the time
  noteUntil: number;
  lastDraw: number;
  lastImg: string;
  drawT: ReturnType<typeof setTimeout> | null;
}

const HERE = join(dirname(fileURLToPath(import.meta.url)), "sampler");
export const SAMPLER_DIR =
  process.env.SPARTACUS_SAMPLER_DIR ||
  join(process.platform === "win32" ? process.env.APPDATA || homedir() : join(homedir(), "Library", "Application Support"), "Spartacus Sampler");
const DIR = SAMPLER_DIR;
const wav = (id: string) => join(DIR, `${id}.wav`);
const binned = (id: string) => join(DIR, "cleared", `${id}.wav`);

const keys = new Map<string, Key>();
let mic = "";
let out = "";
let armedUntil = 0; // the Clear key was pressed: the next sampler key is emptied

export const SAMPLER_IDS = ["sampler", "sampclear", "sampstop"];
export const FX_DEFAULT = { sRev: 0, sEcho: 0, sPitch: 0, sDist: 0, sRobot: false, sRadio: false, sBack: false };
const PRESETS: Record<string, Partial<typeof FX_DEFAULT>> = {
  Clean: {},
  Hall: { sRev: 60 },
  Stadium: { sRev: 45, sEcho: 55 },
  Chipmunk: { sPitch: 7 },
  Monster: { sPitch: -6, sDist: 20, sRev: 25 },
  Robot: { sRobot: true, sEcho: 15 },
  Radio: { sRadio: true, sDist: 30 },
};

const num = (v: unknown, d: number, lo: number, hi: number) => (v === undefined || v === "" || !Number.isFinite(Number(v)) ? d : Math.max(lo, Math.min(hi, Number(v))));
const fxOf = (s: Settings) => ({
  rev: num(s.sRev, 0, 0, 100), echo: num(s.sEcho, 0, 0, 100), pitch: num(s.sPitch, 0, -12, 12), dist: num(s.sDist, 0, 0, 100),
  robot: !!s.sRobot, radio: !!s.sRadio, back: !!s.sBack, ring: s.sRing !== false, vol: num(s.sVol, 100, 0, 150),
});
const MODES = ["hold", "holdfade", "tap", "toggle", "fade", "next"];
const modeOf = (k: Key) => (MODES.includes(String(k.s.sMode)) ? String(k.s.sMode) : "hold");
// A pad can hold several sounds: the first is sampleId, the rest are in sMore.
const more = (s: Settings) => String(s.sMore || "").split(",").filter((x) => /^[\w-]+$/.test(x));
const files = (k: Key) => (k.file ? [String(k.s.sampleId || k.file), ...more(k.s)] : []);

// ---- the two sound helpers ----
let player: ChildProcess | null = null;
let recorder: ChildProcess | null = null;
let recKey: Key | null = null; // the key being recorded right now
let fails = 0;
let quitting = false;
let devWait: Array<(d: { mics: string[]; outs: string[] }) => void> = [];

const tell = (m: object) => void (player?.connected && player.send(m));
function startPlayer() {
  if (player || quitting) return;
  const p = (player = fork(join(HERE, "player.mjs"), [], { execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true } as object));
  const since = Date.now();
  p.on("message", (m: { t: string; k?: string; n?: number; why?: string; ok?: boolean; mics?: string[]; outs?: string[]; label?: string; missing?: boolean }) => {
    const k = m.k ? keys.get(m.k) : undefined;
    if (m.t === "ready") {
      tell({ t: "out", label: out });
      for (const x of keys.values()) for (const f of files(x)) tell({ t: "load", file: wav(f) });
    }
    if (m.t === "end" && k && k.n === m.n) {
      k.playing = false;
      paint(k);
    }
    if (m.t === "out") streamDeck.logger.info(`sampler plays to: ${m.label}`);
    if (m.t === "devs") {
      for (const f of devWait) f({ mics: m.mics ?? [], outs: m.outs ?? [] });
      devWait = [];
    }
    if (m.t === "imported" && k) void imported(k, !!m.ok, m.why);
    if (m.t === "error") {
      streamDeck.logger.warn(`sampler player: ${m.why}`);
      if (k) { k.playing = false; note(k, "Can't play"); }
    }
  });
  p.on("error", (e) => streamDeck.logger.error(`sampler player: ${e.message}`));
  p.on("exit", (code) => {
    player = null;
    if (quitting) return;
    for (const k of keys.values()) if (k.playing) { k.playing = false; paint(k); }
    fails = Date.now() - since > 60_000 ? 0 : fails + 1;
    streamDeck.logger.warn(`sampler player closed (${code}), starting it again`);
    setTimeout(() => keys.size && startPlayer(), Math.min(30_000, 500 * 2 ** fails));
  });
}
// A recorder is kept waiting so a press records at once. It has not opened the mic.
let recFails = 0;
function startRecorder() {
  if (recorder || quitting) return;
  const r = (recorder = fork(join(HERE, "recorder.mjs"), [], { execArgv: [], stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true } as object));
  const since = Date.now();
  let answered = false;
  r.on("message", (m: RecMsg) => {
    if (m.t === "ready") return void (recFails = 0);
    if (r !== recorder || viaVoice) return;
    if (m.t !== "live") answered = true;
    recorderSays(m);
  });
  r.on("error", (e) => streamDeck.logger.error(`sampler recorder: ${e.message}`));
  r.on("exit", () => {
    if (recorder !== r) return;
    recorder = null;
    if (recKey && !answered && !viaVoice) { const k = recKey; recKey = null; k.phase = "empty"; note(k, "Mic problem"); }
    if (quitting) return;
    if (Date.now() - since < 2000 && !answered) recFails++;
    setTimeout(() => keys.size && startRecorder(), Math.min(30_000, recFails ? 500 * 2 ** recFails : 0));
  });
}
process.on("exit", () => { quitting = true; player?.kill(); recorder?.kill(); });

// ---- recording ----
// With the voice changer on, it does the recording, so a sample has the effects
// in it, like on a GoXLR.
type RecMsg = { t: string; why?: string };
let voiceRecorder: (m: object) => boolean = () => false;
let viaVoice = false;
export const setVoiceRecorder = (f: (m: object) => boolean) => void (voiceRecorder = f);
export function recorderSays(m: RecMsg, onlyVoice = false) {
  const k = recKey;
  if (!k || (onlyVoice && !viaVoice)) return;
  if (m.t === "live") {
    k.phase = "rec";
    k.at = Date.now();
    paint(k);
    if (stopAsked) stopRecording();
  }
  if (m.t === "saved") { recKey = null; void saved(k); }
  if (m.t === "failed") {
    recKey = null;
    k.phase = "empty";
    streamDeck.logger.warn(`sampler recorder: ${m.why}`);
    note(k, m.why === "quiet" ? "No sound" : m.why === "too short" ? "Too short" : m.why === "mic missing" ? "No mic" : "Mic problem");
  }
}
let stopAsked = false;
let pendingFile = "";
function record(k: Key) {
  if (recKey) return;
  recKey = k;
  stopAsked = false;
  k.phase = "opening";
  k.note = "";
  pendingFile = randomUUID();
  const how = { mic, trim: k.s.sTrim !== false, even: k.s.sEven !== false, file: wav(pendingFile) };
  viaVoice = voiceRecorder({ t: "rec", ...how });
  if (!viaVoice) {
    if (!recorder?.connected) { recKey = null; k.phase = "empty"; startRecorder(); return note(k, "Try again"); }
    recorder.send({ t: "start", ...how });
  }
  paint(k);
}
function stopRecording() {
  const k = recKey;
  if (!k || k.phase === "saving") return;
  if (k.phase === "opening") return void (stopAsked = true); // stops as soon as it has started
  k.phase = "saving";
  if (viaVoice) voiceRecorder({ t: "stop" });
  else recorder?.send({ t: "stop" });
  paint(k);
}
function cancelRecording() {
  const k = recKey;
  if (!k) return;
  recKey = null;
  k.phase = "empty";
  if (viaVoice) voiceRecorder({ t: "cancel" });
  else recorder?.send({ t: "cancel" });
  paint(k);
}
async function patch(k: Key, p: Settings) {
  k.s = { ...k.s, ...p };
  await k.action.setSettings(k.s);
}
async function saved(k: Key) {
  use(k, pendingFile);
  tell({ t: "load", file: wav(pendingFile) });
  paint(k);
  await patch(k, { sampleId: pendingFile, sMore: "" });
}
async function imported(k: Key, ok: boolean, why?: string) {
  if (!ok) {
    streamDeck.logger.warn(`sampler import: ${why}`);
    return note(k, why === "Longer than 60s" ? "Over 60s" : "Can't open");
  }
  const { id, add } = importing.get(k.action.id) ?? {};
  if (!id) return;
  if (add && k.file) {
    tell({ t: "load", file: wav(id) });
    note(k, `${files(k).length + 1} sounds`);
    return patch(k, { sMore: [...more(k.s), id].join(",") });
  }
  if (k.file) bin(k);
  use(k, id);
  paint(k);
  await patch(k, { sampleId: id, sMore: "" });
}
const importing = new Map<string, { id: string; add: boolean }>();

// Points a key at a saved sample. A cleared one is brought back from the bin.
function use(k: Key, id: string) {
  k.turn = -1;
  for (const x of more(k.s)) if (!existsSync(wav(x)) && existsSync(binned(x))) renameSync(binned(x), wav(x));
  show(k, id);
}
function show(k: Key, id: string) {
  k.file = "";
  k.phase = "empty";
  if (!id || !/^[\w-]+$/.test(id)) return;
  try {
    if (!existsSync(wav(id)) && existsSync(binned(id))) renameSync(binned(id), wav(id));
    const { data, rate } = readWav(wav(id)) as { data: Float32Array; rate: number };
    k.file = id;
    k.secs = data.length / rate;
    k.peaks = peaksOf(data) as number[];
    k.phase = "ready";
  } catch {
    /* the file is gone: the key is empty */
  }
}
// Cleared samples wait in a "cleared" folder for 30 days, so it can be undone.
function bin(k: Key) {
  const ids = files(k);
  halt(k, true);
  k.file = "";
  k.phase = "empty";
  for (const id of ids) {
    if ([...keys.values()].some((x) => x !== k && files(x).includes(id))) continue; // a copied key still uses it
    try {
      mkdirSync(join(DIR, "cleared"), { recursive: true });
      renameSync(wav(id), binned(id));
    } catch (e) {
      streamDeck.logger.warn(`sampler clear: ${(e as Error).message}`);
    }
    tell({ t: "forget", file: wav(id) });
  }
}
function tidyBin() {
  try {
    for (const f of readdirSync(join(DIR, "cleared"))) {
      const p = join(DIR, "cleared", f);
      // ctime changes when a file is moved here
      if (Date.now() - statSync(p).ctimeMs > 30 * 864e5) rmSync(p);
    }
  } catch {
    /* nothing was ever cleared */
  }
}
async function clear(k: Key) {
  if (recKey === k) return cancelRecording();
  if (!k.file) return note(k, "Empty");
  const ids = files(k);
  bin(k);
  note(k, "Cleared");
  await patch(k, { sampleId: "", sMore: "", sLast: ids.join(",") });
}

// ---- playing ----
function play(k: Key) {
  if (!player?.connected) { startPlayer(); return note(k, "Try again"); }
  const list = files(k);
  if (list.length > 1) {
    k.turn = k.s.sRand ? Math.floor(Math.random() * list.length) : (k.turn + 1) % list.length;
    if (list[k.turn] !== k.file) show(k, list[k.turn]);
    if (!k.file) return use(k, list[0]);
  }
  k.n++;
  k.at = Date.now();
  k.playing = true;
  k.note = "";
  tell({ t: "play", k: k.action.id, n: k.n, file: wav(k.file), fx: fxOf(k.s), loop: !!k.s.sLoop, ...part(k) });
  paint(k);
}
const part = (k: Key) => { const a = num(k.s.sA, 0, 0, 95); return { a, z: Math.max(a + 1, num(k.s.sZ, 100, 5, 100)) }; };
function halt(k: Key, hard = false, fade = false) {
  const was = k.playing;
  k.playing = false;
  k.held = false;
  if (was || hard) tell({ t: "stop", k: k.action.id, fade, hard: hard || (k.s.sRing === false && !fade) });
  if (was) paint(k);
}

// ---- what the keys show ----
function note(k: Key, text: string) {
  k.note = text;
  k.noteUntil = Date.now() + 2000;
  paint(k);
  setTimeout(() => paint(k), 2050);
}
const secsText = (s: number) => (s < 10 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`);
function picture(k: Key) {
  if (k.kind !== "sampler") {
    const armed = k.kind === "sampclear" && Date.now() < armedUntil;
    const face: Face = k.kind === "sampstop" ? { title: "Stop all", line: "", tone: "" } : { title: "Clear", line: armed ? "Pick a key" : "", tone: armed ? "warn" : "" };
    return keyImage(face, k.kind === "sampstop" ? "circle-stop" : "eraser", false);
  }
  const rate = 2 ** (num(k.s.sPitch, 0, -12, 12) / 12), cut = part(k), len = (k.secs * (cut.z - cut.a)) / 100 / rate, t = (Date.now() - k.at) / 1000;
  const into = k.playing ? (k.s.sLoop ? t % len : Math.min(t, len)) : 0;
  const line =
    Date.now() < k.noteUntil && k.note ? k.note
    : k.phase === "rec" ? secsText(t)
    : k.phase === "opening" ? "Mic…"
    : k.phase === "saving" ? "Saving"
    : k.phase === "ready" ? secsText(len - into) + (k.s.sLoop && !k.playing ? " loop" : "")
    : "Record";
  return sampleImage({
    title: padName(k),
    line,
    state: k.phase === "rec" ? "rec" : k.playing ? "play" : k.phase === "ready" ? "ready" : "empty",
    bars: k.phase === "ready" ? (k.s.sBack ? [...k.peaks].reverse() : k.peaks) : [],
    done: k.playing ? into / len : 0,
  });
}
// Stream Deck takes about 10 pictures a second per key, so spamming a key only
// sends the newest one.
const GAP = 110;
function paint(k: Key) {
  if (!k.shown || k.drawT) return;
  const wait = k.lastDraw + GAP - Date.now();
  if (wait > 0) {
    k.drawT = setTimeout(() => { k.drawT = null; paint(k); }, wait);
    return;
  }
  const img = picture(k);
  if (img === k.lastImg) return;
  k.lastImg = img;
  k.lastDraw = Date.now();
  if (k.action.isKey()) void k.action.setImage(img).catch(() => {});
}
setInterval(() => {
  for (const k of keys.values()) if (k.playing || k.phase === "rec") paint(k);
}, 200);

// ---- banks A, B and C ----
// A pad with Banks on holds a different sample in each bank. What the other banks
// hold waits in the key's own settings, so the panel always shows this bank.
const BANKED = ["sName", "sMode", "sVol", "sLoop", "sRev", "sEcho", "sPitch", "sDist", "sRobot", "sRadio", "sBack", "sampleId", "sMore", "sLast", "sFile", "sFileDone", "sFile2", "sFile2Done", "sRand", "sA", "sZ"];
const BANK_FILE = join(DIR, "bank.json");
let bank = 0;
try { bank = Math.max(0, Math.min(2, Number(JSON.parse(readFileSync(BANK_FILE, "utf8"))) || 0)); } catch { /* bank A */ }
export const getBank = () => bank;
export function setBank(b: number) {
  if (recKey) return false; // the recording belongs to the bank it was started in
  if (b === bank) return true;
  bank = b;
  try { mkdirSync(DIR, { recursive: true }); writeFileSync(BANK_FILE, String(bank)); } catch { /* only lost on a restart */ }
  for (const k of keys.values()) if (k.shown) toBank(k);
  return true;
}
function toBank(k: Key) {
  const at = Number(k.s.sBankAt || 0);
  if (k.kind !== "sampler" || !k.s.sBanks || at === bank) return;
  halt(k, true);
  const store = { ...((k.s.sStore as unknown as Store) ?? {}) }, next: Settings = { ...k.s };
  store[at] = {} as Settings;
  for (const f of BANKED) { if (next[f] !== undefined) store[at][f] = next[f]; delete next[f]; }
  // An empty bank starts with the same way of playing, and no sample.
  Object.assign(next, store[bank] ?? { sMode: k.s.sMode ?? "hold" });
  delete store[bank];
  k.s = { ...next, sBankAt: bank, sStore: store as unknown as string };
  use(k, String(k.s.sampleId || ""));
  for (const f of files(k)) tell({ t: "load", file: wav(f) });
  k.note = "";
  void k.action.setSettings(k.s);
  paint(k);
}
const padName = (k: Key) => String(k.s.sName || "").trim() || (k.s.sBanks ? `${"ABC"[bank]}${k.s.sPad || ""}` : "Sampler");
// Shared with the voice keys.
export const beep = (v: number) => { startPlayer(); tell({ t: "beep", v }); };
export async function listDevices() {
  startPlayer();
  return new Promise<{ mics: string[]; outs: string[] }>((done) => {
    devWait.push(done);
    const ask = () => tell({ t: "devs" });
    ask();
    setTimeout(ask, 700); // it may have only just started
    setTimeout(() => done({ mics: [], outs: [] }), 3000);
  });
}

// ---- called by plugin.ts ----
export function sampAppear(action: Action<Settings>, kind: string, s: Settings) {
  let k = keys.get(action.id);
  if (!k) {
    k = { action, kind: kind as Key["kind"], s, shown: true, phase: "empty", file: "", turn: -1, secs: 0, peaks: [], playing: false, held: false, n: 0, at: 0, note: "", noteUntil: 0, lastDraw: 0, lastImg: "", drawT: null };
    keys.set(action.id, k);
    if (kind === "sampler") use(k, String(s.sampleId || ""));
  }
  k.action = action;
  k.s = { ...s };
  k.shown = true;
  k.lastImg = "";
  toBank(k);
  for (const f of files(k)) tell({ t: "load", file: wav(f) });
  startPlayer();
  startRecorder();
  if (action.isKey()) void action.setTitle("").catch(() => {});
  paint(k);
}
export function sampGone(id: string) {
  const k = keys.get(id);
  if (!k) return;
  k.shown = false;
  // The let-go never arrives once the key is off the deck.
  if (k.held) halt(k);
  if (recKey === k) stopRecording();
}
export function sampSettings(id: string, s: Settings) {
  const k = keys.get(id);
  if (!k) return;
  const before = k.s;
  k.s = { ...s };
  if (k.kind !== "sampler") return;
  // A sound file was picked in the settings.
  for (const [f, done] of [["sFile", "sFileDone"], ["sFile2", "sFile2Done"]]) {
    const from = String(s[f] || "");
    if (!from || from === String(s[done] || "") || from === before[f]) continue;
    const fileId = randomUUID();
    importing.set(id, { id: fileId, add: f === "sFile2" });
    let path = from.replace(/^C:\\fakepath\\/i, "");
    try { path = decodeURIComponent(path); } catch { /* a real % in the name */ }
    void patch(k, { [done]: from });
    tell({ t: "import", k: id, from: path, file: wav(fileId), even: s.sEven !== false });
  }
  toBank(k); // Banks was just switched on
  if (k.playing && !!before.sBack !== !!s.sBack) halt(k);
  tell({ t: "tune", k: id, fx: fxOf(k.s), loop: !!k.s.sLoop });
  paint(k);
}
export function sampGlobals(g: { sampMic?: unknown; sampOut?: unknown }) {
  mic = String(g.sampMic || "");
  const o = String(g.sampOut || "");
  if (o !== out) { out = o; tell({ t: "out", label: out }); }
}
export function sampDown(id: string, inMulti: boolean) {
  const k = keys.get(id);
  if (!k) return;
  const samplers = [...keys.values()].filter((x) => x.kind === "sampler");
  const arm = (ms: number) => {
    armedUntil = ms ? Date.now() + ms : 0;
    for (const x of keys.values()) if (x.kind === "sampclear") paint(x);
  };
  if (k.kind === "sampstop") {
    arm(0);
    for (const x of samplers) { x.playing = false; x.held = false; paint(x); }
    return tell({ t: "stopall" });
  }
  if (k.kind === "sampclear") {
    if (Date.now() < armedUntil) return arm(0);
    arm(8000);
    setTimeout(() => paint(k), 8050);
    return;
  }
  if (Date.now() < armedUntil) { arm(0); return void clear(k); }
  if (recKey) {
    const same = recKey === k;
    stopRecording();
    if (same) return;
  }
  if (k.phase === "saving" || k.phase === "opening") return;
  if (k.phase !== "ready") {
    record(k);
    k.held = k.s.sRecHold === true && !inMulti; // let go to stop, like a GoXLR pad
    return;
  }
  const mode = modeOf(k);
  if ((mode === "toggle" || mode === "fade") && k.playing) return halt(k, false, mode === "fade");
  play(k);
  // Multi Actions press and let go at once, so Hold would cut it off.
  k.held = mode.startsWith("hold") && !inMulti;
}
export function sampUp(id: string) {
  const k = keys.get(id);
  if (!k?.held) return;
  k.held = false;
  if (recKey === k) return stopRecording();
  halt(k, false, modeOf(k) === "holdfade");
}
// The settings panel. Returns false for anything that isn't the sampler's.
export async function sampPanel(id: string, p: { event?: string; preset?: string; set?: Settings }): Promise<boolean> {
  const k = keys.get(id);
  const push = (m: JsonObject) => streamDeck.ui.sendToPropertyInspector(m);
  if (p.event === "sampmics" || p.event === "sampouts") {
    const d = await listDevices();
    const list = p.event === "sampmics" ? d.mics : d.outs;
    await push({ event: p.event, items: [{ value: "", label: p.event === "sampmics" ? "Automatic" : "Automatic (SFX in Wave Link)" }, ...list.map((l) => ({ value: l, label: l }))] });
    return true;
  }
  if (!p.event?.startsWith("samp")) return false;
  if (!k) return true;
  if (p.event === "samppreset" && PRESETS[p.preset ?? ""]) await patch(k, { ...FX_DEFAULT, ...PRESETS[p.preset ?? ""] });
  if (p.event === "sampset" && p.set) await patch(k, p.set);
  if (p.event === "sampclear") await clear(k);
  if (p.event === "sampundo" && k.s.sLast && !k.file) {
    const [first, ...rest] = String(k.s.sLast).split(",");
    k.s = { ...k.s, sampleId: first, sMore: rest.join(",") };
    use(k, first);
    if (k.file) { for (const f of files(k)) tell({ t: "load", file: wav(f) }); k.note = ""; await patch(k, { sLast: "" }); }
    else note(k, "It's gone");
  }
  if (k.playing && p.event !== "sampclear") tell({ t: "tune", k: id, fx: fxOf(k.s), loop: !!k.s.sLoop });
  paint(k);
  await push({ event: "sampstate", settings: k.s });
  return true;
}
tidyBin();

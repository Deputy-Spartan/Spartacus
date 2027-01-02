// Plays samples with effects for the Sampler key. Same sound engine as the test
// page. Runs as its own small process, so drawing keys can never make it stutter.
// It only opens a sound output: no mic, screen or keyboard.
import { mediaDevices, AudioBuffer, AudioContext } from "node-web-audio-api";
import { readFileSync } from "node:fs";
import { cleanLabel, even, readWav, toMono, writeWav } from "./wav.mjs";

const send = (m) => process.connected && process.send(m);
process.on("disconnect", () => process.exit(0));

const keys = new Map(); // key id -> { src, chain, n, idle }
const files = new Map(); // wav file -> { buf, rev }
let ctx = null, out = null, ir = null, want = "", fallback = false, seen = -1;

// ---- where the sound goes ----
const outputs = async () => (await mediaDevices.enumerateDevices()).filter((d) => d.kind === "audiooutput");
async function open() {
  const list = await outputs();
  // Nothing picked: Wave Link's SFX channel if it's there, or else the Windows default.
  const dev = list.find((d) => (want ? cleanLabel(d.label) === want : /^SFX \(Elgato/.test(d.label)));
  fallback = !dev;
  const old = ctx;
  for (const k of keys.values()) { k.src = null; k.chain = null; }
  ctx = new AudioContext({ latencyHint: "interactive", ...(dev ? { sinkId: dev.deviceId } : {}) });
  out = ctx.createDynamicsCompressor();
  out.threshold.value = -6; out.ratio.value = 12; out.attack.value = 0.002;
  out.connect(ctx.destination);
  const n = Math.round(ctx.sampleRate * 2.6);
  ir = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let x = 0; x < n; x++) d[x] = (Math.random() * 2 - 1) * (1 - x / n) ** 3; }
  await ctx.resume();
  seen = -1;
  old?.close().catch(() => {});
  send({ t: "out", label: dev ? cleanLabel(dev.label) : "Windows default", missing: !!want && !dev });
}
let opening = null;
const reopen = () => (opening ??= open().catch((e) => send({ t: "error", why: e.message })).finally(() => (opening = null)));
// If the output died (Wave Link restarted, headset unplugged) its clock stops: open it again.
setInterval(async () => {
  if (opening) return;
  if (!ctx || ctx.currentTime === seen) return void reopen();
  seen = ctx.currentTime;
  if (fallback && (await outputs()).some((d) => (want ? cleanLabel(d.label) === want : /^SFX \(Elgato/.test(d.label)))) reopen();
}, 4000);

// ---- effects ----
const curve = (a) => { const n = 1024, c = new Float32Array(n), g = 1 + a * 0.3; for (let x = 0; x < n; x++) c[x] = Math.tanh(((x / (n - 1)) * 2 - 1) * g) / Math.tanh(g); return c; };
const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
function build(fx) {
  const c = { in: gain(), sh: ctx.createWaveShaper(), hp: ctx.createBiquadFilter(), lp: ctx.createBiquadFilter(), dry: gain(), ring: gain(0), osc: ctx.createOscillator(), rg: gain(0), mix: gain(), dl: ctx.createDelay(1), fb: gain(0), ew: gain(0), cv: ctx.createConvolver(), rw: gain(0), vol: gain(), dist: -1 };
  c.hp.type = "highpass"; c.lp.type = "lowpass"; c.dl.delayTime.value = 0.27; c.cv.buffer = ir; c.osc.frequency.value = 55;
  c.in.connect(c.sh); c.sh.connect(c.hp); c.hp.connect(c.lp);
  c.lp.connect(c.dry); c.dry.connect(c.mix);
  c.lp.connect(c.ring); c.ring.connect(c.rg); c.rg.connect(c.mix); c.osc.connect(c.ring.gain); c.osc.start();
  c.mix.connect(c.vol); c.mix.connect(c.dl); c.dl.connect(c.fb); c.fb.connect(c.dl); c.dl.connect(c.ew); c.ew.connect(c.vol);
  c.mix.connect(c.cv); c.ew.connect(c.cv); c.cv.connect(c.rw); c.rw.connect(c.vol); c.vol.connect(out);
  tune(c, fx, true);
  return c;
}
function tune(c, f, now) {
  const s = (p, v) => (now ? (p.value = v) : p.setTargetAtTime(v, ctx.currentTime, 0.015));
  if (c.dist !== f.dist) {
    c.dist = f.dist;
    // A shaper's curve can only be set once here, so a new amount gets a new shaper.
    const sh = ctx.createWaveShaper();
    if (f.dist) sh.curve = curve(f.dist);
    c.in.disconnect(); c.sh.disconnect(); c.in.connect(sh); sh.connect(c.hp); c.sh = sh;
  }
  s(c.hp.frequency, f.radio ? 550 : 10); s(c.lp.frequency, f.radio ? 2600 : 20000);
  s(c.dry.gain, f.robot ? 0.15 : 1); s(c.rg.gain, f.robot ? 1.5 : 0);
  s(c.fb.gain, f.echo ? 0.2 + f.echo * 0.0045 : 0); s(c.ew.gain, f.echo * 0.008); s(c.rw.gain, f.rev * 0.014);
  s(c.mix.gain, (1 + f.dist * 0.3) ** -0.6); s(c.vol.gain, f.vol / 100);
}
function halt(k, fade) {
  const s = k.src;
  if (!s) return;
  k.src = null;
  s.env.gain.setTargetAtTime(0, ctx.currentTime, fade ? 0.28 : 0.004);
  s.node.stop(ctx.currentTime + (fade ? 1.6 : 0.03));
}
// Throws the effects away with a tiny fade, so nothing keeps ringing.
function drop(k) {
  const c = k.chain;
  if (!c) return;
  k.chain = null;
  c.vol.gain.cancelScheduledValues(ctx.currentTime);
  c.vol.gain.setTargetAtTime(0, ctx.currentTime, 0.006);
  setTimeout(() => { try { c.osc.stop(); c.fb.disconnect(); c.vol.disconnect(); } catch { /* output was reopened */ } }, 60);
}
function load(file) {
  let f = files.get(file);
  if (!f) {
    const { data, rate } = readWav(file);
    const mk = (d) => { const b = new AudioBuffer({ length: d.length, sampleRate: rate, numberOfChannels: 1 }); b.copyToChannel(d, 0); return b; };
    files.set(file, (f = { buf: mk(data), rev: null, mk, data }));
  }
  return f;
}
function play(m) {
  if (!ctx) return;
  let k = keys.get(m.k);
  if (!k) keys.set(m.k, (k = { src: null, chain: null, idle: null }));
  clearTimeout(k.idle);
  halt(k);
  if (!m.fx.ring) drop(k);
  k.chain ??= build(m.fx);
  tune(k.chain, m.fx, false);
  const f = load(m.file);
  if (m.fx.back) f.rev ??= f.mk(f.data.slice().reverse());
  const node = ctx.createBufferSource(), env = ctx.createGain(), me = { node, env };
  node.buffer = m.fx.back ? f.rev : f.buf;
  node.loop = !!m.loop;
  node.playbackRate.value = 2 ** (m.fx.pitch / 12);
  node.connect(env); env.connect(k.chain.in);
  node.onended = () => {
    env.disconnect();
    if (k.src !== me) return;
    k.src = null;
    send({ t: "end", k: m.k, n: m.n });
    rest(k);
  };
  // Only the part between the start and end sliders is played.
  const len = f.buf.duration, a = (len * (m.a ?? 0)) / 100, z = Math.max(a + 0.03, (len * (m.z ?? 100)) / 100), from = m.fx.back ? len - z : a;
  if (m.loop) { node.loopStart = from; node.loopEnd = from + z - a; node.start(0, from); }
  else node.start(0, from, z - a);
  k.src = me;
}
// The censor beep, for the Bleep key while Voice is off.
let tone = null;
function censor(v) {
  if (tone) { const { o, g } = tone; tone = null; g.gain.setTargetAtTime(0, ctx.currentTime, 0.004); o.stop(ctx.currentTime + 0.05); }
  if (!v || !ctx) return;
  const o = ctx.createOscillator(), g = gain(0);
  o.frequency.value = 1000; o.connect(g); g.connect(out); g.gain.setTargetAtTime(v, ctx.currentTime, 0.003); o.start();
  tone = { o, g };
}
// Effects are freed once they've been quiet a while.
const rest = (k) => { clearTimeout(k.idle); k.idle = setTimeout(() => !k.src && drop(k), 15000); };

process.on("message", async (m) => {
  try {
    const k = keys.get(m.k);
    if (m.t === "play") play(m);
    if (m.t === "stop" && k) { halt(k, m.fade); if (m.hard) drop(k); rest(k); }
    if (m.t === "beep") censor(m.v);
    if (m.t === "stopall") for (const x of keys.values()) { halt(x); drop(x); }
    if (m.t === "tune" && k?.chain) { tune(k.chain, m.fx, false); if (k.src) { k.src.node.loop = !!m.loop; k.src.node.playbackRate.value = 2 ** (m.fx.pitch / 12); } }
    if (m.t === "load") load(m.file);
    if (m.t === "forget") files.delete(m.file);
    if (m.t === "out" && (m.label !== want || !ctx)) { want = m.label; await reopen(); }
    if (m.t === "devs") {
      const all = await mediaDevices.enumerateDevices(), of = (kind) => [...new Set(all.filter((d) => d.kind === kind).map((d) => cleanLabel(d.label)))];
      send({ t: "devs", mics: of("audioinput"), outs: of("audiooutput") });
    }
    if (m.t === "import") {
      const raw = readFileSync(m.from);
      const b = await ctx.decodeAudioData(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
      if (b.duration > 60) throw new Error("Longer than 60s");
      writeWav(m.file, m.even ? even(toMono(b)) : toMono(b), b.sampleRate);
      send({ t: "imported", k: m.k, ok: true });
    }
  } catch (e) {
    if (m.t === "import") send({ t: "imported", k: m.k, ok: false, why: e.message });
    else send({ t: "error", k: m.k, n: m.n, why: e.message });
  }
});
send({ t: "ready" });

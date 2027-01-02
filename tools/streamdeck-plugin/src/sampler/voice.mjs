// Live voice for the GoXLR-style keys: takes the mic, changes the voice, and plays
// the result into one sound output (a spare Wave Link channel). Its own process,
// only running while Voice is switched on. If it or Stream Deck stops, the normal
// mic is switched back on in Wave Link (see "undo").
import { mediaDevices, AudioContext, AudioWorkletNode } from "node-web-audio-api";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanLabel, even, mend, trimQuiet, writeWav } from "./wav.mjs";

const send = (m) => process.connected && process.send(m);
let undo = null; // { port, calls } that put Wave Link back as it was
let leaving = false;
async function leave(code) {
  if (leaving) return;
  leaving = true;
  setTimeout(() => process.exit(code), 1500);
  if (undo?.calls.length)
    await new Promise((done) => {
      const ws = new WebSocket(`ws://127.0.0.1:${undo.port}`, { headers: { origin: "streamdeck://" } });
      ws.onopen = () => {
        undo.calls.forEach((params, id) => ws.send(JSON.stringify({ jsonrpc: "2.0", method: "setChannel", params, id })));
        setTimeout(done, 200);
      };
      ws.onerror = done;
    });
  process.exit(code);
}
process.on("disconnect", () => leave(0));
process.on("uncaughtException", (e) => { send({ t: "dead", why: e.message }); leave(1); });

let ctx, N, P = null, rec = null, seen = -1, peak = 0;
const gain = (v = 1) => { const g = ctx.createGain(); g.gain.value = v; return g; };
const filter = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q) b.Q.value = q; return b; };
const chain = (...n) => { for (let i = 1; i < n.length; i++) n[i - 1].connect(n[i]); return n.at(-1); };

async function start(o) {
  const all = await mediaDevices.enumerateDevices();
  const mics = all.filter((d) => d.kind === "audioinput");
  const mic = mics.find((d) => cleanLabel(d.label) === o.mic) ?? (o.mic ? null : mics.find((d) => /^(Mic In|Wave:|Microphone) .*Elgato (XLR|Wave)/i.test(d.label)));
  if (o.mic && !mic) throw new Error("mic missing");
  const out = all.find((d) => d.kind === "audiooutput" && cleanLabel(d.label) === o.out);
  if (!out) throw new Error("output missing");
  ctx = new AudioContext({ latencyHint: "interactive", sinkId: out.deviceId });
  await ctx.resume();
  // Handed over as text: the library can't open a Windows path itself.
  await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([readFileSync(join(import.meta.dirname, "voice-fx.mjs"))])));
  const stream = await mediaDevices.getUserMedia({ audio: mic ? { deviceId: mic.deviceId } : true });
  N = {
    stream, src: ctx.createMediaStreamSource(stream), boost: gain(), voice: new AudioWorkletNode(ctx, "voice", { channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1] }), cut: gain(),
    eq: [31, 63, 125, 250, 500, 1e3, 2e3, 4e3, 8e3, 16e3].map((f) => filter("peaking", f, 1.1)), comp: ctx.createDynamicsCompressor(),
    hp: filter("highpass", 10), lp: filter("lowpass", 20000), pk: filter("peaking", 1800, 1), sh: ctx.createWaveShaper(), mg: gain(), rw: gain(0), cv: null,
    dl: ctx.createDelay(1), dr: ctx.createDelay(1), fl: gain(0), fr: gain(0), xl: gain(0), xr: gain(0), pl: ctx.createStereoPanner(), pr: ctx.createStereoPanner(), ew: gain(0),
    vo: gain(), lim: ctx.createDynamicsCompressor(), osc: ctx.createOscillator(), bl: gain(0), tap: ctx.createScriptProcessor(1024, 1, 1), none: gain(0), drive: 0, style: -1,
  };
  N.pl.pan.value = -0.7; N.pr.pan.value = 0.7;
  N.lim.threshold.value = -4; N.lim.ratio.value = 14; N.lim.attack.value = 0.002;
  chain(N.src, N.boost, N.voice, N.cut, ...N.eq, N.comp, N.hp, N.lp, N.pk, N.sh, N.mg, N.vo, N.lim, ctx.destination);
  N.rw.connect(N.vo);
  N.mg.connect(N.dl); N.mg.connect(N.dr);
  chain(N.dl, N.fl, N.dl); chain(N.dr, N.fr, N.dr); chain(N.dl, N.xl, N.dr); chain(N.dr, N.xr, N.dl);
  chain(N.dl, N.pl, N.ew); chain(N.dr, N.pr, N.ew); N.ew.connect(N.vo);
  N.osc.frequency.value = 1000; chain(N.osc, N.bl, N.lim); N.osc.start();
  // The level for the key, and recordings for the Sampler (with the effects on).
  N.meter = ctx.createScriptProcessor(1024, 1, 1);
  N.meter.onaudioprocess = (e) => { for (const v of e.inputBuffer.getChannelData(0)) { const a = Math.abs(v); if (a > peak) peak = a; } };
  N.tap.onaudioprocess = (e) => {
    if (!rec) return;
    rec.parts.push(Float32Array.from(e.inputBuffer.getChannelData(0)));
    rec.n += 1024;
    if (rec.n >= ctx.sampleRate * 60) stopRec();
  };
  chain(N.boost, N.meter, N.none, ctx.destination);
  chain(N.vo, N.tap, N.none);
  if (P) tune(true);
  send({ t: "on", mic: mic ? cleanLabel(mic.label) : "Windows default", delay: ctx.baseLatency + ctx.outputLatency });
}

const irs = {};
function room(s) {
  if (irs[s]) return irs[s];
  const [len, dark] = [[1, 0.35], [3.2, 0.85], [1.5, 0.5], [1.9, 0.1], [2.8, 0.6], [4.5, 0.45]][s], n = Math.round(ctx.sampleRate * len), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let l = 0; for (let x = 0; x < n; x++) { l += (Math.random() * 2 - 1 - l) * (1 - dark * 0.9); d[x] = l * (1 - x / n) ** 3.5; } }
  return (irs[s] = b);
}
const curve = (a) => { const c = new Float32Array(1025); for (let x = 0; x < 1025; x++) c[x] = Math.tanh((x / 512 - 1) * a) / Math.tanh(a); return c; };
const MEGA = [[450, 3800, 9, 5], [600, 2700, 4, 8], [380, 3200, 2, 3], [120, 7000, 14, 2], [900, 5200, 26, 6], [90, 4500, 6, 1]];
const ECHO = [[0.46, 0.46], [0.23, 0.23], [0.307, 0.307], [0.27, 0.27], [0.11, 0.11], [0.17, 0.29]];
function tune(now) {
  const s = (p, v) => (now ? (p.value = v) : p.setTargetAtTime(v, ctx.currentTime, 0.012));
  N.voice.port.postMessage({ pitch: P.pitch, gender: P.gender, robot: P.robot ? [82, 115, 165][P.bs] : 0, hard: P.hard ? [0.45, 0.75, 1][P.hs] : 0, gate: P.gate, ess: P.ess });
  const m = P.mega ? MEGA[P.ms] : [10, 20000, 0, 0];
  s(N.hp.frequency, m[0]); s(N.lp.frequency, m[1]); s(N.pk.gain, m[3]); s(N.mg.gain, m[2] ? (1 + m[2] * 0.3) ** -0.55 : 1);
  if (N.drive !== m[2]) {
    // A shaper's curve can only be set once here, so a new style gets a new shaper.
    const sh = ctx.createWaveShaper();
    if (m[2]) sh.curve = curve(m[2]);
    N.pk.disconnect(); N.sh.disconnect(); chain(N.pk, sh, N.mg); N.sh = sh; N.drive = m[2];
  }
  if (P.rev && N.style !== P.rs) {
    const cv = ctx.createConvolver();
    cv.buffer = room(P.rs);
    if (N.cv) { N.mg.disconnect(N.cv); N.cv.disconnect(); }
    chain(N.mg, cv, N.rw); N.cv = cv; N.style = P.rs;
  }
  s(N.rw.gain, P.rev * [0.017, 0.016, 0.016, 0.009, 0.015, 0.017][P.rs]);
  const fb = P.echo ? (P.es === 4 ? 0 : 0.18 + P.echo * 0.0045) : 0, pp = P.es === 3;
  s(N.dl.delayTime, ECHO[P.es][0]); s(N.dr.delayTime, ECHO[P.es][1]);
  s(N.fl.gain, pp ? 0 : fb); s(N.fr.gain, pp ? 0 : fb); s(N.xl.gain, pp && fb ? fb + 0.15 : 0); s(N.xr.gain, pp ? fb : 0); s(N.ew.gain, P.echo * 0.009);
  P.eq.forEach((g, i) => s(N.eq[i].gain, g));
  s(N.comp.threshold, P.comp ? -10 - P.comp * 0.3 : 0); s(N.comp.ratio, P.comp ? 2 + P.comp * 0.06 : 1);
  s(N.boost.gain, 10 ** (P.boost / 20)); s(N.cut.gain, P.cut || P.bleep ? 0 : 1); s(N.bl.gain, P.bleep ? P.bleepVol / 300 : 0);
}

function stopRec() {
  const r = rec;
  rec = null;
  if (!r) return;
  let all = new Float32Array(r.n), at = 0, top = 0;
  for (const p of r.parts) { all.set(p, at); at += p.length; }
  all = mend(all);
  for (const v of all) top = Math.max(top, Math.abs(v));
  if (all.length < ctx.sampleRate * 0.1) return send({ t: "failed", why: "too short" });
  if (top < 0.004) return send({ t: "failed", why: "quiet" });
  if (r.trim) all = trimQuiet(all, ctx.sampleRate, top);
  writeWav(r.file, r.even ? even(all) : all, ctx.sampleRate);
  send({ t: "saved" });
}

process.on("message", (m) => {
  if (m.t === "start") start(m).catch((e) => { send({ t: "dead", why: e.message }); leave(1); });
  if (m.t === "set") { P = m.p; if (N) tune(false); }
  if (m.t === "undo") undo = m.undo;
  if (m.t === "rec") { rec = { ...m, parts: [], n: 0 }; send({ t: "live" }); }
  if (m.t === "stop") setTimeout(stopRec, 60);
  if (m.t === "cancel") rec = null;
  if (m.t === "bye") leave(0);
});
setInterval(() => {
  if (!N) return;
  send({ t: "level", peak });
  peak = 0;
}, 500);
// The output or its clock died (Wave Link restarted): end, and get started again.
setInterval(() => {
  if (!N) return;
  if (ctx.currentTime === seen) { send({ t: "dead", why: "sound stopped" }); leave(1); }
  seen = ctx.currentTime;
}, 2000);
send({ t: "ready" });

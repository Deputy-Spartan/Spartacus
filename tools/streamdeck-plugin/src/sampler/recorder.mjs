// Records the microphone for the Sampler key, once. It is started ahead of time
// and waits WITHOUT opening the mic, so a press records right away. It closes
// after each recording, which is what guarantees the mic is let go.
import { mediaDevices, AudioContext } from "node-web-audio-api";
import { cleanLabel, even, mend, trimQuiet, writeWav } from "./wav.mjs";

const MAX_SECONDS = 60;
const send = (m) => process.connected && process.send(m);
const leave = () => setTimeout(() => process.exit(0), 50);
process.on("disconnect", () => process.exit(0));
process.on("uncaughtException", (e) => { send({ t: "failed", why: e.message }); leave(); });

let parts = [], rate = 48000, live = false, opts = null, ended = false, keep = [];
// Tied to the real sound output for its steady clock, but it plays only silence:
// with no output at all, recordings got a click about once a minute.
let ctx;
try {
  ctx = new AudioContext({ latencyHint: "playback" });
  await ctx.resume();
} catch {
  ctx = new AudioContext({ sinkId: { type: "none" } }); // no speakers on this PC
  await ctx.resume();
}
rate = ctx.sampleRate;

async function start(o) {
  opts = o;
  const mics = (await mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput");
  // No mic picked: an Elgato mic if there is one, or else the Windows default.
  const mic = mics.find((d) => cleanLabel(d.label) === o.mic) ?? (o.mic ? null : mics.find((d) => /^(Mic In|Wave:|Microphone) .*Elgato (XLR|Wave)/i.test(d.label)));
  if (o.mic && !mic) throw new Error("mic missing");
  const stream = await mediaDevices.getUserMedia({ audio: mic ? { deviceId: mic.deviceId } : true });
  const opened = performance.now(), src = ctx.createMediaStreamSource(stream), tap = ctx.createScriptProcessor(1024, 1, 1);
  let n = 0;
  tap.onaudioprocess = (e) => {
    if (ended) return;
    const d = e.inputBuffer.getChannelData(0);
    // The first moments after opening are empty. A muted mic stays empty, so don't wait forever.
    if (!live) {
      if (!d.some((v) => v !== 0) && performance.now() - opened < 400) return;
      live = true;
      send({ t: "live" });
    }
    parts.push(Float32Array.from(d));
    n += d.length;
    if (n >= rate * MAX_SECONDS) stop();
  };
  src.connect(tap);
  const silent = ctx.createGain();
  silent.gain.value = 0;
  tap.connect(silent);
  silent.connect(ctx.destination);
  keep = [stream, src, tap, silent]; // not cleaned up while recording
}

function stop() {
  if (ended) return;
  ended = true;
  let all = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0, peak = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  all = mend(all);
  for (const v of all) peak = Math.max(peak, Math.abs(v));
  if (all.length < rate * 0.1) send({ t: "failed", why: "too short" });
  else if (peak < 0.004) send({ t: "failed", why: "quiet" });
  else {
    if (opts.trim) all = trimQuiet(all, rate, peak);
    writeWav(opts.file, opts.even ? even(all) : all, rate);
    send({ t: "saved" });
  }
  keep = [];
  leave();
}

process.on("message", (m) => {
  if (m.t === "start") start(m).catch((e) => { send({ t: "failed", why: e.message }); leave(); });
  if (m.t === "stop") setTimeout(stop, 60); // the last bit of the last word
  if (m.t === "cancel") { ended = true; leave(); }
});
send({ t: "ready" });

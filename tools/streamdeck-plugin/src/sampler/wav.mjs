// Small WAV reader and writer shared by the sampler's two sound helpers.
// Samples are saved as normal mono 16-bit WAV files, so they open anywhere.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export function writeWav(file, data, rate) {
  const b = Buffer.alloc(44 + data.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + data.length * 2, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(data.length * 2, 40);
  for (let i = 0; i < data.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, data[i])) * 32767), 44 + i * 2);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.tmp`, b); // never leaves a half-written sample
  renameSync(`${file}.tmp`, file);
}

export function readWav(file) {
  const b = readFileSync(file);
  const rate = b.readUInt32LE(24), n = Math.max(1, (b.length - 44) >> 1), data = new Float32Array(n);
  for (let i = 0; i < n && 45 + i * 2 < b.length; i++) data[i] = b.readInt16LE(44 + i * 2) / 32768;
  return { data, rate };
}

// Twelve bar heights for the key's sound wave picture.
export function peaksOf(data, n = 12) {
  const size = Math.max(1, Math.floor(data.length / n)), out = [];
  for (let j = 0; j < n; j++) {
    let p = 0;
    for (let x = j * size; x < (j + 1) * size && x < data.length; x++) p = Math.max(p, Math.abs(data[x]));
    out.push(p);
  }
  const top = Math.max(0.001, ...out);
  return out.map((p) => Math.round((p / top) * 100) / 100);
}

export function toMono(buffer) {
  const out = buffer.getChannelData(0).slice(), n = buffer.numberOfChannels;
  for (let c = 1; c < n; c++) { const d = buffer.getChannelData(c); for (let x = 0; x < out.length; x++) out[x] += d[x]; }
  if (n > 1) for (let x = 0; x < out.length; x++) out[x] /= n;
  return out;
}

// Cuts the silence off both ends, keeping a little so words aren't clipped.
export function trimQuiet(d, rate, peak) {
  const lim = Math.max(0.004, peak * 0.05);
  let a = 0, z = d.length - 1;
  while (a < z && Math.abs(d[a]) < lim) a++;
  while (z > a && Math.abs(d[z]) < lim) z--;
  return d.slice(Math.max(0, a - Math.round(rate * 0.03)), Math.min(d.length, z + Math.round(rate * 0.15)));
}

// "Mic In (Elgato XLR Dock) [Microphone] via USB" -> "Mic In (Elgato XLR Dock)"
export const cleanLabel = (t) => String(t).replace(/ via [^()]*$/, "").replace(/ \[[^\]]*\]$/, "").trim();

// When the mic starts up, the sound system sometimes slips a short block of pure
// silence (128 samples, or a few of those) in between two pieces that belong together, which is heard as a click.
// Nothing is missing, so taking the block out joins them again. Only blocks that
// cut straight into sound count: pauses and a muted mic are left alone.
export function mend(d) {
  const out = new Float32Array(d.length), near = (i, step) => Math.max(Math.abs(d[i] ?? 0), Math.abs(d[i + step] ?? 0), Math.abs(d[i + 2 * step] ?? 0));
  let n = 0;
  for (let i = 0; i < d.length; ) {
    if (d[i] !== 0) { out[n++] = d[i++]; continue; }
    let z = i;
    while (z < d.length && d[z] === 0) z++;
    const gap = z - i, cut = gap >= 128 && gap <= 2100 && gap % 128 <= 2 && i > 0 && z < d.length && near(i - 1, -1) > 1e-4 && near(z, 1) > 1e-4;
    if (!cut) n += gap; // already zeros
    i = z;
  }
  return out.slice(0, n);
}

// Brings every sample to the same loudness, so none of them jumps out.
export function even(d) {
  let sum = 0, n = 0, top = 0;
  for (const v of d) { const a = Math.abs(v); if (a > top) top = a; if (a > 0.01) { sum += v * v; n++; } }
  if (!n) return d;
  const g = Math.min(0.13 / Math.sqrt(sum / n), 0.95 / top, 12);
  return d.map((v) => v * g);
}
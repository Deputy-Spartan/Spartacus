// Talks to Elgato Wave Link on this PC, the same way Elgato's own Stream Deck
// plugin does, so keys can mute channels and change volumes. Only connects while
// a key that needs it exists.
import WebSocket from "ws";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface WlMix { id: string; name: string; level: number; isMuted: boolean }
export interface WlChannel { id: string; name: string; type: string; level: number; isMuted: boolean; mixes: Array<{ id: string; level: number; isMuted: boolean }> }
interface WlInput { id: string; name: string; inputs: Array<{ id: string; isMuted: boolean }> }
interface Msg { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown> }

export const wl = {
  ready: false,
  port: 0,
  channels: [] as WlChannel[],
  mixes: [] as WlMix[],
  inputs: [] as WlInput[],
  personal: "", // the mix you hear in your headphones
  onChange: () => {},
  channel: (name: string) => wl.channels.find((c) => c.name === name),
  setChannel(c: WlChannel, p: { level?: number; isMuted?: boolean; mixes?: Array<{ id: string; isMuted?: boolean; level?: number }> }) {
    merge(c, p);
    void call("setChannel", { id: c.id, ...p });
  },
  setMix(m: WlMix, p: { level?: number; isMuted?: boolean }) {
    Object.assign(m, p);
    void call("setMix", { id: m.id, ...p });
  },
  muteInput(d: WlInput, isMuted: boolean) {
    for (const i of d.inputs) i.isMuted = isMuted;
    void call("setInputDevice", { id: d.id, inputs: d.inputs.map((i) => ({ id: i.id, isMuted })) });
  },
  start() {
    wanted = true;
    if (!sock) connect();
  },
};

let sock: WebSocket | null = null;
let wanted = false;
let nextId = 0;
let scan = 0;
const waiting = new Map<number, (r: Record<string, unknown> | null) => void>();

function call(method: string, params?: object): Promise<Record<string, unknown> | null> {
  return new Promise((done) => {
    if (!sock || sock.readyState !== WebSocket.OPEN) return done(null);
    const id = ++nextId;
    waiting.set(id, done);
    setTimeout(() => waiting.delete(id) && done(null), 3000);
    sock.send(JSON.stringify({ jsonrpc: "2.0", method, ...(params ? { params } : {}), id }));
  });
}
function merge(c: WlChannel, p: { mixes?: Array<{ id: string; isMuted?: boolean; level?: number }> }) {
  const { mixes, ...rest } = p;
  Object.assign(c, rest);
  for (const m of mixes ?? []) {
    const old = c.mixes.find((x) => x.id === m.id);
    if (old) Object.assign(old, m);
    else c.mixes.push({ level: 1, isMuted: false, ...m });
  }
}
// Wave Link writes the port it picked into a file. Older ones use 1884 to 1893.
function findPort() {
  try {
    const p = JSON.parse(readFileSync(join(process.env.LOCALAPPDATA ?? "", "Packages/Elgato.WaveLink_g54w8ztgkx496/LocalState/ws-info.json"), "utf8")).port;
    if (typeof p === "number" && p > 0) return p;
  } catch {
    /* not there: look through the usual ports */
  }
  return 1884 + (scan++ % 10);
}
function connect() {
  const port = findPort();
  const ws = new WebSocket(`ws://127.0.0.1:${port}`, { origin: "streamdeck://", handshakeTimeout: 2000 });
  sock = ws;
  ws.on("open", () => void load(ws, port));
  ws.on("message", (raw) => {
    let m: Msg;
    try { m = JSON.parse(String(raw)) as Msg; } catch { return; }
    if (m.id !== undefined && waiting.has(m.id)) {
      const done = waiting.get(m.id);
      waiting.delete(m.id);
      return done?.(m.result ?? null);
    }
    const p = m.params as unknown as WlChannel & WlInput;
    if (m.method === "channelChanged") { const c = wl.channels.find((x) => x.id === p.id); if (c) merge(c, p); wl.onChange(); }
    else if (m.method === "mixChanged") { const x = wl.mixes.find((y) => y.id === p.id); if (x) Object.assign(x, p); wl.onChange(); }
    else if (m.method === "inputDeviceChanged") {
      const d = wl.inputs.find((x) => x.id === p.id);
      for (const i of p.inputs ?? []) { const old = d?.inputs.find((x) => x.id === i.id); if (old) Object.assign(old, i); }
      wl.onChange();
    } else if (/^(channels|mixes|inputDevices|outputDevices|outputDevice)Changed$/.test(m.method ?? "")) void load(ws, port);
  });
  ws.on("error", () => {});
  ws.on("close", () => {
    sock = null;
    const was = wl.ready;
    wl.ready = false;
    if (was) wl.onChange();
    if (wanted) setTimeout(() => !sock && connect(), 4000);
  });
}
async function load(ws: WebSocket, port: number) {
  const info = await call("getApplicationInfo");
  if (info?.appID !== "EWL") return ws.close();
  const [c, m, i, o] = await Promise.all([call("getChannels"), call("getMixes"), call("getInputDevices"), call("getOutputDevices")]);
  if (!c || !m) return ws.close();
  wl.port = port;
  // Only what's used is kept (the lists carry big pictures).
  wl.channels = (c.channels as WlChannel[]).map(({ id, name, type, level, isMuted, mixes }) => ({ id, name, type, level, isMuted, mixes: mixes ?? [] }));
  wl.mixes = (m.mixes as WlMix[]).map(({ id, name, level, isMuted }) => ({ id, name, level, isMuted }));
  wl.inputs = ((i?.inputDevices ?? []) as WlInput[]).map((d) => ({ id: d.id, name: d.name, inputs: (d.inputs ?? []).map((x) => ({ id: x.id, isMuted: x.isMuted })) }));
  const main = (o?.mainOutput as { outputDeviceId?: string } | undefined)?.outputDeviceId;
  const outs = (o?.outputDevices ?? []) as Array<{ id: string; outputs: Array<{ mixId?: string }> }>;
  wl.personal = outs.find((d) => d.id === main)?.outputs[0]?.mixId || (wl.mixes.find((x) => /personal|monitor/i.test(x.name))?.id ?? "");
  wl.ready = true;
  wl.onChange();
}

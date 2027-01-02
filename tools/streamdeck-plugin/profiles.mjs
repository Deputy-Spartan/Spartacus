// Makes the two GoXLR profiles (Stream Deck XL and Stream Deck +) from the action
// list: a .streamDeckProfile is a zip with the keys' places and settings.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { deflateRawSync, crc32 } from "node:zlib";

const uuid = (seed) => { const h = createHash("sha256").update(seed).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
// Stream Deck names a page's folder with its id in base 32, without the letter U.
export function folder(id) {
  const A = "0123456789ABCDEFGHIJKLMNOPQRSTVW";
  const bits = [...Buffer.from(id.replaceAll("-", ""), "hex")].map((b) => b.toString(2).padStart(8, "0")).join("").padEnd(130, "0");
  return `${bits.match(/.{5}/g).map((b) => A[parseInt(b, 2)]).join("")}Z`;
}
function zip(files) {
  const parts = [], list = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text), data = deflateRawSync(raw), h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(8, 8); h.writeUInt16LE(0x5c21, 12); h.writeUInt32LE(crc32(raw), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(at, 42);
    parts.push(h, n, data); list.push(c, n);
    at += 30 + n.length + data.length;
  }
  const dir = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

const pad = (n) => ["sampler", { sPad: n, sBanks: true, sRecHold: true, sMode: "hold" }];
const mute = (vChan, vTo) => ["vmute", { vChan, vTo }];
const pre = (n) => ["vpreset", { vSlot: String(n) }], bank = (b) => ["vbank", { vBank: b }];
const dial = (vChan, n) => ["vdial", { vChan, vKnob: String(n) }];
const XL = [
  [pre(1), pre(2), pre(3), ["vmega"], ["vrobot"], bank("A"), bank("B"), bank("C")],
  [pre(4), pre(5), pre(6), ["vhard"], ["vfx"], pad(1), pad(2), ["sampclear"]],
  [["vpower"], ["vhear"], ["vdials"], null, null, pad(3), pad(4), ["sampstop"]],
  [mute("@mic", ""), mute("Voice chat", ""), mute("Music", ""), mute("Game", ""), ["vbleep"], ["vcough"], null, null],
];
const PLUS = [[["vpower"], ["vfx"], ["vhear"], ["vdials"]], [["vbleep"], ["vcough"], ["vmega"], ["vrobot"]]];
const DIALS = [[dial("@mic", 0), dial("Voice chat", 1), dial("Music", 2), dial("Game", 3)]];

export function makeProfiles(out, actions, plugin, version) {
  const grid = (rows) => Object.fromEntries(rows.flatMap((row, y) => row.flatMap((a, x) => {
    if (!a) return [];
    const [id, settings = {}] = a, d = actions.find((q) => q.id === id);
    if (!d) throw new Error(`The profile uses an action that doesn't exist: ${id}`);
    return [[`${x},${y}`, { ActionID: uuid(`${id}${x}${y}${rows.length}`), LinkedTitle: true, Name: d.name, Plugin: { Name: "Spartacus", UUID: plugin, Version: version }, Resources: null, Settings: settings, State: 0, States: [{ ShowTitle: false, Title: "" }], UUID: `${plugin}.${id}` }]];
  })));
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [file, name, model, controllers] of [
    ["Spartacus-GoXLR-XL", "GoXLR", "20GAT9902", [{ Actions: grid(XL), Type: "Keypad" }]],
    ["Spartacus-GoXLR-Plus", "GoXLR +", "20GBD9901", [{ Actions: grid(PLUS), Type: "Keypad" }, { Actions: grid(DIALS), Type: "Encoder" }]],
  ]) {
    const page = uuid(`${file} page`), root = `${uuid(file).toUpperCase()}.sdProfile`;
    writeFileSync(join(out, `${file}.streamDeckProfile`), zip([
      [`${root}/manifest.json`, JSON.stringify({ Device: { Model: model, UUID: "" }, Name: name, Pages: { Current: page, Pages: [page] }, Version: "2.0" })],
      [`${root}/Profiles/${folder(page)}/manifest.json`, JSON.stringify({ Controllers: controllers })],
    ]));
  }
}

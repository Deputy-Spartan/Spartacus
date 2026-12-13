"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  LOCK_AUTOMOD_NOTE_DEFAULT,
  LOCK_AUTOMOD_NOTE_MAX,
  LOCK_IMAGE_DECODE_SIDE,
  LOCK_IMAGE_DEFAULTS,
  LOCK_IMAGE_LEVELS,
  LOCK_IMAGE_MAX_MB_CHOICES,
  LOCK_IMAGE_MAX_PICS,
  LOCK_IMAGE_SOURCE_MAX,
  LOCK_IMAGE_SOURCE_SIDE,
  LOCK_IMAGE_THUMB_MAX,
  LOCK_IMAGE_TYPES,
  LOCK_NOTICE_SECONDS,
  LOCK_TEXT_DEFAULTS,
  LOCK_TEXT_MAX_LIST,
  lockImageFingerprintArea,
  lockImageGrade,
  lockImageSummary,
  lockImageTypeOf,
  lockTextProblem,
  lockTextSummary,
  type LockImageArea,
  type LockImageFile,
  type LockImageFingerprint,
  type LockImageLevel,
  type LockImagePic,
  type LockImagePixels,
  type LockImageRule,
  type LockImageType,
  type LockTextLength,
  type LockTextMode,
  type LockTextRule,
} from "@spartacus/shared";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { ModuleMessage, designFrom } from "../../../../components/embedCreator/ModuleMessage";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";
import { Required } from "../../../../components/ui/Required";
import { FormError } from "../../../../components/ui/FormError";
import { api, type ChannelLockInput, type ChannelLockRow, type DiscordChannelOption, type DiscordRoleOption } from "../../../../lib/api";

type Tab = "active" | "create";

const NOTIFY_TOKENS = [
  { token: "{user}", description: "Mentions the member whose message was removed" },
  { token: "{channel}", description: "Mentions the channel the message was removed from" },
];

const EMPTY_FORM: ChannelLockInput = {
  allowImages: true,
  allowLinks: true,
  allowFiles: true,
  allowMessages: true,
  slashCommandsOnly: false,
  allowedCommands: [],
  requiredPrefixes: [],
  bannedWords: [],
  textRule: null,
  imageRule: null,
  imageSources: null,
  noticeSeconds: 0,
  useAutomod: false,
  automodNote: "",
  allowedUserIds: [],
  allowedRoleIds: [],
  notifyEnabled: false,
  notifyContent: "{user}, that message isn't allowed in {channel}.",
};

function Row({ label, hint, enabled, onChange }: { label: string; hint: string; enabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-white/5 last:border-b-0">
      <div>
        <p className="text-sm text-slate-200">{label}</p>
        <p className="text-xs text-slate-500">{hint}</p>
      </div>
      <ToggleSwitch enabled={enabled} onChange={onChange} label={label} />
    </div>
  );
}

function AllowedRolesPicker({ guildId, value, onChange }: { guildId: string; value: string[]; onChange: (ids: string[]) => void }) {
  const [roles, setRoles] = useState<DiscordRoleOption[]>([]);
  useEffect(() => {
    api.getDiscordRoles(guildId).then(setRoles);
  }, [guildId]);
  const available = roles.filter((r) => !value.includes(r.id));

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-2">
        {value.map((id) => {
          const role = roles.find((r) => r.id === id);
          return (
            <span key={id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-base-800 border border-white/10 text-slate-300">
              @{role?.name ?? id}
              <button type="button" onClick={() => onChange(value.filter((v) => v !== id))} className="text-slate-500 hover:text-neon-blue">
                ×
              </button>
            </span>
          );
        })}
        {value.length === 0 && <span className="text-xs text-slate-500">None selected.</span>}
      </div>
      <select
        className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
        value=""
        onChange={(e) => {
          if (e.target.value) onChange([...value, e.target.value]);
        }}
      >
        <option value="">Add a role…</option>
        {available.map((r) => (
          <option key={r.id} value={r.id}>
            @{r.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function TagList({
  values,
  onChange,
  placeholder,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
}) {
  const [draft, setDraft] = useState("");

  function add() {
    const v = draft.trim();
    if (!v || values.includes(v)) return;
    onChange([...values, v]);
    setDraft("");
  }

  return (
    <div>
      <div className="flex gap-2 mb-2">
        <input
          className="flex-1 bg-base-950 border border-white/10 rounded-lg p-2 text-sm"
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button onClick={add} className="neon-button-sm">
          Add
        </button>
      </div>
      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {values.map((v) => (
            <span key={v} className="flex items-center gap-1 bg-base-800 border border-white/10 rounded-full px-2.5 py-1 text-xs">
              {v}
              <button onClick={() => onChange(values.filter((x) => x !== v))} className="text-slate-500 hover:text-rose-400">
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

const TEXT_MODES: Array<[LockTextMode, string, string]> = [
  ["numbers", "Numbers only", "0-9"],
  ["letters", "Letters only", "A-Z"],
  ["both", "Numbers + letters", "no symbols"],
  ["exact", "Exact match", "from a list"],
];
const TEXT_LENGTHS: Array<[LockTextLength, string]> = [
  ["any", "Any length"],
  ["exact", "Exactly"],
  ["between", "Between"],
];
const TEXT_EXAMPLES: Array<[string, Partial<LockTextRule>, string]> = [
  ["Counting channel", { mode: "numbers", length: "any", spaces: false }, "7"],
  ["4-digit codes", { mode: "numbers", length: "exact", n: 4, spaces: false }, "1234"],
  ["Player IDs (6-12)", { mode: "both", length: "between", min: 6, max: 12, spaces: false }, "Spartan42"],
  ["One word only", { mode: "letters", length: "any", spaces: false }, "hello"],
  ['"GG" only', { mode: "exact", list: ["GG"], ignoreCaps: true }, "gg"],
];
const TEXT_TRIES = ["1234", "12345", "12 34", "abc", "Spartan42", "GG", "nice one!"];

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-lg border px-3 py-2 text-sm font-semibold text-left ${on ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300 hover:border-white/25"}`}>
      {children}
    </button>
  );
}

// Text rules: keep only numbers, letters, both (with a length) or an exact
// match. The tester runs the same check the bot does.
// How a member is told their message broke the text rule: Discord AutoMod
// (blocked before anyone sees it, only they see a short note) or the bot's
// notice (see "Notify on delete").
function AutomodChoice({ lock, error, onChange }: { lock: ChannelLockInput; error?: string | null; onChange: (patch: Partial<ChannelLockInput>) => void }) {
  const exact = lock.textRule?.mode === "exact";
  const on = !!lock.useAutomod && !exact;
  const note = lock.automodNote ?? "";
  return (
    <div className="grid gap-2">
      <label className="text-xs uppercase tracking-wide text-slate-500 block">When a message breaks the text rule</label>
      <div className="flex flex-wrap gap-1.5">
        <Chip on={on} onClick={() => !exact && onChange({ useAutomod: true })}>
          🛡️ AutoMod block
          <span className="block text-[11px] font-normal text-slate-500">never posted, only they see a note</span>
        </Chip>
        <Chip on={!on} onClick={() => onChange({ useAutomod: false })}>
          🔔 Bot notice
          <span className="block text-[11px] font-normal text-slate-500">deleted, then a notice with a button</span>
        </Chip>
      </div>
      {exact && <p className="text-xs text-slate-500">AutoMod can&apos;t do Exact match, so the bot notice is used.</p>}
      {on && (
        <div>
          <label className="text-xs text-slate-500 block mb-1" htmlFor="lock-automod-note">Note only they see (plain text, {"{channel}"} becomes the channel name)</label>
          <input id="lock-automod-note" className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm" maxLength={LOCK_AUTOMOD_NOTE_MAX} value={note} placeholder={LOCK_AUTOMOD_NOTE_DEFAULT} onChange={(e) => onChange({ automodNote: e.target.value })} />
          <p className="text-xs text-slate-600 mt-1 flex justify-between gap-3">
            <span>Discord shows it as &quot;Message blocked&quot; under their message. Images, links and files still use the bot notice.</span>
            <span className="shrink-0">{note.length} / {LOCK_AUTOMOD_NOTE_MAX}</span>
          </p>
        </div>
      )}
      {on && (
        <p className="text-xs text-slate-500">
          Discord never applies AutoMod to the owner or anyone with Administrator or Manage Server. Their messages are removed by Spartacus instead, with a notice that shows this note and goes after 10 seconds. Test AutoMod with a normal member account.
        </p>
      )}
      {on && error && <p className="text-xs text-amber-300">⚠ {error}</p>}
    </div>
  );
}

function TextRules({ value, onChange }: { value: LockTextRule | null; onChange: (rule: LockTextRule | null) => void }) {
  const [sample, setSample] = useState("1234");
  const rule = value ?? LOCK_TEXT_DEFAULTS;
  const set = (p: Partial<LockTextRule>) => onChange({ ...rule, ...p });
  const num = (v: string) => Math.max(1, Math.min(2000, parseInt(v) || 1));
  const problem = value ? lockTextProblem(rule, sample) : null;
  const numField = "w-24 bg-base-950 border border-white/10 rounded-lg p-2 text-sm";

  return (
    <div className="pt-4 border-t border-white/5 mb-4">
      <Row label="Text rules" hint="Only keep messages whose text fits the rule. Everything else is deleted. Images with no text aren't checked." enabled={!!value} onChange={(on) => onChange(on ? { ...LOCK_TEXT_DEFAULTS } : null)} />
      {value && (
        <div className="grid gap-4 pt-3">
          <div>
            <p className="text-xs text-slate-500 mb-1.5">Quick start</p>
            <div className="flex flex-wrap gap-1.5">
              {TEXT_EXAMPLES.map(([name, patch, tryText]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => {
                    onChange({ ...rule, ...patch, list: patch.list ? [...patch.list] : rule.list });
                    setSample(tryText);
                  }}
                  className="rounded-lg border border-dashed border-white/15 px-3 py-1.5 text-xs text-slate-300 hover:border-white/30"
                >
                  {name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Messages can only be</label>
            <div className="flex flex-wrap gap-1.5">
              {TEXT_MODES.map(([mode, name, about]) => (
                <Chip key={mode} on={rule.mode === mode} onClick={() => set({ mode })}>
                  {name}
                  <span className="block text-[11px] font-normal text-slate-500">{about}</span>
                </Chip>
              ))}
            </div>
          </div>

          {rule.mode !== "exact" ? (
            <>
              <div>
                <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">How many characters</label>
                <div className="flex flex-wrap gap-1.5">
                  {TEXT_LENGTHS.map(([length, name]) => (
                    <Chip key={length} on={rule.length === length} onClick={() => set({ length })}>
                      {name}
                    </Chip>
                  ))}
                </div>
                {rule.length === "exact" && (
                  <div className="flex items-center gap-2 mt-2 text-sm text-slate-400">
                    <input type="number" min={1} max={2000} aria-label="Exact number of characters" className={numField} value={rule.n} onChange={(e) => set({ n: num(e.target.value) })} />
                    characters
                  </div>
                )}
                {rule.length === "between" && (
                  <div className="flex flex-wrap items-center gap-2 mt-2 text-sm text-slate-400">
                    <input type="number" min={1} max={2000} aria-label="At least" className={numField} value={rule.min} onChange={(e) => set({ min: num(e.target.value) })} />
                    to
                    <input type="number" min={1} max={2000} aria-label="At most" className={numField} value={rule.max} onChange={(e) => set({ max: num(e.target.value) })} />
                    characters
                  </div>
                )}
              </div>
              <Row label="Allow spaces" hint={'Off means "12 34" is deleted. Spaces never count toward the total.'} enabled={rule.spaces} onChange={(spaces) => set({ spaces })} />
            </>
          ) : (
            <>
              <div>
                <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Allowed messages</label>
                <TagList values={rule.list} onChange={(list) => set({ list: list.slice(0, LOCK_TEXT_MAX_LIST) })} placeholder="e.g. GG" />
                <p className="text-xs text-slate-600 mt-1">The whole message has to be one of these. Nothing before or after.</p>
                {rule.list.length === 0 && <p className="text-xs text-amber-300 mt-1">Add at least one message. Until then nothing is checked.</p>}
              </div>
              <Row label="Ignore capital letters" hint={'"gg" and "GG" both count'} enabled={rule.ignoreCaps} onChange={(ignoreCaps) => set({ ignoreCaps })} />
            </>
          )}

          <div className="rounded-xl border border-white/10 bg-base-950 p-3">
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2" htmlFor="lock-text-try">Try a message</label>
            <input id="lock-text-try" className="w-full bg-base-900 border border-white/10 rounded-lg p-2.5 text-sm" value={sample} onChange={(e) => setSample(e.target.value)} placeholder="Type like a member would" />
            <p className={`mt-2 text-sm font-semibold ${problem ? "text-rose-400" : "text-emerald-400"}`} aria-live="polite">
              {problem ? `✕ Deleted: ${problem}` : sample.trim() ? "✓ Allowed" : "Type something to test it."}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {TEXT_TRIES.map((t) => {
                const bad = lockTextProblem(rule, t);
                return (
                  <span key={t} className={`rounded-md px-2 py-1 text-xs font-mono ${bad ? "bg-rose-500/10 text-rose-300" : "bg-emerald-500/10 text-emerald-300"}`}>
                    {bad ? "✕" : "✓"} {t}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Image rules ----
// The browser decodes a picture to RGB(A) on black, at most 1024 on its
// longest side (shrunk in halving steps, close to how the bot's sharp does
// it), and the shared code grades it exactly like the bot.
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That file isn't a picture this browser can open."));
    img.src = src;
  });
}

function readFileAsDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Couldn't read that file."));
    r.readAsDataURL(f);
  });
}

function canvasOf(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return { c, ctx };
}

// The picture on black, at most maxSide on its longest side.
function drawScaled(img: HTMLImageElement, maxSide: number): HTMLCanvasElement {
  const W = img.naturalWidth || 1, H = img.naturalHeight || 1;
  const k = Math.min(1, maxSide / Math.max(W, H));
  const tw = Math.max(1, Math.round(W * k)), th = Math.max(1, Math.round(H * k));
  let w = W, h = H;
  let src: CanvasImageSource = img;
  // Halve first so a big screenshot doesn't alias.
  while (w / 2 >= tw && h / 2 >= th) {
    const nw = Math.round(w / 2), nh = Math.round(h / 2);
    const s = canvasOf(nw, nh);
    s.ctx.fillStyle = "#000";
    s.ctx.fillRect(0, 0, nw, nh);
    s.ctx.drawImage(src, 0, 0, nw, nh);
    src = s.c;
    w = nw;
    h = nh;
  }
  const out = canvasOf(tw, th);
  out.ctx.fillStyle = "#000";
  out.ctx.fillRect(0, 0, tw, th);
  out.ctx.drawImage(src, 0, 0, tw, th);
  return out.c;
}

function pixelsOf(img: HTMLImageElement): LockImagePixels {
  const c = drawScaled(img, LOCK_IMAGE_DECODE_SIDE);
  const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  return { px: data, channels: 4, width: c.width, height: c.height };
}

function thumbOf(img: HTMLImageElement): string {
  const T = 112;
  const big = drawScaled(img, T * 2);
  const t = canvasOf(T, T);
  t.ctx.fillStyle = "#000";
  t.ctx.fillRect(0, 0, T, T);
  const k = Math.min(T / big.width, T / big.height);
  t.ctx.drawImage(big, (T - big.width * k) / 2, (T - big.height * k) / 2, big.width * k, big.height * k);
  const s = t.c.toDataURL("image/jpeg", 0.8);
  return s.length <= LOCK_IMAGE_THUMB_MAX ? s : "";
}

// The stored copy of an allowed picture: what its fingerprint and any later
// focus area are worked out from.
function sourceOf(img: HTMLImageElement): string {
  const c = drawScaled(img, LOCK_IMAGE_SOURCE_SIDE);
  for (const q of [0.85, 0.7, 0.55, 0.4]) {
    const s = c.toDataURL("image/jpeg", q);
    if (s.length <= LOCK_IMAGE_SOURCE_MAX) return s;
  }
  return drawScaled(img, 480).toDataURL("image/jpeg", 0.6);
}

async function fingerprintSource(src: string, area: LockImageArea | null): Promise<LockImageFingerprint> {
  return lockImageFingerprintArea(pixelsOf(await loadImage(src)), area);
}

function Meter({ label, value, need }: { label: string; value: number; need: number }) {
  return (
    <div className="grid grid-cols-[44px_minmax(0,1fr)_38px] items-center gap-2 text-[11px] text-slate-500">
      {label}
      <span className="relative block h-1.5 rounded bg-white/10">
        <span className={`absolute inset-y-0 left-0 rounded ${value < need ? "bg-rose-500" : "bg-neon-blue"}`} style={{ width: `${value}%` }} />
        <span className="absolute -inset-y-1 w-0.5 bg-slate-200" style={{ left: `${need}%` }} />
      </span>
      <span className="text-right text-slate-200 tabular-nums">{value}%</span>
    </div>
  );
}

function FocusEditor({ src, area, onDone }: { src: string; area: LockImageArea | null; onDone: (area: LockImageArea | null | undefined) => void }) {
  const [a, setA] = useState<LockImageArea>(area ?? { x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: "move" | "size" | "new"; sx: number; sy: number; orig: LockImageArea } | null>(null);
  const pt = (e: React.PointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
  };
  return (
    <div className="mt-3 rounded-xl border border-neon-blue/60 bg-base-950 p-3">
      <p className="text-xs uppercase tracking-wide text-slate-500 mb-2">Focus area</p>
      <div
        ref={stage}
        className="relative select-none touch-none overflow-hidden rounded-lg bg-black leading-none"
        onPointerDown={(e) => {
          e.preventDefault();
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          const p = pt(e);
          const t = (e.target as HTMLElement).dataset.part;
          const mode = t === "size" ? "size" : t === "box" ? "move" : "new";
          drag.current = { mode, sx: p.x, sy: p.y, orig: { ...a } };
          if (mode === "new") setA({ x: p.x, y: p.y, w: 0.02, h: 0.02 });
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const p = pt(e), o = d.orig;
          if (d.mode === "move") setA({ ...o, x: Math.max(0, Math.min(1 - o.w, o.x + p.x - d.sx)), y: Math.max(0, Math.min(1 - o.h, o.y + p.y - d.sy)) });
          else if (d.mode === "size") setA({ ...o, w: Math.max(0.05, Math.min(1 - o.x, o.w + p.x - d.sx)), h: Math.max(0.05, Math.min(1 - o.y, o.h + p.y - d.sy)) });
          else setA({ x: Math.min(d.sx, p.x), y: Math.min(d.sy, p.y), w: Math.max(0.02, Math.abs(p.x - d.sx)), h: Math.max(0.02, Math.abs(p.y - d.sy)) });
        }}
        onPointerUp={() => {
          drag.current = null;
          setA((v) => {
            const w = Math.max(0.05, v.w), h = Math.max(0.05, v.h);
            return { x: Math.min(v.x, 1 - w), y: Math.min(v.y, 1 - h), w, h };
          });
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" className="w-full block pointer-events-none" />
        <div
          data-part="box"
          className="absolute cursor-move border-2 border-neon-blue bg-neon-blue/15"
          style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${a.w * 100}%`, height: `${a.h * 100}%`, boxShadow: "0 0 0 9999px rgba(0,0,0,.5)" }}
        >
          <div data-part="size" className="absolute -right-3 -bottom-3 h-6 w-6 rounded-full border-[3px] border-white bg-neon-blue cursor-nwse-resize" />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-2">
        <button type="button" className="neon-button-sm" onClick={() => onDone(a)}>
          Done
        </button>
        <button type="button" className="rounded-lg border border-white/10 px-3 py-1.5 text-sm" onClick={() => onDone(null)}>
          Use the whole picture
        </button>
        <button type="button" className="text-sm text-slate-500 hover:text-slate-300 px-2" onClick={() => onDone(undefined)}>
          Cancel
        </button>
        <span className="text-xs text-slate-500">Drag the box to move it, the dot to resize, or draw a new box. The same spot is checked on every posted picture.</span>
      </div>
    </div>
  );
}

type TestPic = { id: string; name: string; thumb: string; file: LockImageFile; pixels: LockImagePixels; cache: Map<string, LockImageFingerprint> };
const IMAGE_PRESETS = Object.entries(LOCK_IMAGE_LEVELS) as Array<[Exclude<LockImageLevel, "custom">, (typeof LOCK_IMAGE_LEVELS)["close"]]>;
const TYPE_NAMES: Record<LockImageType, string> = { png: "PNG", jpg: "JPG", webp: "WebP", gif: "GIF" };
const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function ImageRules({
  value,
  sources,
  onChange,
}: {
  value: LockImageRule | null;
  sources: Record<string, string> | null;
  onChange: (rule: LockImageRule | null, sources: Record<string, string> | null) => void;
}) {
  const rule = value ?? LOCK_IMAGE_DEFAULTS;
  const src = sources ?? {};
  const set = (p: Partial<LockImageRule>) => onChange({ ...rule, ...p }, sources);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tests, setTests] = useState<TestPic[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const addRef = useRef<HTMLInputElement>(null);
  const testRef = useRef<HTMLInputElement>(null);

  async function addFiles(files: FileList | File[]) {
    setErr(null);
    setBusy(true);
    const pics: LockImagePic[] = [...rule.pics];
    const nextSources = { ...src };
    try {
      for (const f of Array.from(files)) {
        if (!f.type.startsWith("image/")) continue;
        if (pics.length >= LOCK_IMAGE_MAX_PICS) {
          setErr(`Up to ${LOCK_IMAGE_MAX_PICS} pictures.`);
          break;
        }
        try {
          const img = await loadImage(await readFileAsDataUrl(f));
          const source = sourceOf(img);
          const fp = await fingerprintSource(source, null);
          const id = newId();
          nextSources[id] = source;
          pics.push({ id, name: f.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Picture", thumb: thumbOf(img), area: null, w: img.naturalWidth, h: img.naturalHeight, ...fp });
        } catch (e) {
          setErr(e instanceof Error ? e.message : "Couldn't read that picture.");
        }
      }
      onChange({ ...rule, pics }, nextSources);
    } finally {
      setBusy(false);
    }
  }

  // Swaps the picture in one slot for a new upload, keeping its place and
  // name. Pictures saved before the dashboard kept copies use this to get a
  // copy (and so a focus area).
  const replaceRef = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  async function replacePic(id: string, f: File | undefined) {
    if (!f) return;
    setErr(null);
    setBusy(true);
    try {
      const img = await loadImage(await readFileAsDataUrl(f));
      const source = sourceOf(img);
      const fp = await fingerprintSource(source, null);
      onChange(
        { ...rule, pics: rule.pics.map((p) => (p.id === id ? { ...p, thumb: thumbOf(img), area: null, w: img.naturalWidth, h: img.naturalHeight, ...fp } : p)) },
        { ...src, [id]: source },
      );
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't read that picture.");
    } finally {
      setBusy(false);
      setReplacing(null);
    }
  }

  async function setArea(pic: LockImagePic, area: LockImageArea | null) {
    const s = src[pic.id];
    if (!s) return;
    const fp = await fingerprintSource(s, area);
    onChange({ ...rule, pics: rule.pics.map((p) => (p.id === pic.id ? { ...p, area, ...fp } : p)) }, sources);
  }

  async function addTests(files: FileList) {
    setErr(null);
    const added: TestPic[] = [];
    for (const f of Array.from(files)) {
      if (!f.type.startsWith("image/")) continue;
      try {
        const img = await loadImage(await readFileAsDataUrl(f));
        added.push({
          id: newId(),
          name: f.name,
          thumb: thumbOf(img),
          file: { type: lockImageTypeOf(f.type || f.name), bytes: f.size, width: img.naturalWidth, height: img.naturalHeight },
          pixels: pixelsOf(img),
          cache: new Map(),
        });
      } catch (e) {
        setErr(e instanceof Error ? e.message : "Couldn't read that picture.");
      }
    }
    setTests((t) => [...added, ...t].slice(0, 20));
  }

  // Graded only when the rule or the test pictures change, not on every redraw.
  const graded = useMemo(() => (value ? tests.map((t) => ({ t, v: lockImageGrade(rule, t.file, t.pixels, t.cache) })) : []), [value, tests]); // eslint-disable-line react-hooks/exhaustive-deps
  const kept = graded.filter((g) => g.v.ok).length;
  const editPic = rule.pics.find((p) => p.id === editing);
  const allTypes = LOCK_IMAGE_TYPES.every((t) => rule.types.includes(t));
  const num = (v: string) => Math.max(0, Math.min(8000, parseInt(v) || 0));
  const numField = "w-24 bg-base-950 border border-white/10 rounded-lg p-2 text-sm";
  const label = "text-xs uppercase tracking-wide text-slate-500 block mb-2";

  return (
    <div className="pt-4 border-t border-white/5 mb-4">
      <Row label="Image rules" hint="Only pictures that look like the ones you add stay. Every other image is deleted." enabled={!!value} onChange={(on) => onChange(on ? { ...LOCK_IMAGE_DEFAULTS, pics: [] } : null, on ? sources : null)} />
      {value && (
        <div className="grid gap-5 pt-3">
          <div>
            <label className={label}>Allowed pictures</label>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(110px,1fr))] gap-2">
              {rule.pics.map((p) => (
                <div key={p.id} className={`relative rounded-lg border bg-base-950 p-1.5 ${editing === p.id ? "border-neon-blue" : "border-white/10"}`}>
                  <div className="relative w-full aspect-square rounded bg-black overflow-hidden grid place-items-center">
                    {p.thumb && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={p.thumb} alt="" className="max-w-full max-h-full" />
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 truncate mt-1">
                    {p.name}
                    {p.area ? " · focus area" : ""}
                  </p>
                  {src[p.id] ? (
                    <button type="button" onClick={() => setEditing(editing === p.id ? null : p.id)} className="mt-1 w-full rounded-md border border-white/10 py-1.5 text-[11px] font-semibold hover:border-white/25">
                      {p.area ? "Edit focus area" : "Focus area"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      title="This picture was added before focus areas existed. Upload it again to use one."
                      onClick={() => {
                        setReplacing(p.id);
                        replaceRef.current?.click();
                      }}
                      className="mt-1 w-full rounded-md border border-dashed border-amber-300/40 py-1.5 text-[11px] font-semibold text-amber-200 hover:border-amber-300/70"
                    >
                      Upload again for focus area
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => {
                      const { [p.id]: _gone, ...rest } = src;
                      if (editing === p.id) setEditing(null);
                      onChange({ ...rule, pics: rule.pics.filter((x) => x.id !== p.id) }, rest);
                    }}
                    className="absolute top-1 right-1 h-8 w-8 rounded-full bg-black/70 text-white hover:bg-rose-600"
                  >
                    ×
                  </button>
                </div>
              ))}
              {rule.pics.length < LOCK_IMAGE_MAX_PICS && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => addRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    void addFiles(e.dataTransfer.files);
                  }}
                  className={`min-h-[120px] rounded-lg border border-dashed text-sm text-slate-400 flex flex-col items-center justify-center gap-1 ${dragOver ? "border-neon-blue bg-neon-blue/10" : "border-white/15 hover:border-white/30"}`}
                >
                  <span className="text-2xl text-neon-blue leading-none">+</span>
                  {busy ? "Reading…" : "Add picture"}
                  <span className="text-[11px] text-slate-600">or drop it here</span>
                </button>
              )}
            </div>
            <input
              ref={addRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={replaceRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                if (replacing) void replacePic(replacing, e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <p className="text-xs text-slate-600 mt-1">Up to {LOCK_IMAGE_MAX_PICS}. A posted picture only has to match one of them.</p>
            {rule.pics.length === 0 && <p className="text-xs text-amber-300 mt-1">Add at least one picture. Until then every image posted here is deleted.</p>}
            {err && <p className="text-xs text-rose-400 mt-1">{err}</p>}
            {editPic && src[editPic.id] && (
              <FocusEditor
                key={editPic.id}
                src={src[editPic.id]}
                area={editPic.area}
                onDone={(area) => {
                  setEditing(null);
                  if (area !== undefined) void setArea(editPic, area);
                }}
              />
            )}
          </div>

          <div>
            <label className={label}>How close it has to look</label>
            <div className="flex flex-wrap gap-1.5">
              {IMAGE_PRESETS.map(([level, l]) => (
                <Chip key={level} on={rule.level === level} onClick={() => set({ level, shape: l.shape, color: l.color })}>
                  {l.name}
                  <span className="block text-[11px] font-normal text-slate-500">{l.about}</span>
                </Chip>
              ))}
              <Chip on={rule.level === "custom"} onClick={() => set({ level: "custom" })}>
                Custom
                <span className="block text-[11px] font-normal text-slate-500">your own sliders</span>
              </Chip>
            </div>
            <div className="grid gap-1 mt-3">
              <label className="grid grid-cols-[100px_minmax(0,1fr)_44px] items-center gap-3 text-sm">
                Shape match
                <input type="range" min={40} max={100} value={rule.shape} onChange={(e) => set({ level: "custom", shape: +e.target.value })} className="accent-[#4a95ff] h-8" />
                <span className="text-right tabular-nums font-semibold">{rule.shape}%</span>
              </label>
              <label className={`grid grid-cols-[100px_minmax(0,1fr)_44px] items-center gap-3 text-sm ${rule.colors ? "" : "opacity-40"}`}>
                Color match
                <input type="range" min={40} max={100} value={rule.color} disabled={!rule.colors} onChange={(e) => set({ level: "custom", color: +e.target.value })} className="accent-[#4a95ff] h-8" />
                <span className="text-right tabular-nums font-semibold">{rule.color}%</span>
              </label>
            </div>
            <p className="text-xs text-slate-600 mt-1">Moving a slider switches to Custom. The white line on each test picture&apos;s bar is where you&apos;ve set it.</p>
          </div>

          <div>
            <Row label="Colors must match too" hint="Off: the same picture in other colors still counts" enabled={rule.colors} onChange={(colors) => set({ colors })} />
            <Row label="Allow a caption" hint="Off: the message must be the picture only, no text" enabled={rule.caption} onChange={(caption) => set({ caption })} />
            <Row label="One picture per message" hint="A message with 2 or more pictures is deleted" enabled={rule.onePerMessage} onChange={(onePerMessage) => set({ onePerMessage })} />
          </div>

          <details className="rounded-xl border border-white/10 bg-base-950" open>
            <summary className="cursor-pointer select-none px-3 py-3 text-sm font-semibold">Fine tuning</summary>
            <div className="px-3 pb-3 grid gap-4">
              <div>
                <Row label="Ignore lighting" hint="Darker, brighter or washed-out copies still match on color" enabled={rule.lighting} onChange={(lighting) => set({ lighting })} />
                <Row label="Allow mirrored copies" hint="A flipped picture counts" enabled={rule.mirror} onChange={(mirror) => set({ mirror })} />
                <Row label="Allow zoomed or cropped copies" hint="Also checks a little zoomed in and out" enabled={rule.zoom} onChange={(zoom) => set({ zoom })} />
                <p className="text-xs text-slate-600 mt-2">Only one spot should count, like a clan tag in a screenshot? Use Focus area on an allowed picture.</p>
              </div>
              <div>
                <Row label="Minimum size" hint="Smaller pictures are deleted (stops tiny crops and emojis)" enabled={!!(rule.minWidth || rule.minHeight)} onChange={(on) => set(on ? { minWidth: 300, minHeight: 200 } : { minWidth: 0, minHeight: 0 })} />
                {!!(rule.minWidth || rule.minHeight) && (
                  <div className="flex flex-wrap items-center gap-2 mt-2 text-sm text-slate-400">
                    <input type="number" min={0} max={8000} aria-label="Minimum width" className={numField} value={rule.minWidth} onChange={(e) => set({ minWidth: num(e.target.value) })} />
                    wide ×
                    <input type="number" min={0} max={8000} aria-label="Minimum height" className={numField} value={rule.minHeight} onChange={(e) => set({ minHeight: num(e.target.value) })} />
                    tall (pixels)
                  </div>
                )}
                <Row label="Same shape as the allowed picture" hint="Wide stays wide, tall stays tall" enabled={!!rule.aspect} onChange={(on) => set({ aspect: on ? 20 : 0 })} />
                {!!rule.aspect && (
                  <label className="grid grid-cols-[100px_minmax(0,1fr)_44px] items-center gap-3 text-sm mt-1">
                    How far off
                    <input type="range" min={5} max={60} step={5} value={rule.aspect} onChange={(e) => set({ aspect: +e.target.value })} className="accent-[#4a95ff] h-8" />
                    <span className="text-right tabular-nums font-semibold">{rule.aspect}%</span>
                  </label>
                )}
              </div>
              <div>
                <label className={label}>File types allowed</label>
                <div className="flex flex-wrap gap-1.5">
                  {LOCK_IMAGE_TYPES.map((t) => (
                    <Chip
                      key={t}
                      on={rule.types.includes(t)}
                      onClick={() => {
                        const types = rule.types.includes(t) ? rule.types.filter((x) => x !== t) : [...rule.types, t];
                        if (types.length) set({ types });
                      }}
                    >
                      {TYPE_NAMES[t]}
                    </Chip>
                  ))}
                </div>
              </div>
              <div>
                <label className={label}>Largest file</label>
                <div className="flex flex-wrap gap-1.5">
                  {LOCK_IMAGE_MAX_MB_CHOICES.map((mb) => (
                    <Chip key={mb} on={rule.maxMB === mb} onClick={() => set({ maxMB: mb })}>
                      {mb ? `${mb} MB` : "No limit"}
                    </Chip>
                  ))}
                </div>
              </div>
            </div>
          </details>

          <div className="rounded-xl border border-white/10 bg-base-950 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <p className="text-xs uppercase tracking-wide text-slate-500">Test pictures</p>
              {tests.length > 0 && (
                <p className="text-sm">
                  <span className="text-emerald-400 font-semibold">{kept} kept</span>
                  <span className="text-slate-600"> · </span>
                  <span className="text-rose-400 font-semibold">{tests.length - kept} deleted</span>
                </p>
              )}
            </div>
            <div className="grid gap-2">
              {graded.map(({ t, v }) => (
                <div key={t.id} className={`relative grid grid-cols-[64px_minmax(0,1fr)] gap-3 rounded-lg border border-white/10 border-l-4 bg-base-900 p-2 ${v.ok ? "border-l-emerald-500" : "border-l-rose-500"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={t.thumb} alt="" className="h-16 w-16 rounded bg-black object-contain" />
                  <div className="min-w-0 pr-6">
                    <p className="text-sm font-semibold truncate">{t.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {t.file.width}×{t.file.height} · {t.file.type ? TYPE_NAMES[t.file.type] : "?"} · {kb(t.file.bytes)}
                    </p>
                    <p className={`text-xs font-bold ${v.ok ? "text-emerald-400" : "text-rose-400"}`}>
                      {v.ok ? `✓ Kept${v.mirrored ? " (mirrored)" : ""}${v.zoom !== 1 ? (v.zoom < 1 ? " (zoomed in)" : " (zoomed out)") : ""}` : "✕ Deleted"}
                    </p>
                    {!v.ok && <p className="text-[11px] text-slate-500">{v.reasons.join(" ")}</p>}
                    {v.pic && (
                      <div className="grid gap-1 mt-1">
                        <Meter label="Shape" value={v.shape} need={rule.shape} />
                        {rule.colors && <Meter label="Color" value={v.color} need={rule.color} />}
                      </div>
                    )}
                  </div>
                  <button type="button" aria-label={`Remove ${t.name}`} onClick={() => setTests((x) => x.filter((y) => y.id !== t.id))} className="absolute top-1 right-1 h-7 w-7 rounded-full text-slate-500 hover:text-rose-400">
                    ×
                  </button>
                </div>
              ))}
              {tests.length === 0 && <p className="text-xs text-slate-500">Add a few real posts from your channel and tune the settings until the right ones are kept.</p>}
            </div>
            <button type="button" className="neon-button-sm mt-2" onClick={() => testRef.current?.click()}>
              Add test pictures
            </button>
            <input
              ref={testRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void addTests(e.target.files);
                e.target.value = "";
              }}
            />
            <p className="text-xs text-slate-600 mt-2">Test pictures stay on this page only. The bot checks every picture in a message; if Discord won&apos;t let it download one, that picture is let through.</p>
          </div>
        </div>
      )}
    </div>
  );
}

function LockFields({
  guildId,
  channelId,
  onChannelChange,
  channelLabel,
  channelLocked,
  ownKey,
  value,
  onChange,
  automodError,
}: {
  automodError?: string | null;
  guildId: string;
  channelId: string | null;
  onChannelChange: (id: string | null) => void;
  channelLabel: (id: string) => string;
  channelLocked: boolean;
  ownKey: string;
  value: ChannelLockInput;
  onChange: (patch: Partial<ChannelLockInput>) => void;
}) {
  return (
    <>
      <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
        Channel
        {!channelLocked && <Required />}
      </label>
      {channelLocked ? (
        <p className="text-xs text-slate-600 mb-4">Locked to {channelLabel(channelId ?? "")} — channel can't be changed once created.</p>
      ) : (
        <ChannelSelect guildId={guildId} value={channelId} onChange={onChannelChange} kind="text" placeholder="Select a channel…" />
      )}

      <div className="mb-4">
        <Row
          label="Slash commands only"
          hint="Deletes every regular message — only interactions (slash commands, buttons) go untouched."
          enabled={value.slashCommandsOnly}
          onChange={(v) => onChange({ slashCommandsOnly: v })}
        />
        {value.slashCommandsOnly && (
          <div className="pt-3">
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Restrict to Specific Commands (optional)</label>
            <TagList values={value.allowedCommands} onChange={(v) => onChange({ allowedCommands: v })} placeholder="e.g. ticket (no slash)" />
            <p className="text-xs text-slate-600 mt-1">
              Leave empty to allow every slash command. Add one or more to refuse everything else with an ephemeral error before it runs.
            </p>
          </div>
        )}
        {!value.slashCommandsOnly && (
          <>
            <Row label="Allow images" hint="Image attachments" enabled={value.allowImages} onChange={(v) => onChange({ allowImages: v })} />
            <Row label="Allow links" hint="Messages containing a URL" enabled={value.allowLinks} onChange={(v) => onChange({ allowLinks: v })} />
            <Row label="Allow files" hint="Non-image attachments" enabled={value.allowFiles} onChange={(v) => onChange({ allowFiles: v })} />
            <Row
              label="Allow plain messages"
              hint="Text with no link/attachment — ignored if a required prefix is set below"
              enabled={value.allowMessages}
              onChange={(v) => onChange({ allowMessages: v })}
            />
          </>
        )}
      </div>

      {!value.slashCommandsOnly && (
        <>
          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Required Prefixes (message must start with one)</label>
          <div className="mb-4">
            <TagList values={value.requiredPrefixes} onChange={(v) => onChange({ requiredPrefixes: v })} placeholder="e.g. !suggest" />
          </div>

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Banned Words</label>
          <div className="mb-4">
            <TagList values={value.bannedWords} onChange={(v) => onChange({ bannedWords: v })} placeholder="Word to always delete" />
          </div>

          <TextRules value={value.textRule ?? null} onChange={(textRule) => onChange({ textRule })} />
          {value.textRule && (
            <div className="mb-4">
              <AutomodChoice lock={value} error={automodError} onChange={onChange} />
            </div>
          )}

          {value.allowImages ? (
            <ImageRules value={value.imageRule ?? null} sources={value.imageSources ?? null} onChange={(imageRule, imageSources) => onChange({ imageRule, imageSources })} />
          ) : (
            <div className="pt-4 border-t border-white/5 mb-4">
              <p className="text-sm text-slate-200">Image rules</p>
              <p className="text-xs text-slate-500">
                Turn on <b>Allow images</b> above to choose which pictures are allowed here.
                {value.imageRule ? " Your saved image rules are kept and come back when you do." : ""}
              </p>
            </div>
          )}
        </>
      )}

      <div className="pt-4 border-t border-white/5 mb-4">
        <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Restrict Who Can Post Here (optional)</label>
        <p className="text-xs text-slate-600 mb-2">
          Leave both empty to allow anyone the rules above allow. Add a role or user/bot ID and only they can post — everyone else gets deleted
          immediately, before any other rule is even checked.
        </p>
        <div className="mb-3">
          <p className="text-xs text-slate-500 mb-1">Allowed Roles</p>
          <AllowedRolesPicker guildId={guildId} value={value.allowedRoleIds} onChange={(v) => onChange({ allowedRoleIds: v })} />
        </div>
        <div>
          <p className="text-xs text-slate-500 mb-1">Allowed Users / Bots (paste an ID)</p>
          <TagList values={value.allowedUserIds} onChange={(v) => onChange({ allowedUserIds: v })} placeholder="Right-click → Copy ID" />
        </div>
      </div>

      <div className="pt-4 border-t border-white/5 mb-4">
        <Row
          label="Notify on delete"
          hint="Posts a button when a message is removed — clicking it reveals your message below as a real Discord ephemeral reply, visible only to the member who clicked."
          enabled={value.notifyEnabled}
          onChange={(v) => onChange({ notifyEnabled: v })}
        />
        {value.notifyEnabled && (
          <div className="pt-4">
            <ModuleMessage
              key={ownKey}
              guildId={guildId}
              title="Notice message"
              description="Shown only to the member who taps “Why was this removed?”."
              ownerKey={`channelLock:${ownKey}`}
              savedEmbedId={value.savedEmbedId ?? null}
              onSavedEmbedChange={(id) => onChange({ savedEmbedId: id })}
              seed={() => designFrom({ content: value.notifyContent || "{user}, that message isn't allowed in {channel}." })}
              tokens={NOTIFY_TOKENS}
              tokenValues={{ "{user}": "<@0>", "{channel}": "#general" }}
            />
            <div className="pt-4">
              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Remove the public notice after</label>
              <div className="flex flex-wrap gap-1.5">
                {LOCK_NOTICE_SECONDS.map((s) => (
                  <Chip key={s} on={(value.noticeSeconds ?? 0) === s} onClick={() => onChange({ noticeSeconds: s })}>
                    {s === 0 ? "Keep it" : `${s} seconds`}
                  </Chip>
                ))}
              </div>
              <p className="text-xs text-slate-600 mt-1">The notice also goes as soon as they tap the button.</p>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

export default function ChannelLocksPage({ params }: { params: { guildId: string } }) {
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>("active");
  const [rows, setRows] = useState<ChannelLockRow[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [form, setForm] = useState<ChannelLockInput>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);
  const [draftChannelId, setDraftChannelId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ChannelLockInput>(EMPTY_FORM);
  // Names a new lock's own notice embed until it's saved.
  const [draftKey, setDraftKey] = useState(() => `new-${Date.now().toString(36)}`);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [channelOptions, setChannelOptions] = useState<DiscordChannelOption[]>([]);

  function refresh() {
    api.getChannelLocks(params.guildId).then(setRows);
  }
  useEffect(refresh, [params.guildId]);
  useEffect(() => {
    api.getDiscordChannels(params.guildId).then((r) => setChannelOptions([...r.textChannels, ...r.voiceChannels]));
  }, [params.guildId]);

  function channelLabel(id: string): string {
    const ch = channelOptions.find((c) => c.id === id);
    if (!ch) return `#${id}`;
    return ch.categoryName ? `${ch.categoryName} / #${ch.name}` : `#${ch.name}`;
  }

  function openEdit(row: ChannelLockRow) {
    setEditingId(row.id);
    setChannelId(row.channelId);
    setForm({
      allowImages: row.allowImages,
      allowLinks: row.allowLinks,
      allowFiles: row.allowFiles,
      allowMessages: row.allowMessages,
      slashCommandsOnly: row.slashCommandsOnly,
      allowedCommands: row.allowedCommands,
      requiredPrefixes: row.requiredPrefixes,
      bannedWords: row.bannedWords,
      textRule: row.textRule ?? null,
      imageRule: row.imageRule ?? null,
      imageSources: row.imageSources ?? null,
      noticeSeconds: row.noticeSeconds ?? 0,
      useAutomod: row.useAutomod ?? false,
      automodNote: row.automodNote ?? "",
      allowedUserIds: row.allowedUserIds,
      allowedRoleIds: row.allowedRoleIds,
      notifyEnabled: row.notifyEnabled,
      notifyContent: row.notifyContent ?? "{user}, that message isn't allowed in {channel}.",
      savedEmbedId: row.savedEmbedId ?? null,
    });
    setError(null);
  }

  async function saveEdit() {
    if (!editingId) return;
    setError(null);
    await api.updateChannelLock(params.guildId, editingId, form);
    setEditingId(null);
    refresh();
  }

  function resetDraft() {
    setDraftChannelId(null);
    setDraft(EMPTY_FORM);
    setDraftKey(`new-${Date.now().toString(36)}`);
    setCreateError(null);
  }

  async function createLock() {
    if (!draftChannelId) {
      setCreateError("Select a channel before saving.");
      return;
    }
    setCreateError(null);
    setCreating(true);
    try {
      await api.addChannelLock(params.guildId, draftChannelId, draft);
      resetDraft();
      setTab("active");
      refresh();
    } finally {
      setCreating(false);
    }
  }

  async function remove(id: string) {
    if (!(await confirm("Delete this channel lock schedule?"))) return;
    await api.deleteChannelLock(params.guildId, id);
    if (editingId === id) setEditingId(null);
    refresh();
  }

  return (
    <div>
      <ModuleHeader
        guildId={params.guildId}
        moduleKey="CHANNEL_LOCKS"
        title="Channel Locks"
        description="Restrict a channel to only certain kinds of content — images, links, files, or messages starting with a required word."
      />

      <div className="flex gap-1 mb-5 border-b border-white/5">
        <button
          onClick={() => setTab("active")}
          className={[
            "px-4 py-2 text-sm border-b-2 transition-colors",
            tab === "active" ? "border-neon-blue text-neon-blue" : "border-transparent text-slate-500 hover:text-slate-300",
          ].join(" ")}
        >
          Locked Channels
        </button>
        <button
          onClick={() => {
            resetDraft();
            setTab("create");
          }}
          className={[
            "px-4 py-2 text-sm border-b-2 transition-colors",
            tab === "create" ? "border-neon-blue text-neon-blue" : "border-transparent text-slate-500 hover:text-slate-300",
          ].join(" ")}
        >
          + Create New
        </button>
      </div>

      {tab === "active" &&
        (rows.length === 0 ? (
          <NeonCard>
            <div className="text-center py-10">
              <p className="text-sm text-slate-400 mb-1">No channel locks yet.</p>
              <p className="text-xs text-slate-600 mb-4">Create one to restrict what can be posted in a channel.</p>
              <button onClick={() => setTab("create")} className="neon-button-sm">
                + Create New
              </button>
            </div>
          </NeonCard>
        ) : (
          <div className="space-y-3">
            {rows.map((r) => (
              <NeonCard key={r.id}>
                <div className="flex items-center justify-between gap-3">
                  <button className="min-w-0 flex-1 text-left" onClick={() => (editingId === r.id ? setEditingId(null) : openEdit(r))}>
                    <span className="text-slate-300 truncate block">{channelLabel(r.channelId)}</span>
                    <span className="text-slate-600 text-xs">
                      {r.slashCommandsOnly
                        ? r.allowedCommands.length > 0
                          ? `Slash commands only (${r.allowedCommands.length} allowed)`
                          : "Slash commands only"
                        : [
                            !r.allowImages && "no images",
                            !r.allowLinks && "no links",
                            !r.allowFiles && "no files",
                            !r.allowMessages && r.requiredPrefixes.length === 0 && "no plain text",
                            r.requiredPrefixes.length > 0 && `prefix required`,
                            r.bannedWords.length > 0 && `${r.bannedWords.length} banned word(s)`,
                            r.textRule && lockTextSummary(r.textRule),
                            r.allowImages && r.imageRule && lockImageSummary(r.imageRule),
                            r.useAutomod && (r.automodError ? "AutoMod off (see Edit)" : "AutoMod block"),
                          ]
                            .filter(Boolean)
                            .join(" · ") || "no restrictions"}
                      {r.allowedUserIds.length + r.allowedRoleIds.length > 0
                        ? ` · restricted to ${r.allowedUserIds.length + r.allowedRoleIds.length} sender(s)`
                        : ""}
                      {r.notifyEnabled ? " · notifies on delete" : ""}
                    </span>
                  </button>
                  <div className="flex items-center gap-3 shrink-0">
                    <button onClick={() => (editingId === r.id ? setEditingId(null) : openEdit(r))} className="text-xs text-slate-500 hover:text-neon-blue">
                      {editingId === r.id ? "Close" : "Edit"}
                    </button>
                    <button onClick={() => remove(r.id)} className="text-xs text-slate-500 hover:text-rose-400">
                      Remove
                    </button>
                  </div>
                </div>

                {editingId === r.id && (
                  <div className="mt-4 pt-4 border-t border-white/5">
                    <LockFields
                      guildId={params.guildId}
                      channelId={channelId}
                      onChannelChange={setChannelId}
                      channelLabel={channelLabel}
                      channelLocked
                      ownKey={r.id}
                      automodError={r.automodError}
                      value={form}
                      onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
                    />
                    <button onClick={saveEdit} className="neon-button">
                      Save Changes
                    </button>
                    <FormError message={error} />
                  </div>
                )}
              </NeonCard>
            ))}
          </div>
        ))}

      {tab === "create" && (
        <NeonCard>
          <p className="font-medium mb-3">New Lock</p>
          <LockFields
            guildId={params.guildId}
            channelId={draftChannelId}
            onChannelChange={setDraftChannelId}
            channelLabel={channelLabel}
            channelLocked={false}
            ownKey={draftKey}
            value={draft}
            onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
          />
          <button onClick={createLock} disabled={creating} className="neon-button disabled:opacity-50">
            {creating ? "Creating…" : "Create Lock"}
          </button>
          <FormError message={createError} />
        </NeonCard>
      )}
    </div>
  );
}

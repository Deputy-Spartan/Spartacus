"use client";

import { useEffect, useRef, useState } from "react";
import {
  LOCK_AUTOMOD_NOTE_DEFAULT,
  LOCK_AUTOMOD_NOTE_MAX,
  LOCK_IMAGE_DEFAULTS,
  LOCK_IMAGE_LEVELS,
  LOCK_IMAGE_MAX_PICS,
  LOCK_IMAGE_SIZE,
  LOCK_IMAGE_THUMB_MAX,
  LOCK_NOTICE_SECONDS,
  LOCK_TEXT_DEFAULTS,
  LOCK_TEXT_MAX_LIST,
  lockImageFingerprint,
  lockImageMatch,
  lockImageSummary,
  lockTextProblem,
  lockTextSummary,
  type LockImageFingerprint,
  type LockImageLevel,
  type LockImagePic,
  type LockImageRule,
  type LockImageVerdict,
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
// The browser shrinks a picture to 64x64 on black in halving steps (close to
// how the bot's sharp shrinks it), then uses the same shared fingerprint.
function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That file isn't a picture this browser can open."));
    };
    img.src = url;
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

async function readPicture(file: File): Promise<{ fp: LockImageFingerprint; thumb: string }> {
  const img = await loadImage(file);
  try {
    const S = LOCK_IMAGE_SIZE;
    let src: CanvasImageSource = img;
    let w = img.naturalWidth || S;
    let h = img.naturalHeight || S;
    // Flatten onto black once, at full size (capped), like sharp's flatten.
    const scale = Math.min(1, 1024 / Math.max(w, h));
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
    const base = canvasOf(w, h);
    base.ctx.fillStyle = "#000";
    base.ctx.fillRect(0, 0, w, h);
    base.ctx.drawImage(img, 0, 0, w, h);
    src = base.c;
    while (w > S * 2 || h > S * 2) {
      const nw = w > S * 2 ? Math.round(w / 2) : w;
      const nh = h > S * 2 ? Math.round(h / 2) : h;
      const step = canvasOf(nw, nh);
      step.ctx.drawImage(src, 0, 0, nw, nh);
      src = step.c;
      w = nw;
      h = nh;
    }
    const small = canvasOf(S, S);
    small.ctx.drawImage(src, 0, 0, S, S);
    const fp = lockImageFingerprint(small.ctx.getImageData(0, 0, S, S).data, 4);

    const T = 112;
    const t = canvasOf(T, T);
    t.ctx.fillStyle = "#000";
    t.ctx.fillRect(0, 0, T, T);
    const k = Math.min(T / base.c.width, T / base.c.height);
    const tw = base.c.width * k, th = base.c.height * k;
    t.ctx.drawImage(base.c, (T - tw) / 2, (T - th) / 2, tw, th);
    const thumb = t.c.toDataURL("image/jpeg", 0.8);
    return { fp, thumb: thumb.length <= LOCK_IMAGE_THUMB_MAX ? thumb : "" };
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

function Meter({ label, value, need }: { label: string; value: number; need: number }) {
  return (
    <div className="grid grid-cols-[48px_minmax(0,1fr)_40px] items-center gap-2 text-xs text-slate-500">
      {label}
      <span className="relative block h-2 rounded bg-white/10">
        <span className="absolute inset-y-0 left-0 rounded bg-neon-blue" style={{ width: `${value}%` }} />
        <span className="absolute -inset-y-0.5 w-0.5 bg-slate-200" style={{ left: `${need}%` }} />
      </span>
      <span className="text-right text-slate-200 tabular-nums">{value}%</span>
    </div>
  );
}

const IMAGE_LEVELS = Object.entries(LOCK_IMAGE_LEVELS) as Array<[LockImageLevel, (typeof LOCK_IMAGE_LEVELS)[LockImageLevel]]>;

function ImageRules({ value, onChange }: { value: LockImageRule | null; onChange: (rule: LockImageRule | null) => void }) {
  const rule = value ?? LOCK_IMAGE_DEFAULTS;
  const set = (p: Partial<LockImageRule>) => onChange({ ...rule, ...p });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [test, setTest] = useState<{ thumb: string; fp: LockImageFingerprint; name: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const addRef = useRef<HTMLInputElement>(null);
  const need = LOCK_IMAGE_LEVELS[rule.level];
  const verdict: LockImageVerdict | null = value && test ? lockImageMatch(rule, test.fp) : null;

  async function addFiles(files: FileList | File[]) {
    setErr(null);
    setBusy(true);
    const next: LockImagePic[] = [...rule.pics];
    try {
      for (const f of Array.from(files)) {
        if (!f.type.startsWith("image/")) continue;
        if (next.length >= LOCK_IMAGE_MAX_PICS) {
          setErr(`Up to ${LOCK_IMAGE_MAX_PICS} pictures.`);
          break;
        }
        try {
          const { fp, thumb } = await readPicture(f);
          const name = f.name.replace(/\.[^.]+$/, "").slice(0, 60) || "Picture";
          next.push({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, thumb, ...fp });
        } catch (e) {
          setErr(e instanceof Error ? e.message : "Couldn't read that picture.");
        }
      }
      set({ pics: next });
    } finally {
      setBusy(false);
    }
  }

  async function testFile(f: File | undefined) {
    if (!f) return;
    setErr(null);
    try {
      const { fp, thumb } = await readPicture(f);
      setTest({ fp, thumb, name: f.name });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't read that picture.");
    }
  }

  return (
    <div className="pt-4 border-t border-white/5 mb-4">
      <Row label="Image rules" hint="Only pictures that look like the ones you add stay. Every other image is deleted." enabled={!!value} onChange={(on) => onChange(on ? { ...LOCK_IMAGE_DEFAULTS, pics: [] } : null)} />
      {value && (
        <div className="grid gap-4 pt-3">
          <div>
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Allowed pictures</label>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(100px,1fr))] gap-2">
              {rule.pics.map((p) => (
                <div key={p.id} className="relative rounded-lg border border-white/10 bg-base-950 p-1.5">
                  {p.thumb ? <img src={p.thumb} alt="" className="w-full aspect-square object-contain rounded bg-black" /> : <div className="w-full aspect-square rounded bg-black" />}
                  <p className="text-[11px] text-slate-500 truncate mt-1">{p.name}</p>
                  <button
                    type="button"
                    aria-label={`Remove ${p.name}`}
                    onClick={() => set({ pics: rule.pics.filter((x) => x.id !== p.id) })}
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
            <p className="text-xs text-slate-600 mt-1">Up to {LOCK_IMAGE_MAX_PICS}. A posted picture only has to match one of them.</p>
            {rule.pics.length === 0 && <p className="text-xs text-amber-300 mt-1">Add at least one picture. Until then every image posted here is deleted.</p>}
            {err && <p className="text-xs text-rose-400 mt-1">{err}</p>}
          </div>

          <div>
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">How close it has to look</label>
            <div className="flex flex-wrap gap-1.5">
              {IMAGE_LEVELS.map(([level, l]) => (
                <Chip key={level} on={rule.level === level} onClick={() => set({ level })}>
                  {l.name}
                  <span className="block text-[11px] font-normal text-slate-500">{l.about}</span>
                </Chip>
              ))}
            </div>
          </div>

          <div>
            <Row label="Colors must match too" hint="Off: the same picture in other colors still counts" enabled={rule.colors} onChange={(colors) => set({ colors })} />
            <Row label="Allow a caption" hint="Off: the message must be the picture only, no text" enabled={rule.caption} onChange={(caption) => set({ caption })} />
            <Row label="One picture per message" hint="A message with 2 or more pictures is deleted" enabled={rule.onePerMessage} onChange={(onePerMessage) => set({ onePerMessage })} />
          </div>

          <div className="rounded-xl border border-white/10 bg-base-950 p-3">
            <p className="text-xs uppercase tracking-wide text-slate-500 mb-2">Try a picture</p>
            <div className="flex flex-wrap items-start gap-3">
              {test ? <img src={test.thumb} alt="Picture being tested" className="h-24 w-24 rounded-lg object-contain bg-black border border-white/10" /> : <div className="h-24 w-24 rounded-lg border border-dashed border-white/15 grid place-items-center text-[11px] text-slate-600 text-center p-2">No picture</div>}
              <div className="min-w-[180px] flex-1 grid gap-2">
                <label className="neon-button-sm w-fit cursor-pointer">
                  Choose a picture
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => { void testFile(e.target.files?.[0]); e.target.value = ""; }} />
                </label>
                {verdict ? (
                  <>
                    <p className={`text-sm font-semibold ${verdict.ok ? "text-emerald-400" : "text-rose-400"}`} aria-live="polite">
                      {verdict.ok ? "✓ Allowed" : "✕ Deleted"}: {verdict.reason}
                    </p>
                    {verdict.pic && (
                      <div className="grid gap-1.5">
                        <Meter label="Shape" value={verdict.shape} need={need.shape} />
                        {rule.colors && <Meter label="Color" value={verdict.color} need={need.color} />}
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-500">Pick a picture to see if the bot would keep it.</p>
                )}
              </div>
            </div>
            <p className="text-xs text-slate-600 mt-2">The bot checks every picture in a message. If Discord won&apos;t let it download one, that picture is let through.</p>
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

          {value.allowImages && <ImageRules value={value.imageRule ?? null} onChange={(imageRule) => onChange({ imageRule })} />}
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

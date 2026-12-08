"use client";

import { useEffect, useRef, useState } from "react";
import {
  ALERT_EMBED_FIELDS_MAX,
  ALERT_LOCATIONS_MAX,
  ALERT_PANELS_MAX,
  ALERT_PANEL_PARTS_MAX,
  ALERT_PRESETS_MAX,
  alertPanelGrouped,
  alertPanelParts,
  alertPanelPlan,
  ALERT_TAGS,
  defaultAlertEmbed,
  renderAlertEmbed,
  type AlertEmbed,
  type AlertEmbedField,
  ALERT_ROWS_MAX,
  ALERT_ROW_ANSWERS_MAX,
  ALERT_ROW_BUTTONS_MAX,
  ALERT_ROW_PRESETS,
  RAID_ALERT_COLORS,
  alertRowsMissing,
  defaultAlertPresets,
  rowFromPreset,
  type AlertButtonRow,
  type RaidAlertColor,
  type RaidAlertSettings,
} from "@spartacus/shared";
import { api, type EmbedCreatorPresetRow, type RaidAlertsView, type RunStatsView } from "../../../../lib/api";
import { useAutoSave } from "../../../../lib/useAutoSave";
import { setModuleEnabled, useModules } from "../../../../lib/useModules";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { StepFlow, PreviewSheet, type FlowStep, type StepTone } from "../../../../components/ui/StepFlow";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../../../../components/ui/DiscordPreview";
import { SavedEmbedPicker } from "../../../../components/embedCreator/SavedEmbedPicker";
import { EmbedCreatorPreview } from "../../../../components/embedCreator/EmbedCreatorPreview";

// Alert Buttons (was Raid Alerts) as one guided setup: turn on, the rows of
// buttons (Raid, Sale Run, ...), the panel message, who can press, then post.
// Settings save by themselves; the panel in Discord only changes when you tap
// Post / Update.

const label = "text-[11px] uppercase tracking-wider text-slate-500 font-semibold block mb-1.5";
const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const EMBED_COLORS = ["#DA373C", "#FF7A1A", "#FFB547", "#36D399", "#5865F2", "#7B99BC", "#9146FF", "#4B5563"];
const BUTTON_HEX: Record<RaidAlertColor, string> = { red: "#da373c", green: "#248046", blue: "#5865f2", grey: "#4e5058" };
const BUTTON_STYLE: Record<RaidAlertColor, string> = { red: "danger", green: "success", blue: "primary", grey: "secondary" };
const EMOJIS = ["🚨", "💰", "🌾", "⚔️", "🎯", "🆘", "📦", "🔨", "🎮", "🔔", "🛡️", "🔥", ""];
const COOLDOWNS: Array<[number, string]> = [
  [0, "None"],
  [30, "30s"],
  [60, "1 min"],
  [300, "5 min"],
  [600, "10 min"],
  [1800, "30 min"],
];
// What the posted panel depends on. Presets only matter on the dashboard.
const panelShape = (x: RaidAlertSettings) => JSON.stringify({ ...x, presets: null });
const coolText = (s: number) => COOLDOWNS.find(([v]) => v === s)?.[1] ?? "None";

function Chips<T extends string | number>({ value, options, onChange }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(([v, text]) => (
        <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => onChange(v)} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${value === v ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300 hover:border-white/25"}`}>
          {text}
        </button>
      ))}
    </div>
  );
}

// A short list of words (buttons or quick answers) with add and remove.
function WordList({ items, max, len, placeholder, onChange, empty }: { items: string[]; max: number; len: number; placeholder: string; onChange: (v: string[]) => void; empty?: boolean }) {
  return (
    <div className="grid gap-2">
      {items.map((b, i) => (
        <div key={i} className="flex items-center gap-2">
          <input className={`${field} flex-1`} value={b} maxLength={len} placeholder={placeholder} aria-label={`${placeholder} ${i + 1}`} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
          <button type="button" aria-label={`Remove ${b || placeholder}`} disabled={!empty && items.length < 2} onClick={() => onChange(items.filter((_, j) => j !== i))} className="px-2 text-slate-500 hover:text-rose-400 disabled:opacity-30">
            ✕
          </button>
        </div>
      ))}
      {items.length < max ? (
        <button type="button" onClick={() => onChange([...items, ""])} className="justify-self-start text-sm font-semibold text-neon-blue hover:underline">
          + Add
        </button>
      ) : (
        <p className="text-xs text-slate-500">That's the most: {max}.</p>
      )}
    </div>
  );
}

// The buttons of a row, each with its real places. 2+ places = they pick one after tapping.
function ButtonPlaces({ r, tap, onChange }: { r: AlertButtonRow; tap: boolean; onChange: (p: Pick<AlertButtonRow, "buttons" | "locations">) => void }) {
  const locs = r.buttons.map((_, i) => r.locations[i] ?? []);
  const setPlaces = (i: number, list: string[]) => onChange({ buttons: r.buttons, locations: locs.map((l, j) => (j === i ? list : l)) });
  return (
    <div className="grid gap-2.5">
      {r.buttons.map((b, i) => (
        <div key={i} className="grid gap-2 rounded-lg border border-white/10 bg-base-950/60 p-2.5">
          <div className="flex items-center gap-2">
            <input className={`${field} flex-1 font-semibold`} value={b} maxLength={40} placeholder="Button name" aria-label={`Button ${i + 1} name`} onChange={(e) => onChange({ buttons: r.buttons.map((x, j) => (j === i ? e.target.value : x)), locations: locs })} />
            <button type="button" aria-label={`Remove ${b || "button"}`} disabled={r.buttons.length < 2} onClick={() => onChange({ buttons: r.buttons.filter((_, j) => j !== i), locations: locs.filter((_, j) => j !== i) })} className="px-2 text-slate-500 hover:text-rose-400 disabled:opacity-30">
              ✕
            </button>
          </div>
          <div className="grid gap-1.5 pl-1">
            <span className="text-xs text-slate-500">
              📍 Real places{locs[i].length > 1 ? ` (${locs[i].length}, ${tap ? "each is its own button: one tap" : "each is a choice in the list"})` : locs[i].length ? "" : ": none, the alert shows the button name"}
            </span>
            {locs[i].map((p, k) => (
              <div key={k} className="flex items-center gap-2">
                <input className={`${field} flex-1`} value={p} maxLength={100} placeholder="Like Fairfield" aria-label={`${b} place ${k + 1}`} onChange={(e) => setPlaces(i, locs[i].map((x, j) => (j === k ? e.target.value : x)))} />
                <button type="button" aria-label={`Remove ${p || "place"}`} onClick={() => setPlaces(i, locs[i].filter((_, j) => j !== k))} className="px-2 text-slate-500 hover:text-rose-400">
                  ✕
                </button>
              </div>
            ))}
            {locs[i].length < ALERT_LOCATIONS_MAX && (
              <button type="button" onClick={() => setPlaces(i, [...locs[i], ""])} className="justify-self-start text-sm font-semibold text-neon-blue hover:underline">
                + Add a place
              </button>
            )}
          </div>
        </div>
      ))}
      {r.buttons.length < ALERT_ROW_BUTTONS_MAX ? (
        <button type="button" onClick={() => onChange({ buttons: [...r.buttons, ""], locations: [...locs, []] })} className="justify-self-start text-sm font-semibold text-neon-blue hover:underline">
          + Add a button
        </button>
      ) : (
        <p className="text-xs text-slate-500">That's the most: {ALERT_ROW_BUTTONS_MAX}.</p>
      )}
    </div>
  );
}

// The alert message a row posts: title, text, color, fields and the finished look.
// Tapping a tag drops it into the box last clicked.
function AlertEmbedEditor({ r, onChange }: { r: AlertButtonRow; onChange: (e: AlertEmbed) => void }) {
  const e = r.embed;
  const last = useRef<{ el: HTMLInputElement | HTMLTextAreaElement; put: (v: string) => void } | null>(null);
  const set = (p: Partial<AlertEmbed>) => onChange({ ...e, ...p });
  const setField = (i: number, p: Partial<AlertEmbedField>) => set({ fields: e.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) });
  const moveField = (i: number, dir: -1 | 1) => {
    const f = [...e.fields];
    if (!f[i + dir]) return;
    [f[i], f[i + dir]] = [f[i + dir], f[i]];
    set({ fields: f });
  };
  // Remembers the box so a tag can go into it.
  const track = (put: (v: string) => void) => ({ onFocus: (ev: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => (last.current = { el: ev.currentTarget, put }) });
  function addTag(tag: string) {
    const t = last.current;
    if (!t || !document.body.contains(t.el)) return set({ title: `${e.title}${tag}` });
    const s = t.el.selectionStart ?? t.el.value.length;
    const end = t.el.selectionEnd ?? s;
    t.put(t.el.value.slice(0, s) + tag + t.el.value.slice(end));
    requestAnimationFrame(() => {
      t.el.focus();
      t.el.setSelectionRange(s + tag.length, s + tag.length);
    });
  }
  const sw = (title: string, value: boolean, onCh: (v: boolean) => void) => (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm">{title}</span>
      <ToggleSwitch enabled={value} onChange={onCh} label={title} />
    </div>
  );
  return (
    <div className="grid gap-3">
      <div>
        <span className={label}>Tags (tap to add to the box you clicked last)</span>
        <div className="flex flex-wrap gap-1.5">
          {ALERT_TAGS.map(([tag, about]) => (
            <button key={tag} type="button" title={about} onMouseDown={(ev) => ev.preventDefault()} onClick={() => addTag(tag)} className="rounded-full border border-dashed border-white/25 px-2.5 py-1 font-mono text-xs text-slate-300 hover:border-neon-blue hover:text-neon-blue">
              {tag}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-slate-500">{"{location}"} is the place they picked. A line whose tags are all empty is left out.</p>
      </div>
      <div>
        <label className={label}>Title</label>
        <input className={field} value={e.title} maxLength={256} {...track((title) => set({ title }))} onChange={(ev) => set({ title: ev.target.value })} />
      </div>
      <div>
        <label className={label}>Text under the title</label>
        <textarea className={field} rows={2} value={e.description} maxLength={4000} placeholder="Optional. **bold**, *italic*, > quote" {...track((description) => set({ description }))} onChange={(ev) => set({ description: ev.target.value })} />
      </div>
      <div>
        <span className={label}>Side color</span>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={!e.color} onClick={() => set({ color: "" })} className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${!e.color ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300"}`}>
            Same as buttons
          </button>
          {EMBED_COLORS.map((c) => (
            <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={e.color.toUpperCase() === c} onClick={() => set({ color: c.toLowerCase() })} className={`w-8 h-8 rounded-full border-2 ${e.color.toUpperCase() === c ? "border-white" : "border-transparent"} ring-1 ring-black/30`} style={{ background: c }} />
          ))}
          <input type="color" aria-label="Pick any color" value={e.color || BUTTON_HEX[r.color]} onChange={(ev) => set({ color: ev.target.value.toLowerCase() })} className="w-9 h-9 rounded-md bg-transparent border border-white/10 cursor-pointer" />
        </div>
      </div>
      <div>
        <span className={label}>Fields</span>
        <div className="grid gap-2">
          {e.fields.map((f, i) => (
            <div key={i} className={`grid gap-2 rounded-lg border border-white/10 bg-base-950/60 p-2.5 ${f.on ? "" : "opacity-60"}`}>
              <div className="grid gap-2 sm:grid-cols-2">
                <input className={field} value={f.name} maxLength={256} placeholder="Name" aria-label={`Field ${i + 1} name`} {...track((name) => setField(i, { name }))} onChange={(ev) => setField(i, { name: ev.target.value })} />
                <input className={field} value={f.value} maxLength={1024} placeholder="Value, like {location}" aria-label={`Field ${i + 1} value`} {...track((value) => setField(i, { value }))} onChange={(ev) => setField(i, { value: ev.target.value })} />
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <ToggleSwitch enabled={f.on} onChange={(on) => setField(i, { on })} label="Show" /> Show
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <ToggleSwitch enabled={f.inline} onChange={(inline) => setField(i, { inline })} label="Side by side" /> Side by side
                </label>
                <span className="ml-auto flex gap-1">
                  <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => moveField(i, -1)} className="rounded border border-white/10 px-2 py-1 text-xs disabled:opacity-30">
                    ↑
                  </button>
                  <button type="button" aria-label="Move down" disabled={i === e.fields.length - 1} onClick={() => moveField(i, 1)} className="rounded border border-white/10 px-2 py-1 text-xs disabled:opacity-30">
                    ↓
                  </button>
                  <button type="button" aria-label="Delete field" onClick={() => set({ fields: e.fields.filter((_, j) => j !== i) })} className="px-2 text-slate-500 hover:text-rose-400">
                    ✕
                  </button>
                </span>
              </div>
            </div>
          ))}
          {e.fields.length < ALERT_EMBED_FIELDS_MAX && (
            <button type="button" onClick={() => set({ fields: [...e.fields, { name: "New field", value: "", inline: true, on: true }] })} className="justify-self-start text-sm font-semibold text-neon-blue hover:underline">
              + Add a field
            </button>
          )}
        </div>
      </div>
      <div>
        <label className={label}>Footer</label>
        <input className={field} value={e.footer} maxLength={200} placeholder="Optional" {...track((footer) => set({ footer }))} onChange={(ev) => set({ footer: ev.target.value })} />
      </div>
      {sw("Show the time", e.timestamp, (timestamp) => set({ timestamp }))}
      {sw("Ping the row's role above the message", e.ping, (ping) => set({ ping }))}
      {!e.ping && <p className="-mt-2 text-xs text-amber-300">With this off, nobody gets a notification.</p>}
      <div className="grid gap-3 rounded-lg border border-white/10 p-3">
        <p className="text-sm font-semibold">✅ When it's finished</p>
        <div>
          <label className={label}>Finished title</label>
          <input className={field} value={e.doneTitle} maxLength={256} {...track((doneTitle) => set({ doneTitle }))} onChange={(ev) => set({ doneTitle: ev.target.value })} />
        </div>
        <div>
          <label className={label}>Finished text</label>
          <textarea className={field} rows={2} value={e.doneDescription} maxLength={4000} placeholder="Optional" {...track((doneDescription) => set({ doneDescription }))} onChange={(ev) => set({ doneDescription: ev.target.value })} />
        </div>
        {sw("Keep the fields", e.doneKeepFields, (doneKeepFields) => set({ doneKeepFields }))}
      </div>
      <button type="button" onClick={() => onChange(defaultAlertEmbed(r))} className="justify-self-start text-xs text-slate-400 hover:text-slate-200 hover:underline">
        Reset the message to the starting look
      </button>
    </div>
  );
}

// Run stats this month: who called and joined the most alerts (same as /runstats top).
function RunStats({ guildId }: { guildId: string }) {
  const [v, setV] = useState<RunStatsView | null>(null);
  useEffect(() => {
    api.getRunStats(guildId).then(setV).catch(() => setV(null));
  }, [guildId]);
  if (!v) return null;
  return (
    <div className="rounded-lg bg-base-950 px-3 py-2.5">
      <p className="text-sm font-semibold">🏆 Most runs this month</p>
      <p className="text-xs text-slate-500 mb-2">
        {v.alerts} alert{v.alerts === 1 ? "" : "s"} this month{v.snoozed ? ` · ${v.snoozed} member${v.snoozed === 1 ? "" : "s"} snoozed right now` : ""}. Sending an alert or tapping its join button counts as a run. Members see this with /runstats.
      </p>
      {v.top.length ? (
        <ol className="grid gap-1 text-sm">
          {v.top.map((c, n) => (
            <li key={c.userId} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">
                {n + 1}. {v.names[c.userId] ?? c.userId}
              </span>
              <span className="shrink-0 text-slate-400 tabular-nums">
                {c.runs} runs · {c.called} called · {c.joined} joined
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-xs text-slate-400">No runs yet this month.</p>
      )}
    </div>
  );
}

export default function RaidAlertsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const modules = useModules(guildId);
  const on = modules ? (modules.RAID_ALERTS?.enabled ?? false) : false;
  const [view, setView] = useState<RaidAlertsView | null>(null);
  const [d, setD] = useState<RaidAlertSettings | null>(null);
  const [useSaved, setUseSaved] = useState(false);
  const [pressRole, setPressRole] = useState(false);
  const [presets, setPresets] = useState<EmbedCreatorPresetRow[]>([]);
  const [step, setStep] = useState(0);
  const [sel, setSel] = useState(0); // the row being edited
  const [picking, setPicking] = useState(false); // the "add a row" picker
  const [editPreset, setEditPreset] = useState<number | null>(null); // the preset being edited
  const [note, setNote] = useState<string | null>(null);
  const [peek, setPeekRaw] = useState<[number, number]>([0, 0]); // the button whose alert is previewed
  const [peekPlace, setPeekPlace] = useState(0); // which of its places
  const [peekDone, setPeekDone] = useState(false); // preview the finished look
  const setPeek = (p: [number, number]) => (setPeekRaw(p), setPeekPlace(0), setPeekDone(false));
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pid, setPid] = useState<string | null>(null); // the panel being edited (null = none saved yet)
  const [loadKey, setLoadKey] = useState(0); // goes up when another panel is opened
  const [confirmDelete, setConfirmDelete] = useState(false);
  // The settings as they were when the panel was last posted.
  const postedAs = useRef<string | null>(null);

  // Shows a panel from the server.
  function apply(v: RaidAlertsView) {
    setView(v);
    setD(v.settings);
    setPid(v.panelId);
    setUseSaved(!!v.settings.savedEmbedId);
    setPressRole(!!v.settings.pressRoleId);
    postedAs.current = v.posted ? panelShape(v.settings) : null;
    setSel(0);
    setPicking(false);
    setEditPreset(null);
    setPeek([0, 0]);
    setResult(null);
    setConfirmDelete(false);
    setLoadKey((k) => k + 1);
  }

  useEffect(() => {
    api
      .getRaidAlerts(guildId)
      .then(apply)
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load."));
    api.getEmbedCreatorPresets(guildId).then(setPresets).catch(() => null);
  }, [guildId]);

  // Saves this panel. The first save makes the panel, so remember its id.
  async function saveNow() {
    if (!d) return;
    const v = await api.saveRaidAlerts(guildId, d, pid);
    if (!pid && v.panelId) setPid(v.panelId);
    setView((old) => (old ? { ...old, panels: v.panels, panelId: v.panelId } : v));
    return v;
  }
  const saveStatus = useAutoSave(d, saveNow, 900, String(loadKey));

  if (!view || !d) return <p className="text-slate-400">{error ?? "Loading…"}</p>;
  const set = (p: Partial<RaidAlertSettings>) => setD((x) => (x ? { ...x, ...p } : x));
  const setRow = (i: number, p: Partial<AlertButtonRow>) => setD((x) => (x ? { ...x, rows: x.rows.map((r, j) => (j === i ? { ...r, ...p } : r)) } : x));
  const tap = d.style === "tap";
  const si = Math.min(sel, d.rows.length - 1);
  const r = d.rows[si];
  const saved = useSaved ? presets.find((p) => p.id === d.savedEmbedId) : undefined;
  const posted = !!postedAs.current;
  const dirty = posted && postedAs.current !== panelShape(d);
  const missing = [!on && "Turn it on", !d.panelChannelId && "Pick the panel channel", ...alertRowsMissing(d.rows, d.style), useSaved && !d.savedEmbedId && "Pick a saved embed"].filter(Boolean) as string[];

  async function post() {
    setBusy(true);
    setResult(null);
    try {
      const s = await saveNow();
      const v = await api.postRaidAlertPanel(guildId, s?.panelId ?? pid);
      setView(v);
      if (v.panelError) setResult({ ok: false, text: v.panelError });
      else {
        postedAs.current = panelShape(d!);
        setResult({ ok: true, text: posted ? "✓ Panel updated in Discord." : "✓ Panel posted. Go tap a button to try it." });
      }
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "Couldn't post." });
    } finally {
      setBusy(false);
    }
  }

  // Switching panels saves this one first, so nothing is lost or saved into the wrong one.
  async function openPanel(id: string) {
    if (id === pid || busy) return;
    setBusy(true);
    try {
      await saveNow();
      apply(await api.getRaidAlerts(guildId, id));
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "Couldn't open that panel." });
    } finally {
      setBusy(false);
    }
  }
  async function newPanel() {
    setBusy(true);
    try {
      await saveNow();
      apply(await api.createRaidAlertPanel(guildId, `Panel ${(view?.panels.length ?? 0) + 1}`));
      setStep(0);
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "Couldn't make a panel." });
    } finally {
      setBusy(false);
    }
  }
  async function deletePanel() {
    if (!pid) return;
    setBusy(true);
    try {
      apply(await api.deleteRaidAlertPanel(guildId, pid));
      setStep(0);
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "Couldn't delete the panel." });
    } finally {
      setBusy(false);
    }
  }

  function addRow(n: number) {
    const p = d!.presets[n];
    if (d!.rows.length >= ALERT_ROWS_MAX || !p) return;
    set({ rows: [...d!.rows, { ...p, buttons: [...p.buttons], answers: [...p.answers] }] });
    setSel(d!.rows.length);
    setPicking(false);
  }
  function newPreset() {
    if (d!.presets.length >= ALERT_PRESETS_MAX) return;
    set({ presets: [...d!.presets, { ...rowFromPreset(ALERT_ROW_PRESETS[ALERT_ROW_PRESETS.length - 1]), name: "New preset" }] });
    setEditPreset(d!.presets.length);
  }
  function deletePreset(n: number) {
    set({ presets: d!.presets.filter((_, j) => j !== n) });
    setEditPreset(null);
  }
  function resetPresets() {
    // Puts back any of the 10 starting presets that were deleted, and keeps your own.
    const have = new Set(d!.presets.map((p) => p.name.toLowerCase()));
    const back = defaultAlertPresets().filter((p) => !have.has(p.name.toLowerCase()));
    set({ presets: [...d!.presets, ...back].slice(0, ALERT_PRESETS_MAX) });
  }
  function saveAsPreset() {
    const copy = { ...r, name: r.name.trim() || "Preset", buttons: [...r.buttons], answers: [...r.answers] };
    const at = d!.presets.findIndex((p) => p.name.toLowerCase() === copy.name.toLowerCase());
    if (at >= 0) set({ presets: d!.presets.map((p, j) => (j === at ? copy : p)) });
    else if (d!.presets.length < ALERT_PRESETS_MAX) set({ presets: [...d!.presets, copy] });
    setNote(at >= 0 ? `Preset "${copy.name}" updated.` : `Saved as preset "${copy.name}".`);
  }
  function moveRow(dir: -1 | 1) {
    const j = si + dir;
    if (j < 0 || j >= d!.rows.length) return;
    const rows = [...d!.rows];
    [rows[si], rows[j]] = [rows[j], rows[si]];
    set({ rows });
    setSel(j);
  }
  function deleteRow() {
    if (d!.rows.length < 2) return;
    set({ rows: d!.rows.filter((_, j) => j !== si) });
    setSel(Math.max(0, si - 1));
    setPeek([0, 0]);
  }

  const switchRow = (title: string, about: string, value: boolean, onChange: (v: boolean) => void, children?: React.ReactNode) => (
    <div className={`rounded-xl border px-3 py-2.5 grid gap-2 ${value ? "border-neon-blue/30 bg-neon-blue/5" : "border-white/10"}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">{title}</p>
          <p className="text-xs text-slate-500">{about}</p>
        </div>
        <ToggleSwitch enabled={value} onChange={onChange} label={title} />
      </div>
      {value && children}
    </div>
  );

  // ---- Preview ----
  const [pg, pb] = peek;
  const pr = d.rows[pg] ?? d.rows[0];
  const pbase = pr.buttons[pb] || pr.buttons[0] || "Button";
  const pPlaces = (pr.locations[pb] ?? []).filter((p) => p.trim());
  const pplace = (pr.locations[pb] ?? [])[peekPlace]?.trim() || pPlaces[0] || pbase;
  const pe = renderAlertEmbed(
    pr,
    {
      button: pbase,
      location: pplace,
      answer: pr.question ? (pr.answers[pr.answers.length - 1] ?? "Their answer") : "",
      reporter: "@Draven",
      coming: pr.onMyWay ? "@Raz" : "",
      count: "1",
      note: d.style === "ask" ? "Two on the roof" : "",
    },
    peekDone,
  );
  const panelButtons = (
    <div className="mt-2 grid gap-1.5">
      {d.rows.map((row, g) => (
        <DiscordButtonRow key={g}>
          {tap ? (
            row.buttons.map((b, i) => (
              <span key={i} role="button" tabIndex={0} title="Preview this alert" onClick={() => setPeek([g, i])} onKeyDown={(e) => e.key === "Enter" && setPeek([g, i])} className="cursor-pointer">
                <DiscordButton emoji={row.emoji || undefined} label={b || "Button"} style={BUTTON_STYLE[row.color]} />
              </span>
            ))
          ) : (
            <span role="button" tabIndex={0} onClick={() => setPeek([g, 0])} onKeyDown={(e) => e.key === "Enter" && setPeek([g, 0])} className="cursor-pointer">
              <DiscordButton emoji={row.emoji || undefined} label={row.name} style={BUTTON_STYLE[row.color]} />
            </span>
          )}
        </DiscordButtonRow>
      ))}
    </div>
  );
  const rowFields = d.rows.length > 1 ? d.rows.map((row) => ({ name: `${row.emoji} ${row.name}`.trim(), value: row.roleId ? "Pings @role" : "No role yet", inline: true })) : undefined;
  // The grouped panel: a heading per button and one button per place, so one tap sends.
  const grouped = alertPanelGrouped(d.rows, d.style);
  const parts = grouped ? alertPanelParts(d.rows) : 0;
  const groupedPanel = (
    <DiscordMessage>
      <div className="grid max-w-[460px] gap-2 rounded-lg border-l-4 bg-[#2b2d31] px-4 py-3" style={{ borderColor: d.embedColor }}>
        <div>
          <p className="text-lg font-bold text-[#f2f3f5]">{useSaved ? (saved?.name ?? "Your saved embed") : d.panelTitle}</p>
          <p className="text-sm whitespace-pre-wrap">{useSaved ? "The title and text come from your saved embed." : d.panelText}</p>
        </div>
        {alertPanelPlan(d.rows).map((s) => {
          const row = d.rows[s.g];
          return (
            <div key={s.g} className="grid gap-2">
              {d.rows.length > 1 && (
                <>
                  <hr className="border-white/15" />
                  <p className="font-bold text-[#f2f3f5]">
                    {row.emoji} {row.name}
                  </p>
                </>
              )}
              {s.groups.map((grp, k) => (
                <div key={k} className="grid gap-1.5">
                  {(grp.heading || d.rows.length === 1) && <hr className="border-white/10" />}
                  {grp.heading && (
                    <p className="text-sm text-[#dbdee1]">
                      <b className="text-[#f2f3f5]">
                        {row.emoji} {grp.heading}
                      </b>
                      {grp.places > 1 && <span className="text-[#949ba4]"> · {grp.places} places</span>}
                    </p>
                  )}
                  {grp.lines.map((line, n) => (
                    <DiscordButtonRow key={n}>
                      {line.map((x, m) =>
                        x.other ? (
                          <DiscordButton key={m} emoji="✏️" label="Other" style="secondary" />
                        ) : (
                          <span key={m} role="button" tabIndex={0} title="Preview this alert" onClick={() => (setPeekRaw([s.g, x.b]), setPeekPlace(x.place ?? 0), setPeekDone(false))} onKeyDown={(e) => e.key === "Enter" && (setPeekRaw([s.g, x.b]), setPeekPlace(x.place ?? 0))} className={`cursor-pointer rounded ${pg === s.g && pb === x.b && (x.place ?? 0) === peekPlace ? "ring-2 ring-white/70" : ""}`}>
                            <DiscordButton emoji={grp.heading ? (x.place === null ? row.emoji || "📍" : "📍") : row.emoji || undefined} label={x.label || "Place"} style={BUTTON_STYLE[row.color]} />
                          </span>
                        ),
                      )}
                    </DiscordButtonRow>
                  ))}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </DiscordMessage>
  );
  const previews = (
    <div className="grid gap-4">
      <div>
        <p className="text-xs text-slate-500 mb-1.5">🚨 The panel. {grouped ? "Each place is its own button: one tap sends the alert. Tap one to preview it." : "Tap a button to preview its alert."}</p>
        {grouped && parts > ALERT_PANEL_PARTS_MAX && <p className="mb-1.5 text-xs text-rose-400">Too many place buttons for one panel ({parts} of {ALERT_PANEL_PARTS_MAX} parts). Remove some places, or move a row to a new panel.</p>}
        {grouped ? groupedPanel : saved ? (
          <EmbedCreatorPreview guildId={guildId} state={saved.data} extra={panelButtons} />
        ) : (
          <DiscordMessage>
            {useSaved ? <p className="text-xs text-slate-500">Pick a saved embed to see it here.</p> : <DiscordEmbed color={d.embedColor} title={d.panelTitle} description={d.panelText} fields={rowFields} />}
            {panelButtons}
          </DiscordMessage>
        )}
      </div>
      {!tap && pPlaces.length > 1 && (
        <div>
          <p className="text-xs text-slate-500 mb-1.5">📍 In Ask first, each place is its own choice in the dropdown. Tap one to preview it.</p>
          <DiscordButtonRow>
            {pPlaces.map((p, k) => (
              <span key={k} role="button" tabIndex={0} onClick={() => (setPeekPlace(k), setPeekDone(false))} onKeyDown={(e) => e.key === "Enter" && setPeekPlace(k)} className={`cursor-pointer rounded ${k === peekPlace ? "ring-2 ring-white/70" : ""}`}>
                <DiscordButton emoji="📍" label={`${pbase} · ${p || "Place"}`} style="secondary" />
              </span>
            ))}
          </DiscordButtonRow>
        </div>
      )}
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className="text-xs text-slate-500">📣 {peekDone ? "After someone taps finish" : `The alert for ${pplace}`}</p>
          <button type="button" onClick={() => setPeekDone((v) => !v)} className="text-xs font-semibold text-neon-blue hover:underline">
            {peekDone ? "Show it live" : "Show it finished"}
          </button>
        </div>
        <DiscordMessage content={pr.embed.ping ? "@your role" : undefined}>
          <DiscordEmbed color={pe.color} title={pe.title} description={pe.description} fields={pe.fields} footer={pe.footer || null} timestamp={pe.timestamp} />
          {!peekDone && (
            <div className="mt-2">
              <DiscordButtonRow>
                {pr.onMyWay && <DiscordButton label={`${pr.joinLabel} (1)`} style="primary" />}
                <span role="button" tabIndex={0} title="Preview the finished look" onClick={() => setPeekDone(true)} onKeyDown={(e) => e.key === "Enter" && setPeekDone(true)} className="cursor-pointer">
                  <DiscordButton emoji="✅" label={pr.doneLabel} style="success" />
                </span>
              </DiscordButtonRow>
            </div>
          )}
        </DiscordMessage>
      </div>
    </div>
  );

  // ---- The row editor ----
  const rowTabs = (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Button rows">
      {d.rows.map((row, i) => (
        <button key={i} type="button" role="tab" aria-selected={i === si} onClick={() => (setSel(i), setPicking(false), setEditPreset(null), setNote(null))} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${i === si && !picking && editPreset === null ? "border-white/60 bg-white/5" : "border-white/10 text-slate-300 hover:border-white/25"}`}>
          <span className="w-3 h-3 rounded-full" style={{ background: BUTTON_HEX[row.color] }} />
          {row.emoji} {row.name}
          {alertRowsMissing([row]).length > 0 && <span className="text-rose-400" title="Needs a role or channel">•</span>}
        </button>
      ))}
      <button type="button" aria-pressed={picking} onClick={() => (setPicking((v) => !v), setEditPreset(null), setNote(null))} className={`rounded-lg border border-dashed px-3 py-2 text-sm font-semibold ${picking ? "border-neon-blue text-neon-blue" : "border-white/20 text-slate-400 hover:border-white/40"}`}>
          {d.rows.length < ALERT_ROWS_MAX ? "+ Add a row" : "Presets"}
        </button>
    </div>
  );

  const presetPicker = (
    <div className="grid gap-3">
      <p className="text-sm text-slate-400">Tap a preset to add it as a row. Edit or delete presets to make the list yours.</p>
      {d.presets.length === 0 && <p className="rounded-lg border border-dashed border-white/15 p-3 text-sm text-slate-400">No presets. Make a new one, or bring back the 10 starting ones.</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        {d.presets.map((p, n) => (
          <div key={n} className="flex items-stretch rounded-lg border border-white/10 bg-base-950 hover:border-white/30">
            <button type="button" disabled={d.rows.length >= ALERT_ROWS_MAX} onClick={() => addRow(n)} title="Add as a row" className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2.5 text-left disabled:opacity-40">
              <span className="w-3 h-3 shrink-0 rounded-full" style={{ background: BUTTON_HEX[p.color] }} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">
                  {p.emoji} {p.name}
                </span>
                <span className="block truncate text-xs text-slate-500">{p.buttons.join(", ")}</span>
              </span>
            </button>
            <button type="button" aria-label={`Edit ${p.name}`} onClick={() => setEditPreset(n)} className="shrink-0 px-2.5 text-xs font-semibold text-neon-blue hover:underline">
              Edit
            </button>
            <button type="button" aria-label={`Delete ${p.name}`} onClick={() => deletePreset(n)} className="shrink-0 px-2.5 text-slate-500 hover:text-rose-400">
              ✕
            </button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {d.presets.length < ALERT_PRESETS_MAX && (
          <button type="button" onClick={newPreset} className="rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold hover:border-white/40">
            + New preset
          </button>
        )}
        <button type="button" onClick={resetPresets} className="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-400 hover:border-white/30">
          Bring back the 10 starting presets
        </button>
      </div>
      {d.rows.length >= ALERT_ROWS_MAX && <p className="text-xs text-slate-500">The panel is full ({ALERT_ROWS_MAX} rows). Delete a row to add another.</p>}
    </div>
  );
  // One editor for both a row and a preset. "extra" holds the buttons at the bottom.
  const editorFor = (r: AlertButtonRow, ch: (p: Partial<AlertButtonRow>) => void, extra: React.ReactNode) => (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label}>Row name</label>
          <input className={field} value={r.name} maxLength={40} onChange={(e) => ch({ name: e.target.value })} />
        </div>
        <div>
          <span className={label}>Button color</span>
          <div className="flex flex-wrap gap-2">
            {RAID_ALERT_COLORS.map((c) => (
              <button key={c} type="button" aria-label={`${c} buttons`} aria-pressed={r.color === c} onClick={() => ch({ color: c })} className={`w-9 h-9 rounded-lg border-2 ${r.color === c ? "border-white" : "border-transparent"} ring-1 ring-black/30`} style={{ background: BUTTON_HEX[c] }} />
            ))}
          </div>
        </div>
      </div>
      <div>
        <span className={label}>Emoji on the buttons</span>
        <div className="flex flex-wrap gap-1.5">
          {EMOJIS.map((e) => (
            <button key={e || "none"} type="button" aria-pressed={r.emoji === e} onClick={() => ch({ emoji: e })} className={`h-9 min-w-9 rounded-lg border px-2 text-base ${r.emoji === e ? "border-neon-blue bg-neon-blue/10" : "border-white/10 hover:border-white/25"}`}>
              {e || <span className="text-xs text-slate-400">None</span>}
            </button>
          ))}
        </div>
      </div>
      <div>
        <span className={label}>{tap ? `Buttons and their real places (up to ${ALERT_ROW_BUTTONS_MAX} buttons)` : "Choices in the dropdown and their real places"}</span>
        <ButtonPlaces r={r} tap={tap} onChange={ch} />
      </div>
      {switchRow("✏️ Let them type a place", "Adds an Other button to type a place that isn't on the list.", r.askLocation, (askLocation) => ch({ askLocation }))}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label}>Role to ping</label>
          <RoleSelect guildId={guildId} value={r.roleId} onChange={(id) => ch({ roleId: id || null })} placeholder="Pick a role, like @Defenders" />
        </div>
        <div>
          <label className={label}>Alerts channel</label>
          <ChannelSelect guildId={guildId} value={r.alertChannelId} onChange={(id) => ch({ alertChannelId: id || null })} placeholder="Pick a channel, like #raid-alerts" />
        </div>
      </div>
      <p className="-mt-2 text-xs text-slate-500">If the role can't be mentioned by everyone, Spartacus needs the Mention All Roles permission.</p>
      <details className="group rounded-xl border border-white/10 px-3 py-2.5">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-sm font-semibold">📣 The alert message</span>
            <span className="block text-xs text-slate-500">Title, text, color, fields and the finished look. The preview shows it.</span>
          </span>
          <span className="text-slate-400 group-open:rotate-180">▾</span>
        </summary>
        <div className="mt-3">
          <AlertEmbedEditor r={r} onChange={(embed) => ch({ embed })} />
        </div>
      </details>
      {switchRow("❓ Ask a quick question", tap ? "After the tap, they pick an answer, like how many raiders." : "The form asks it, like how many raiders.", !!r.question, (v) => ch({ question: v ? "How many" : "", answers: v ? (r.answers.length ? r.answers : ["1-2", "3-5", "6+"]) : r.answers }), (
        <div className="grid gap-3">
          <input className={field} value={r.question} maxLength={40} placeholder="Raiders" aria-label="Question" onChange={(e) => ch({ question: e.target.value })} />
          <div>
            <span className={label}>Quick answers</span>
            <WordList items={r.answers} max={ALERT_ROW_ANSWERS_MAX} len={20} placeholder="Answer" empty onChange={(answers) => ch({ answers })} />
          </div>
        </div>
      ))}
      {switchRow("🛡️ Join button", "Others tap it so everyone sees who's coming.", r.onMyWay, (onMyWay) => ch({ onMyWay }), (
        <input className={field} value={r.joinLabel} maxLength={40} aria-label="Join button text" onChange={(e) => ch({ joinLabel: e.target.value })} />
      ))}
      <div>
        <label className={label}>Finish button text</label>
        <input className={field} value={r.doneLabel} maxLength={40} placeholder="Raid over" onChange={(e) => ch({ doneLabel: e.target.value })} />
      </div>
      {switchRow("↩️ Undo", "Whoever sent the alert can take it back for 15 seconds.", r.undo, (undo) => ch({ undo }))}
      <div>
        <span className={label}>Cooldown per button</span>
        <Chips value={r.cooldownSeconds} options={COOLDOWNS} onChange={(cooldownSeconds) => ch({ cooldownSeconds })} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">{extra}</div>
    </div>
  );

  const btn = "rounded-lg border border-white/10 px-3 py-2 text-sm disabled:opacity-30";
  const rowEditor =
    r &&
    editorFor(
      r,
      (p) => setRow(si, p),
      <>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={si === 0} onClick={() => moveRow(-1)} className={btn}>
            ↑ Move up
          </button>
          <button type="button" disabled={si === d.rows.length - 1} onClick={() => moveRow(1)} className={btn}>
            ↓ Move down
          </button>
          <button type="button" disabled={d.presets.length >= ALERT_PRESETS_MAX && !d.presets.some((p) => p.name.toLowerCase() === r.name.trim().toLowerCase())} onClick={saveAsPreset} className={btn}>
            💾 Save as preset
          </button>
        </div>
        <button type="button" disabled={d.rows.length < 2} onClick={deleteRow} className="rounded-lg border border-rose-500/30 px-3 py-2 text-sm text-rose-300 disabled:opacity-30">
          Delete row
        </button>
        {note && <p className="w-full text-xs text-emerald-400">{note}</p>}
      </>,
    );
  const ep = editPreset !== null ? d.presets[editPreset] : undefined;
  const presetEditor =
    ep &&
    editorFor(
      ep,
      (p) => setD((x) => (x ? { ...x, presets: x.presets.map((q, j) => (j === editPreset ? { ...q, ...p } : q)) } : x)),
      <>
        <button type="button" onClick={() => setEditPreset(null)} className="rounded-lg bg-neon-blue/15 px-3 py-2 text-sm font-semibold text-neon-blue">
          ✓ Done
        </button>
        <button type="button" onClick={() => deletePreset(editPreset!)} className="rounded-lg border border-rose-500/30 px-3 py-2 text-sm text-rose-300">
          Delete preset
        </button>
      </>,
    );
  // ---- Steps ----
  const summary: Array<[string, string, number]> = [
    ["🔌 Turned on", on ? `Yes · panel in ${d.panelChannelId ? "your channel" : "no channel yet"}` : "No", 0],
    ["🧱 Rows", d.rows.map((row) => `${row.emoji} ${row.name} (${row.buttons.length})`.trim()).join(" · "), 1],
    ["🎨 Panel message", useSaved ? (saved ? `Saved embed: ${saved.name}` : "No saved embed picked") : d.panelTitle, 2],
    ["🔒 Who can press", d.pressRoleId ? "One role" : "Everyone", 3],
  ];

  const tones: Record<string, StepTone | undefined> = {
    on: !on || !d.panelChannelId ? "bad" : undefined,
    rows: alertRowsMissing(d.rows, d.style).length ? "bad" : d.rows.some((row) => row.buttons.some((b) => !b.trim())) ? "warn" : undefined,
    msg: useSaved && !d.savedEmbedId ? "bad" : undefined,
  };

  const steps: FlowStep[] = [
    {
      id: "on",
      icon: "🔌",
      name: "Turn on",
      what: "Turns Alert Buttons on and picks the channel where the buttons are posted. Pick a channel everyone can see.",
      body: (
        <>
          {switchRow("🚨 Alert Buttons", "When it's off, the buttons stop working.", on, (v) => void setModuleEnabled(guildId, "RAID_ALERTS", v).catch(() => null))}
          <div>
            <label className={label}>Panel name</label>
            <input className={field} value={d.name} maxLength={60} placeholder="Like Raids or Trading" onChange={(e) => set({ name: e.target.value })} />
            <p className="mt-1 text-xs text-slate-500">Only shown here, to tell your panels apart. Each panel has its own channel, rows and message.</p>
          </div>
          <div>
            <label className={label}>Panel channel</label>
            <ChannelSelect guildId={guildId} value={d.panelChannelId} onChange={(id) => set({ panelChannelId: id || null })} placeholder="Pick a channel, like #clan-panel" />
          </div>
          <div>
            <span className={label}>Style</span>
            <Chips
              value={d.style}
              options={[
                ["tap", "⚡ One tap"],
                ["ask", "📝 Ask first"],
              ]}
              onChange={(style) => set({ style })}
            />
            <p className="mt-1.5 text-xs text-slate-500">{tap ? "Fastest. Every choice is its own button, and a tap pings right away." : "One button per row. It asks which one, the question and a note, then pings."}</p>
          </div>
          {pid && (
            <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
              {confirmDelete ? (
                <>
                  <span className="text-sm text-rose-300">Delete {d.name} and its message in Discord?</span>
                  <button type="button" disabled={busy} onClick={() => void deletePanel()} className="rounded-lg bg-rose-500/20 px-3 py-2 text-sm font-semibold text-rose-200 disabled:opacity-50">
                    Yes, delete
                  </button>
                  <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg border border-white/10 px-3 py-2 text-sm">
                    Keep it
                  </button>
                </>
              ) : (
                <button type="button" onClick={() => setConfirmDelete(true)} className="rounded-lg border border-rose-500/30 px-3 py-2 text-sm text-rose-300">
                  Delete this panel
                </button>
              )}
            </div>
          )}
        </>
      ),
    },
    {
      id: "rows",
      icon: "🧱",
      name: "Rows",
      what: `Each row is its own set of buttons, like red Raid buttons and green Sale Run buttons under them. Every row pings its own role in its own channel. Up to ${ALERT_ROWS_MAX} rows.`,
      body: (
        <>
          {rowTabs}
          {ep ? (
            <>
              <p className="text-sm text-slate-400">
                Editing the preset <b className="text-slate-200">{ep.name}</b>. Changes only affect rows you add from it later.
              </p>
              {presetEditor}
            </>
          ) : picking ? (
            presetPicker
          ) : (
            rowEditor
          )}
        </>
      ),
    },
    {
      id: "msg",
      icon: "🎨",
      name: "Panel message",
      what: "The message that sits above the buttons. Build it here, or use one you saved in the Embed Creator.",
      body: (
        <>
          <Chips
            value={useSaved ? "saved" : "build"}
            options={[
              ["build", "🎨 Build here"],
              ["saved", "🗂️ Use a saved embed"],
            ]}
            onChange={(v) => {
              setUseSaved(v === "saved");
              if (v === "build") set({ savedEmbedId: null });
            }}
          />
          {useSaved ? (
            <SavedEmbedPicker
              guildId={guildId}
              value={d.savedEmbedId}
              bare
              onChange={(id) => {
                set({ savedEmbedId: id });
                api.getEmbedCreatorPresets(guildId).then(setPresets).catch(() => null);
              }}
            />
          ) : (
            <>
              <div>
                <label className={label}>Title</label>
                <input className={field} value={d.panelTitle} maxLength={256} onChange={(e) => set({ panelTitle: e.target.value })} />
              </div>
              <div>
                <label className={label}>Text</label>
                <textarea className={field} rows={3} value={d.panelText} maxLength={2000} onChange={(e) => set({ panelText: e.target.value })} />
              </div>
              <div>
                <span className={label}>Embed color</span>
                <div className="flex flex-wrap items-center gap-2">
                  {EMBED_COLORS.map((c) => (
                    <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={d.embedColor.toUpperCase() === c} onClick={() => set({ embedColor: c.toLowerCase() })} className={`w-8 h-8 rounded-full border-2 ${d.embedColor.toUpperCase() === c ? "border-white" : "border-transparent"} ring-1 ring-black/30`} style={{ background: c }} />
                  ))}
                  <input type="color" aria-label="Pick any color" value={d.embedColor} onChange={(e) => set({ embedColor: e.target.value.toLowerCase() })} className="w-9 h-9 rounded-md bg-transparent border border-white/10 cursor-pointer" />
                </div>
              </div>
              {d.rows.length > 1 && <p className="text-xs text-slate-500">With more than one row, the panel lists each row and the role it pings.</p>}
            </>
          )}
        </>
      ),
    },
    {
      id: "rules",
      icon: "🔒",
      name: "Who can press",
      optional: true,
      what: "Everyone can use the buttons, or only one role. Cooldown, undo and the join button are set per row.",
      body: (
        <>
          {switchRow("🔒 Only one role can press", "Off lets everyone use the buttons.", pressRole, (v) => {
            setPressRole(v);
            if (!v) set({ pressRoleId: null });
          }, <RoleSelect guildId={guildId} value={d.pressRoleId} onChange={(id) => set({ pressRoleId: id || null })} placeholder="Pick who can press" />)}
          {switchRow("😴 Snooze pings button", "A button under the panel that stops a member's alert pings for 2 hours, 8 hours or until tomorrow. It takes their ping roles off and gives them back when the time is up. /snooze works too.", d.snooze !== false, (v) => set({ snooze: v }))}
        </>
      ),
    },
    {
      id: "post",
      icon: "📤",
      name: "Post it",
      what: "Check everything, then post the panel. Changing a setting later? Come back here and tap Update panel.",
      body: (
        <>
          <ul className="grid gap-1.5">
            {summary.map(([name, value, n]) => (
              <li key={name} className="flex items-start justify-between gap-3 rounded-lg bg-base-950 px-3 py-2">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{name}</span>
                  <span className="block text-xs text-slate-400 break-words">{value}</span>
                </span>
                <button type="button" onClick={() => setStep(n)} className="shrink-0 text-xs font-semibold text-neon-blue hover:underline">
                  Edit
                </button>
              </li>
            ))}
          </ul>
          <ul className="grid gap-1 text-xs text-slate-400">
            {d.rows.map((row, i) => (
              <li key={i}>
                {row.emoji} {row.name}: cooldown {coolText(row.cooldownSeconds)} · undo {row.undo ? "on" : "off"} · join button {row.onMyWay ? "on" : "off"}
              </li>
            ))}
          </ul>
          {missing.length > 0 && <p className="text-xs text-rose-400">Before posting: {missing.join(", ")}.</p>}
          {dirty && <p className="text-xs text-amber-300">⚠ Changes not posted yet. Tap Update panel.</p>}
          {result && <p className={`text-xs ${result.ok ? "text-emerald-400" : "text-rose-400"}`}>{result.text}</p>}
          <RunStats guildId={guildId} />
        </>
      ),
    },
  ].map((s) => ({ ...s, tone: tones[s.id] }));

  const status = missing.length
    ? { tone: "bad" as const, text: `⚠ ${missing[0]}` }
    : saveStatus === "error"
      ? { tone: "bad" as const, text: "⚠ Couldn't save. Check your connection." }
      : saveStatus === "pending" || saveStatus === "saving"
        ? { tone: "dirty" as const, text: "Saving…" }
        : dirty
          ? { tone: "dirty" as const, text: "Changes not posted" }
          : posted
            ? { tone: "ok" as const, text: "✓ Posted and up to date" }
            : { tone: "idle" as const, text: "Saved. Not posted yet." };

  return (
    <div>
      <ModuleHeader guildId={guildId} moduleKey="RAID_ALERTS" title="Alert Buttons" description="Rows of buttons in one Discord panel, like Raid and Sale Run. One tap pings that row's role." />
      <div className="mb-4 flex flex-wrap items-center gap-2" role="tablist" aria-label="Panels">
        <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-slate-500">Panels</span>
        {(view.panels.length ? view.panels : [{ id: "", name: d.name, posted: false }]).map((p) => {
          const current = p.id === (pid ?? "");
          return (
            <button key={p.id || "new"} type="button" role="tab" aria-selected={current} disabled={busy} onClick={() => p.id && void openPanel(p.id)} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-60 ${current ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300 hover:border-white/25"}`}>
              <span className={`h-2 w-2 rounded-full ${p.posted ? "bg-emerald-400" : "bg-slate-500"}`} title={p.posted ? "Posted" : "Not posted yet"} />
              {current ? d.name : p.name}
            </button>
          );
        })}
        {view.panels.length < ALERT_PANELS_MAX && (
          <button type="button" disabled={busy || !pid} title={!pid ? "Set up this panel first" : undefined} onClick={() => void newPanel()} className="rounded-lg border border-dashed border-white/20 px-3 py-2 text-sm font-semibold text-slate-400 hover:border-white/40 disabled:opacity-40">
            + New panel
          </button>
        )}
      </div>
      <div className="grid grid-cols-1 gap-5 items-start xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,1fr)]">
        <StepFlow
          steps={steps}
          step={Math.min(step, steps.length - 1)}
          setStep={setStep}
          status={status}
          onPreview={() => setSheet(true)}
          finish={{
            label: busy ? "Posting…" : posted ? "Update panel" : "Post the panel",
            disabled: busy || missing.length > 0,
            title: missing[0],
            onClick: () => void post(),
          }}
        />
        <aside className="hidden xl:block xl:sticky xl:top-4 rounded-xl border border-white/10 bg-base-900/60 p-4">
          <p className="font-medium mb-3">👁 Preview in Discord</p>
          {previews}
        </aside>
        <PreviewSheet open={sheet} onClose={() => setSheet(false)}>
          {previews}
        </PreviewSheet>
      </div>
      {view.recent > 0 && <p className="mt-4 text-xs text-slate-500">🚨 {view.recent} alert{view.recent === 1 ? "" : "s"} in the last 7 days.</p>}
    </div>
  );
}

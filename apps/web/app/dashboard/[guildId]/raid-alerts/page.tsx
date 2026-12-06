"use client";

import { useEffect, useRef, useState } from "react";
import {
  ALERT_ROWS_MAX,
  ALERT_ROW_ANSWERS_MAX,
  ALERT_ROW_BUTTONS_MAX,
  ALERT_ROW_PRESETS,
  RAID_ALERT_COLORS,
  alertRowsMissing,
  rowFromPreset,
  type AlertButtonRow,
  type RaidAlertColor,
  type RaidAlertSettings,
} from "@spartacus/shared";
import { api, type EmbedCreatorPresetRow, type RaidAlertsView } from "../../../../lib/api";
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
  const [peek, setPeek] = useState<[number, number]>([0, 0]); // the button whose alert is previewed
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The settings as they were when the panel was last posted.
  const postedAs = useRef<string | null>(null);

  useEffect(() => {
    api
      .getRaidAlerts(guildId)
      .then((v) => {
        setView(v);
        setD(v.settings);
        setUseSaved(!!v.settings.savedEmbedId);
        setPressRole(!!v.settings.pressRoleId);
        if (v.posted) postedAs.current = JSON.stringify(v.settings);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load."));
    api.getEmbedCreatorPresets(guildId).then(setPresets).catch(() => null);
  }, [guildId]);

  const saveStatus = useAutoSave(d, async () => {
    if (d) await api.saveRaidAlerts(guildId, d);
  }, 900);

  if (!view || !d) return <p className="text-slate-400">{error ?? "Loading…"}</p>;
  const set = (p: Partial<RaidAlertSettings>) => setD((x) => (x ? { ...x, ...p } : x));
  const setRow = (i: number, p: Partial<AlertButtonRow>) => setD((x) => (x ? { ...x, rows: x.rows.map((r, j) => (j === i ? { ...r, ...p } : r)) } : x));
  const tap = d.style === "tap";
  const si = Math.min(sel, d.rows.length - 1);
  const r = d.rows[si];
  const saved = useSaved ? presets.find((p) => p.id === d.savedEmbedId) : undefined;
  const posted = !!postedAs.current;
  const dirty = posted && postedAs.current !== JSON.stringify(d);
  const missing = [!on && "Turn it on", !d.panelChannelId && "Pick the panel channel", ...alertRowsMissing(d.rows), useSaved && !d.savedEmbedId && "Pick a saved embed"].filter(Boolean) as string[];

  async function post() {
    setBusy(true);
    setResult(null);
    try {
      await api.saveRaidAlerts(guildId, d!);
      const v = await api.postRaidAlertPanel(guildId);
      setView(v);
      if (v.panelError) setResult({ ok: false, text: v.panelError });
      else {
        postedAs.current = JSON.stringify(d);
        setResult({ ok: true, text: posted ? "✓ Panel updated in Discord." : "✓ Panel posted. Go tap a button to try it." });
      }
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "Couldn't post." });
    } finally {
      setBusy(false);
    }
  }

  function addRow(n: number) {
    if (d!.rows.length >= ALERT_ROWS_MAX) return;
    set({ rows: [...d!.rows, rowFromPreset(ALERT_ROW_PRESETS[n])] });
    setSel(d!.rows.length);
    setPicking(false);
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
  const previews = (
    <div className="grid gap-4">
      <div>
        <p className="text-xs text-slate-500 mb-1.5">🚨 The panel. Tap a button to preview its alert.</p>
        {saved ? (
          <EmbedCreatorPreview guildId={guildId} state={saved.data} extra={panelButtons} />
        ) : (
          <DiscordMessage>
            {useSaved ? <p className="text-xs text-slate-500">Pick a saved embed to see it here.</p> : <DiscordEmbed color={d.embedColor} title={d.panelTitle} description={d.panelText} fields={rowFields} />}
            {panelButtons}
          </DiscordMessage>
        )}
      </div>
      <div>
        <p className="text-xs text-slate-500 mb-1.5">📣 When someone taps {pbase}</p>
        <DiscordMessage content="@your role">
          <DiscordEmbed
            color={BUTTON_HEX[pr.color]}
            title={`${pr.emoji} ${pr.title.replaceAll("{button}", pbase)}`.trim()}
            fields={[
              { name: pr.spotLabel, value: pbase, inline: true },
              ...(pr.question ? [{ name: pr.question, value: pr.answers[1] ?? pr.answers[0] ?? "Their answer", inline: true }] : []),
              { name: "Reported by", value: "@Draven", inline: true },
              ...(pr.onMyWay ? [{ name: pr.joinLabel, value: "Nobody yet" }] : []),
            ]}
          />
          <div className="mt-2">
            <DiscordButtonRow>
              {pr.onMyWay && <DiscordButton label={`${pr.joinLabel} (0)`} style="primary" />}
              <DiscordButton emoji="✅" label={pr.doneLabel} style="success" />
            </DiscordButtonRow>
          </div>
        </DiscordMessage>
      </div>
    </div>
  );

  // ---- The row editor ----
  const rowTabs = (
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Button rows">
      {d.rows.map((row, i) => (
        <button key={i} type="button" role="tab" aria-selected={i === si} onClick={() => (setSel(i), setPicking(false))} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${i === si && !picking ? "border-white/60 bg-white/5" : "border-white/10 text-slate-300 hover:border-white/25"}`}>
          <span className="w-3 h-3 rounded-full" style={{ background: BUTTON_HEX[row.color] }} />
          {row.emoji} {row.name}
          {alertRowsMissing([row]).length > 0 && <span className="text-rose-400" title="Needs a role or channel">•</span>}
        </button>
      ))}
      {d.rows.length < ALERT_ROWS_MAX && (
        <button type="button" aria-pressed={picking} onClick={() => setPicking((v) => !v)} className={`rounded-lg border border-dashed px-3 py-2 text-sm font-semibold ${picking ? "border-neon-blue text-neon-blue" : "border-white/20 text-slate-400 hover:border-white/40"}`}>
          + Add a row
        </button>
      )}
    </div>
  );

  const presetPicker = (
    <div>
      <p className="text-sm text-slate-400 mb-2">Pick a starting point. You can change everything after.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {ALERT_ROW_PRESETS.map((p, n) => (
          <button key={p.name} type="button" onClick={() => addRow(n)} className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-base-950 px-3 py-2.5 text-left hover:border-white/30">
            <span className="w-3 h-3 shrink-0 rounded-full" style={{ background: BUTTON_HEX[p.color] }} />
            <span className="min-w-0">
              <span className="block text-sm font-semibold">
                {p.emoji} {p.name}
              </span>
              <span className="block truncate text-xs text-slate-500">{p.buttons.join(", ")}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );

  const rowEditor = r && (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label}>Row name</label>
          <input className={field} value={r.name} maxLength={40} onChange={(e) => setRow(si, { name: e.target.value })} />
        </div>
        <div>
          <span className={label}>Button color</span>
          <div className="flex flex-wrap gap-2">
            {RAID_ALERT_COLORS.map((c) => (
              <button key={c} type="button" aria-label={`${c} buttons`} aria-pressed={r.color === c} onClick={() => setRow(si, { color: c })} className={`w-9 h-9 rounded-lg border-2 ${r.color === c ? "border-white" : "border-transparent"} ring-1 ring-black/30`} style={{ background: BUTTON_HEX[c] }} />
            ))}
          </div>
        </div>
      </div>
      <div>
        <span className={label}>Emoji on the buttons</span>
        <div className="flex flex-wrap gap-1.5">
          {EMOJIS.map((e) => (
            <button key={e || "none"} type="button" aria-pressed={r.emoji === e} onClick={() => setRow(si, { emoji: e })} className={`h-9 min-w-9 rounded-lg border px-2 text-base ${r.emoji === e ? "border-neon-blue bg-neon-blue/10" : "border-white/10 hover:border-white/25"}`}>
              {e || <span className="text-xs text-slate-400">None</span>}
            </button>
          ))}
        </div>
      </div>
      <div>
        <span className={label}>{tap ? `Buttons (up to ${ALERT_ROW_BUTTONS_MAX})` : "Choices in the dropdown"}</span>
        <WordList items={r.buttons} max={ALERT_ROW_BUTTONS_MAX} len={40} placeholder="Button name" onChange={(buttons) => setRow(si, { buttons })} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label}>Role to ping</label>
          <RoleSelect guildId={guildId} value={r.roleId} onChange={(id) => setRow(si, { roleId: id || null })} placeholder="Pick a role, like @Defenders" />
        </div>
        <div>
          <label className={label}>Alerts channel</label>
          <ChannelSelect guildId={guildId} value={r.alertChannelId} onChange={(id) => setRow(si, { alertChannelId: id || null })} placeholder="Pick a channel, like #raid-alerts" />
        </div>
      </div>
      <p className="-mt-2 text-xs text-slate-500">If the role can't be mentioned by everyone, Spartacus needs the Mention All Roles permission.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label}>Alert title</label>
          <input className={field} value={r.title} maxLength={200} onChange={(e) => setRow(si, { title: e.target.value })} />
          <p className="mt-1 text-xs text-slate-500">{"{button}"} becomes the button they tapped.</p>
        </div>
        <div>
          <label className={label}>Label for what they tapped</label>
          <input className={field} value={r.spotLabel} maxLength={40} placeholder="Base" onChange={(e) => setRow(si, { spotLabel: e.target.value })} />
        </div>
      </div>
      {switchRow("❓ Ask a quick question", tap ? "After the tap, they pick an answer, like how many raiders." : "The form asks it, like how many raiders.", !!r.question, (v) => setRow(si, { question: v ? "How many" : "", answers: v ? (r.answers.length ? r.answers : ["1-2", "3-5", "6+"]) : r.answers }), (
        <div className="grid gap-3">
          <input className={field} value={r.question} maxLength={40} placeholder="Raiders" aria-label="Question" onChange={(e) => setRow(si, { question: e.target.value })} />
          <div>
            <span className={label}>Quick answers</span>
            <WordList items={r.answers} max={ALERT_ROW_ANSWERS_MAX} len={20} placeholder="Answer" empty onChange={(answers) => setRow(si, { answers })} />
          </div>
        </div>
      ))}
      {switchRow("🛡️ Join button", "Others tap it so everyone sees who's coming.", r.onMyWay, (onMyWay) => setRow(si, { onMyWay }), (
        <input className={field} value={r.joinLabel} maxLength={40} aria-label="Join button text" onChange={(e) => setRow(si, { joinLabel: e.target.value })} />
      ))}
      <div>
        <label className={label}>Finish button text</label>
        <input className={field} value={r.doneLabel} maxLength={40} placeholder="Raid over" onChange={(e) => setRow(si, { doneLabel: e.target.value })} />
      </div>
      {switchRow("↩️ Undo", "Whoever sent the alert can take it back for 15 seconds.", r.undo, (undo) => setRow(si, { undo }))}
      <div>
        <span className={label}>Cooldown per button</span>
        <Chips value={r.cooldownSeconds} options={COOLDOWNS} onChange={(cooldownSeconds) => setRow(si, { cooldownSeconds })} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
        <div className="flex gap-2">
          <button type="button" disabled={si === 0} onClick={() => moveRow(-1)} className="rounded-lg border border-white/10 px-3 py-2 text-sm disabled:opacity-30">
            ↑ Move up
          </button>
          <button type="button" disabled={si === d.rows.length - 1} onClick={() => moveRow(1)} className="rounded-lg border border-white/10 px-3 py-2 text-sm disabled:opacity-30">
            ↓ Move down
          </button>
        </div>
        <button type="button" disabled={d.rows.length < 2} onClick={deleteRow} className="rounded-lg border border-rose-500/30 px-3 py-2 text-sm text-rose-300 disabled:opacity-30">
          Delete row
        </button>
      </div>
    </div>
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
    rows: alertRowsMissing(d.rows).length ? "bad" : d.rows.some((row) => row.buttons.some((b) => !b.trim())) ? "warn" : undefined,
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
          {picking ? presetPicker : rowEditor}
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

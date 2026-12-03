"use client";

import { useEffect, useRef, useState } from "react";
import { RAID_ALERT_COLORS, RAID_ALERT_MAX_BASES, type RaidAlertColor, type RaidAlertSettings } from "@spartacus/shared";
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

// Raid Alerts as one guided setup: turn on, bases, who to ping, the panel
// message, rules, then post. Settings save by themselves; the panel in
// Discord only changes when you tap Post / Update.

const label = "text-[11px] uppercase tracking-wider text-slate-500 font-semibold block mb-1.5";
const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const EMBED_COLORS = ["#DA373C", "#FF7A1A", "#FFB547", "#36D399", "#5865F2", "#7B99BC", "#9146FF", "#4B5563"];
const BUTTON_HEX: Record<RaidAlertColor, string> = { red: "#da373c", green: "#248046", blue: "#5865f2", grey: "#4e5058" };
const BUTTON_STYLE: Record<RaidAlertColor, string> = { red: "danger", green: "success", blue: "primary", grey: "secondary" };
const COOLDOWNS: Array<[number, string]> = [
  [0, "None"],
  [30, "30s"],
  [60, "1 min"],
  [300, "5 min"],
];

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
  const tap = d.style === "tap";
  const saved = useSaved ? presets.find((p) => p.id === d.savedEmbedId) : undefined;
  const posted = !!postedAs.current;
  const dirty = posted && postedAs.current !== JSON.stringify(d);
  const missing = [!on && "Turn it on", !d.panelChannelId && "Pick the panel channel", !d.roleId && "Pick the role to ping", !d.alertChannelId && "Pick the alerts channel", useSaved && !d.savedEmbedId && "Pick a saved embed"].filter(Boolean) as string[];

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

  const buttonColors = (
    <div>
      <span className={label}>Button color</span>
      <div className="flex flex-wrap gap-2">
        {RAID_ALERT_COLORS.map((c) => (
          <button key={c} type="button" aria-label={`${c} buttons`} aria-pressed={d.buttonColor === c} onClick={() => set({ buttonColor: c })} className={`w-9 h-9 rounded-lg border-2 ${d.buttonColor === c ? "border-white" : "border-transparent"} ring-1 ring-black/30`} style={{ background: BUTTON_HEX[c] }} />
        ))}
      </div>
    </div>
  );

  // ---- Preview ----
  const panelButtons = (
    <div className="mt-2">
      <DiscordButtonRow>
        {tap ? d.bases.map((b, i) => <DiscordButton key={i} emoji="🚨" label={b || "Base"} style={BUTTON_STYLE[d.buttonColor]} />) : <DiscordButton emoji="🚨" label="Report a raid" style={BUTTON_STYLE[d.buttonColor]} />}
      </DiscordButtonRow>
    </div>
  );
  const previews = (
    <div className="grid gap-4">
      <div>
        <p className="text-xs text-slate-500 mb-1.5">🚨 The panel</p>
        {saved ? (
          <EmbedCreatorPreview guildId={guildId} state={saved.data} extra={panelButtons} />
        ) : (
          <DiscordMessage>
            {useSaved ? <p className="text-xs text-slate-500">Pick a saved embed to see it here.</p> : <DiscordEmbed color={d.embedColor} title={d.panelTitle} description={d.panelText} />}
            {panelButtons}
          </DiscordMessage>
        )}
      </div>
      <div>
        <p className="text-xs text-slate-500 mb-1.5">📣 When someone taps {tap ? d.bases[0] || "a base" : "it"}</p>
        <DiscordMessage content="@your role">
          <DiscordEmbed
            color="#da373c"
            title={`🚨 Raid on ${d.bases[0] || "Main Base"}!`}
            fields={[
              { name: "Base", value: d.bases[0] || "Main Base", inline: true },
              { name: "Raiders", value: "3-5", inline: true },
              { name: "Reported by", value: "@Draven", inline: true },
              ...(d.onMyWay ? [{ name: "On the way", value: "Nobody yet" }] : []),
            ]}
          />
          <div className="mt-2">
            <DiscordButtonRow>
              {d.onMyWay && <DiscordButton emoji="🛡️" label="On my way (0)" style="primary" />}
              <DiscordButton emoji="✅" label="Raid over" style="success" />
            </DiscordButtonRow>
          </div>
        </DiscordMessage>
      </div>
    </div>
  );

  // ---- Steps ----
  const summary: Array<[string, string, number]> = [
    ["🔌 Turned on", on ? `Yes · panel in ${d.panelChannelId ? "your channel" : "no channel yet"}` : "No", 0],
    ["🏠 Bases", tap ? d.bases.join(", ") : `${d.bases.length} in a dropdown`, 1],
    ["📣 Ping", d.roleId && d.alertChannelId ? "Role and alerts channel picked" : "Not picked yet", 2],
    ["🎨 Panel message", useSaved ? (saved ? `Saved embed: ${saved.name}` : "No saved embed picked") : d.panelTitle, 3],
    ["🛡️ Rules", `Cooldown ${COOLDOWNS.find(([v]) => v === d.cooldownSeconds)?.[1] ?? "1 min"} · Undo ${d.undo ? "on" : "off"} · On my way ${d.onMyWay ? "on" : "off"} · ${d.pressRoleId ? "one role can press" : "everyone can press"}`, 4],
  ];

  const tones: Record<string, StepTone | undefined> = {
    on: !on || !d.panelChannelId ? "bad" : undefined,
    bases: d.bases.some((b) => !b.trim()) ? "warn" : undefined,
    ping: !d.roleId || !d.alertChannelId ? "bad" : undefined,
    msg: useSaved && !d.savedEmbedId ? "bad" : undefined,
  };

  const steps: FlowStep[] = [
    {
      id: "on",
      icon: "🔌",
      name: "Turn on",
      what: "Turns raid alerts on and picks the channel where the base buttons are posted. Pick a channel everyone can see.",
      body: (
        <>
          {switchRow("🚨 Raid alerts", "When it's off, the buttons stop working.", on, (v) => void setModuleEnabled(guildId, "RAID_ALERTS", v).catch(() => null))}
          <div>
            <label className={label}>Panel channel</label>
            <ChannelSelect guildId={guildId} value={d.panelChannelId} onChange={(id) => set({ panelChannelId: id || null })} placeholder="Pick a channel, like #raid-panel" />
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
            <p className="mt-1.5 text-xs text-slate-500">{tap ? "Fastest. One button per base, and a tap pings right away." : "One button. It asks which base, how many raiders and a note, then pings."}</p>
          </div>
        </>
      ),
    },
    {
      id: "bases",
      icon: "🏠",
      name: "Bases",
      what: tap ? "Each base gets its own button, so one tap says exactly where the raid is. Keep the names short." : "The bases members pick from in the dropdown. Keep the names short.",
      body: (
        <>
          <div className="grid gap-2">
            {d.bases.map((b, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="text-lg">🚨</span>
                <input className={`${field} flex-1`} value={b} maxLength={40} placeholder="Base name" aria-label={`Base ${i + 1}`} onChange={(e) => set({ bases: d.bases.map((x, j) => (j === i ? e.target.value : x)) })} />
                <button type="button" aria-label={`Remove ${b || "base"}`} disabled={d.bases.length < 2} onClick={() => set({ bases: d.bases.filter((_, j) => j !== i) })} className="px-2 text-slate-500 hover:text-rose-400 disabled:opacity-30">
                  ✕
                </button>
              </div>
            ))}
          </div>
          {d.bases.length < RAID_ALERT_MAX_BASES ? (
            <button type="button" onClick={() => set({ bases: [...d.bases, "New base"] })} className="justify-self-start text-sm font-semibold text-neon-blue hover:underline">
              + Add a base
            </button>
          ) : (
            <p className="text-xs text-slate-500">That's the most: {RAID_ALERT_MAX_BASES} bases.</p>
          )}
        </>
      ),
    },
    {
      id: "ping",
      icon: "📣",
      name: "Ping",
      what: "Pick who gets pinged and where the alert lands. Use a role your defenders pick themselves, so only people who want pings get them.",
      body: (
        <>
          <div>
            <label className={label}>Role to ping</label>
            <RoleSelect guildId={guildId} value={d.roleId} onChange={(id) => set({ roleId: id || null })} placeholder="Pick a role, like @Defenders" />
            <p className="mt-1 text-xs text-slate-500">If the role can't be mentioned by everyone, Spartacus needs the Mention All Roles permission.</p>
          </div>
          <div>
            <label className={label}>Alerts channel</label>
            <ChannelSelect guildId={guildId} value={d.alertChannelId} onChange={(id) => set({ alertChannelId: id || null })} placeholder="Pick a channel, like #raid-alerts" />
          </div>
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
            </>
          )}
          {buttonColors}
        </>
      ),
    },
    {
      id: "rules",
      icon: "🛡️",
      name: "Rules",
      optional: true,
      what: "Stops spam and mistakes. The cooldown blocks the same base being alerted twice in a row, and Undo takes back a wrong tap.",
      body: (
        <>
          <div>
            <span className={label}>Cooldown per base</span>
            <Chips value={d.cooldownSeconds} options={COOLDOWNS} onChange={(cooldownSeconds) => set({ cooldownSeconds })} />
          </div>
          {switchRow("↩️ Undo", "Whoever sent the alert can take it back for 15 seconds.", d.undo, (undo) => set({ undo }))}
          {switchRow("🛡️ On my way button", "Defenders tap it so everyone sees who's coming.", d.onMyWay, (onMyWay) => set({ onMyWay }))}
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
      <ModuleHeader guildId={guildId} moduleKey="RAID_ALERTS" title="Raid Alerts" description="Buttons members tap when a base is being raided. One tap pings your defenders." />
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
      {view.recent > 0 && <p className="mt-4 text-xs text-slate-500">🚨 {view.recent} raid alert{view.recent === 1 ? "" : "s"} in the last 7 days.</p>}
    </div>
  );
}

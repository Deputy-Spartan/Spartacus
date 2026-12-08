"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ROB_RUN_REGIONS, ROB_RUN_SOURCE, playersChannelName, shortCash, type RobRunSettings } from "@spartacus/shared";
import { api, type RobRunView } from "../../../../lib/api";
import { useAutoSave } from "../../../../lib/useAutoSave";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../../../../components/ui/DiscordPreview";

const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const btn = "rounded-lg bg-neon-blue/20 border border-neon-blue/40 px-4 py-2.5 text-sm font-semibold text-neon-blue disabled:opacity-40";
const btn2 = "rounded-lg border border-white/10 px-4 py-2.5 text-sm disabled:opacity-40";

export default function RobRunPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const [v, setV] = useState<RobRunView | null>(null);
  const [s, setS] = useState<RobRunSettings | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ where: string; ok: boolean; text: string } | null>(null);
  const [heist, setHeist] = useState(0);

  useEffect(() => {
    api.getRobRun(guildId).then((x) => {
      setV(x);
      setS(x.settings);
    });
  }, [guildId]);

  async function save() {
    if (!s) return;
    const x = await api.saveRobRun(guildId, s);
    setV((old) => (old ? { ...x, players: x.players ?? old.players, heists: x.heists.length ? x.heists : old.heists } : x));
  }
  const autoSave = useAutoSave(s, save);

  async function run(where: string, call: () => Promise<RobRunView>, ok: string) {
    if (!s) return;
    setBusy(where);
    setResult(null);
    try {
      await api.saveRobRun(guildId, s);
      const x = await call();
      setV(x);
      setS(x.settings);
      setResult({ where, ok: !x.panelError, text: x.panelError ?? ok });
    } catch {
      setResult({ where, ok: false, text: "Couldn't do that. Check your connection and try again." });
    } finally {
      setBusy(null);
    }
  }

  if (!v || !s) return <p className="text-slate-400">Loading…</p>;
  const set = (p: Partial<RobRunSettings>) => setS({ ...s, ...p });
  const h = v.heists[heist];
  const count = v.players ?? 143262;
  const say = (where: string) => result?.where === where && <p className={`text-xs ${result.ok ? "text-emerald-400" : "text-rose-400"}`}>{result.text}</p>;

  return (
    <div>
      <ModuleHeader
        guildId={guildId}
        moduleKey="ROB_RUN"
        title="ROB RUN Intel"
        description="ROB RUN game info in Discord: look up heists and items, a live server board, a channel showing how many people are playing, and heist gear on your Rob Run alerts."
      />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_420px] gap-4 items-start">
        <div>
          <SettingsSection title="🔎 /heist and /item" description="These work as soon as the module is on. Members start typing a name and Discord suggests matches.">
            <ul className="grid gap-1.5 py-3 text-sm">
              <li>
                <code className="text-neon-blue">/heist</code>: what to bring and why, security, cash, best find and possible loot for any of the {v.heists.length || 28} heists.
              </li>
              <li>
                <code className="text-neon-blue">/item</code>: buy and sell prices, rarity and stats. Weapons show damage, magazine and reload.
              </li>
              <li className="text-xs text-slate-500">
                Lock them to a role, or turn one off, on{" "}
                <Link href={`/dashboard/${guildId}/commands`} className="text-neon-blue hover:underline">
                  Commands → All commands
                </Link>
                .
              </li>
            </ul>
          </SettingsSection>

          <SettingsSection title="🖥️ Live server board" description="One post that updates itself every 10 minutes: servers up, maintenance, when the next ones open, and the newest servers.">
            <SettingRow label="Channel" help="Like #rob-run-servers. Members only need to read it.">
              <ChannelSelect guildId={guildId} value={s.boardChannelId} onChange={(id) => set({ boardChannelId: id || null })} placeholder="No board" />
            </SettingRow>
            <SettingRow label="Region">
              <div className="flex gap-2">
                {ROB_RUN_REGIONS.map((r) => (
                  <button key={r.id} type="button" aria-pressed={s.boardRegion === r.id} onClick={() => set({ boardRegion: r.id })} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${s.boardRegion === r.id ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300"}`}>
                    {r.name}
                  </button>
                ))}
              </div>
            </SettingRow>
            <div className="py-3 grid gap-2">
              <button type="button" className={`justify-self-start ${btn}`} disabled={!!busy || !s.boardChannelId} onClick={() => run("board", () => api.postRobRunBoard(guildId), "✅ The board is posted. It updates itself every 10 minutes.")}>
                {busy === "board" ? "Posting…" : v.posted ? "Update the board now" : "Post the board"}
              </button>
              {say("board")}
            </div>
          </SettingsSection>

          <SettingsSection title="👥 Players online" description="A voice channel whose name shows how many people are playing ROB RUN. It updates every 10 minutes.">
            <SettingRow label="Channel" help="A voice channel nobody joins. Or let Spartacus make a locked one.">
              <ChannelSelect guildId={guildId} kind="voice" value={s.playersChannelId} onChange={(id) => set({ playersChannelId: id || null })} placeholder="No channel" />
            </SettingRow>
            <SettingRow label="Name" help={<>Use {"{count}"} for the number. Shows as: {playersChannelName(s.playersFormat, count)}</>} wide>
              <input className={field} maxLength={90} value={s.playersFormat} aria-label="Channel name" onChange={(e) => set({ playersFormat: e.target.value })} />
              {!s.playersFormat.includes("{count}") && <p className="text-xs text-amber-300 mt-1">Add {"{count}"} or the default name is used.</p>}
            </SettingRow>
            <div className="py-3 flex flex-wrap gap-2">
              {!s.playersChannelId && (
                <button type="button" className={btn} disabled={!!busy} onClick={() => run("players", () => api.robRunPlayers(guildId, true), "✅ Made the channel. It's locked so nobody can join it.")}>
                  {busy === "players" ? "Making…" : "Make the channel for me"}
                </button>
              )}
              {s.playersChannelId && (
                <button type="button" className={btn2} disabled={!!busy} onClick={() => run("players", () => api.robRunPlayers(guildId), "✅ Updated the channel name.")}>
                  {busy === "players" ? "Updating…" : "Update it now"}
                </button>
              )}
            </div>
            <div className="pb-3">{say("players")}</div>
          </SettingsSection>

          <SettingsSection title="🚨 Heist gear on alerts" description="When an Alert Buttons button or place is named after a heist, the alert shows what everyone needs to bring.">
            <div className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold">Show heist gear on alerts</p>
                <p className="text-xs text-slate-500">
                  Name a button or place like a heist, for example <b>Looty Bay Bank</b> or <b>Police Station</b>, on{" "}
                  <Link href={`/dashboard/${guildId}/raid-alerts`} className="text-neon-blue hover:underline">
                    Alert Buttons
                  </Link>
                  .
                </p>
              </div>
              <ToggleSwitch enabled={s.alertGear} onChange={(alertGear) => set({ alertGear })} label="Show heist gear on alerts" />
            </div>
            {s.alertGear && v.heists.length > 0 && (
              <div className="pb-3">
                <p className="text-xs text-slate-500 mb-1.5">Heist names that work:</p>
                <div className="flex flex-wrap gap-1.5">
                  {v.heists.map((x) => (
                    <span key={x.slug} className="rounded-full bg-base-950 border border-white/10 px-2.5 py-1 text-xs">
                      {x.name}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </SettingsSection>

          <p className="text-xs text-slate-500 mt-3">
            Data comes from{" "}
            <a href={ROB_RUN_SOURCE} target="_blank" rel="noreferrer" className="text-neon-blue hover:underline">
              MetaForge
            </a>
            , made by their team and players, not the game studio. Every post links back to them, as their rules ask.
          </p>
        </div>

        <NeonCard>
          <p className="font-medium mb-3">Preview</p>
          <div className="grid gap-5">
            {h ? (
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <p className="text-xs text-slate-500">/heist</p>
                  <select aria-label="Pick a heist" className="bg-base-950 border border-white/10 rounded-lg p-1.5 text-xs max-w-[60%]" value={heist} onChange={(e) => setHeist(Number(e.target.value))}>
                    {v.heists.map((x, i) => (
                      <option key={x.slug} value={i}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </div>
                <DiscordMessage>
                  <DiscordEmbed
                    color="#f26a1b"
                    title={`🏦 ${h.name}`}
                    fields={[
                      { name: "💰 Up to", value: h.potential ? shortCash(h.potential) : "—", inline: true },
                      { name: "⭐ Best find", value: h.best ?? "—", inline: true },
                      { name: "🎒 Bring", value: h.gear.length ? h.gear.map((g) => `🔑 **${g.name}**${g.why ? `: ${g.why}` : ""}`).join("\n") : "Nothing special. Just walk in." },
                      { name: "📹 Security", value: `${h.cameras} cameras · ${h.alarms} alarms${h.usb ? ` · ${h.usb} USB hacks` : ""}` },
                    ]}
                    footer="Data from MetaForge · metaforge.app"
                  />
                  <DiscordButtonRow>
                    <DiscordButton label="Open on MetaForge" style="link" />
                  </DiscordButtonRow>
                </DiscordMessage>
              </div>
            ) : (
              <p className="text-xs text-slate-500">MetaForge didn&apos;t answer just now, so there&apos;s no heist preview. /heist still works once it does.</p>
            )}
            <div>
              <p className="text-xs text-slate-500 mb-1">Players online channel</p>
              <div className="rounded-lg bg-[#2b2d31] px-3 py-2 text-sm text-slate-200">🔊 {playersChannelName(s.playersFormat, count)}</div>
              {v.players == null && <p className="text-[11px] text-slate-500 mt-1">Sample number. The real one shows once MetaForge answers.</p>}
            </div>
          </div>
        </NeonCard>
      </div>

      <SaveStatus status={autoSave} onSave={save} />
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { INTEL_GAMES, INTEL_PLACES_MAX, ROB_RUN_REGIONS, intelWrongPlace, playersChannelName, type GameIntelSettings, type IntelGame, type IntelGameSettings } from "@spartacus/shared";
import { api, type DiscordChannels, type GameIntelView } from "../../../../lib/api";
import { useAutoSave } from "../../../../lib/useAutoSave";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage, DiscordSelect } from "../../../../components/ui/DiscordPreview";

const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const btn = "rounded-lg bg-neon-blue/20 border border-neon-blue/40 px-4 py-2.5 text-sm font-semibold text-neon-blue disabled:opacity-40";
const btn2 = "rounded-lg border border-white/10 px-4 py-2.5 text-sm disabled:opacity-40";
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
type Result = { where: string; ok: boolean; text: string } | null;

// The channels and categories a game works in, as chips, plus a picker to add more.
function PlacesPicker({ g, channels, onChange }: { g: IntelGameSettings; channels: DiscordChannels | null; onChange: (p: Partial<IntelGameSettings>) => void }) {
  const cats = channels?.categories ?? [];
  const texts = channels?.textChannels ?? [];
  const nameOf = (id: string) => cats.find((c) => c.id === id)?.name ?? texts.find((c) => c.id === id)?.name ?? "unknown channel";
  const full = g.channelIds.length + g.categoryIds.length >= INTEL_PLACES_MAX;
  const groups = [...new Set(texts.map((c) => c.categoryName ?? "No category"))];
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5">
        {g.categoryIds.map((id) => (
          <button key={id} type="button" onClick={() => onChange({ categoryIds: g.categoryIds.filter((x) => x !== id) })} className="rounded-full bg-neon-blue/10 border border-neon-blue/30 px-2.5 py-1 text-xs" aria-label={`Remove ${nameOf(id)}`}>
            📁 {nameOf(id)} <span className="text-slate-400">✕</span>
          </button>
        ))}
        {g.channelIds.map((id) => (
          <button key={id} type="button" onClick={() => onChange({ channelIds: g.channelIds.filter((x) => x !== id) })} className="rounded-full bg-neon-blue/10 border border-neon-blue/30 px-2.5 py-1 text-xs" aria-label={`Remove ${nameOf(id)}`}>
            #{nameOf(id)} <span className="text-slate-400">✕</span>
          </button>
        ))}
        {!g.channelIds.length && !g.categoryIds.length && <span className="text-xs text-emerald-400">Works in every channel</span>}
      </div>
      <select
        className={field}
        value=""
        disabled={full}
        aria-label="Add a channel or category"
        onChange={(e) => {
          const [kind, id] = e.target.value.split(":");
          if (kind === "cat" && !g.categoryIds.includes(id)) onChange({ categoryIds: [...g.categoryIds, id] });
          if (kind === "ch" && !g.channelIds.includes(id)) onChange({ channelIds: [...g.channelIds, id] });
        }}
      >
        <option value="">{full ? "That's the most you can add" : "➕ Add a channel or a whole category…"}</option>
        <optgroup label="Whole categories (every channel in it)">
          {cats
            .filter((c) => !g.categoryIds.includes(c.id))
            .map((c) => (
              <option key={c.id} value={`cat:${c.id}`}>
                📁 {c.name}
              </option>
            ))}
        </optgroup>
        {groups.map((grp) => (
          <optgroup key={grp} label={grp}>
            {texts
              .filter((c) => (c.categoryName ?? "No category") === grp && !g.channelIds.includes(c.id))
              .map((c) => (
                <option key={c.id} value={`ch:${c.id}`}>
                  #{c.name}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

export default function GameIntelPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const [v, setV] = useState<GameIntelView | null>(null);
  const [s, setS] = useState<GameIntelSettings | null>(null);
  const [channels, setChannels] = useState<DiscordChannels | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<Result>(null);
  const [preview, setPreview] = useState("rob-run");

  useEffect(() => {
    api.getGameIntel(guildId).then((x) => {
      setV(x);
      setS(x.settings);
    });
    api.getDiscordChannels(guildId).then(setChannels).catch(() => null);
  }, [guildId]);

  async function save() {
    if (!s) return;
    const x = await api.saveGameIntel(guildId, s);
    setV((old) => (old ? { ...x, players: x.players ?? old.players, heists: x.heists.length ? x.heists : old.heists } : x));
  }
  const autoSave = useAutoSave(s, save);

  async function run(where: string, call: () => Promise<GameIntelView>, ok: string) {
    if (!s) return;
    setBusy(where);
    setResult(null);
    try {
      await api.saveGameIntel(guildId, s);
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
  const set = (p: Partial<GameIntelSettings>) => setS({ ...s, ...p });
  const setGame = (id: string, p: Partial<IntelGameSettings>) => setS({ ...s, games: { ...s.games, [id]: { ...s.games[id], ...p } } });
  const say = (where: string) => result?.where === where && <p className={`text-xs ${result.ok ? "text-emerald-400" : "text-rose-400"}`}>{result.text}</p>;
  const count = v.players ?? 143262;
  const rr = s.games["rob-run"];
  const onCount = INTEL_GAMES.filter((g) => s.games[g.id]?.on).length;
  const pg = INTEL_GAMES.find((g) => g.id === preview) ?? INTEL_GAMES[0];
  const nameOf = (id: string) => channels?.categories.find((c) => c.id === id)?.name ?? channels?.textChannels.find((c) => c.id === id)?.name ?? "channel";
  const wrongText = intelWrongPlace(pg, s.games[pg.id]).replace(/<#(\d+)>/g, (_, id: string) => `#${nameOf(id)}`);

  const gameCard = (game: IntelGame) => {
    const g = s.games[game.id];
    return (
      <div key={game.id} className={`rounded-xl border p-3 ${g.on ? "border-white/15 bg-white/[0.02]" : "border-white/5"}`} onFocus={() => setPreview(game.id)} onMouseEnter={() => setPreview(game.id)}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">
              {game.emoji} {game.name}
            </p>
            <p className="text-xs text-slate-500 truncate">{[...game.sets.map((x) => x.label), ...(game.status ? [game.status.replace(/^\S+\s/, "")] : [])].join(" · ")}</p>
          </div>
          <ToggleSwitch enabled={g.on} onChange={(on) => setGame(game.id, { on })} label={`${game.name} lookups`} />
        </div>
        {g.on && (
          <div className="grid gap-3 mt-3 pt-3 border-t border-white/5">
            <div>
              <p className="text-xs font-semibold text-slate-300 mb-1">Where it works</p>
              <PlacesPicker g={g} channels={channels} onChange={(p) => setGame(game.id, p)} />
              <p className="text-[11px] text-slate-500 mt-1">Anywhere else, /intel and the panel answer with a hidden &quot;only works in…&quot; message.</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-300 mb-1">Menu panel (drop-downs and buttons)</p>
              <ChannelSelect guildId={guildId} value={g.panelChannelId} onChange={(id) => setGame(game.id, { panelChannelId: id || null })} placeholder="No panel" />
              <button type="button" className={`${v.panels[game.id] ? btn2 : btn} -mt-2`} disabled={!!busy || !g.panelChannelId} onClick={() => run(`panel:${game.id}`, () => api.postIntelPanel(guildId, game.id), "✅ The panel is posted.")}>
                {busy === `panel:${game.id}` ? "Posting…" : v.panels[game.id] ? "Update the panel" : "Post the panel"}
              </button>
              <div className="mt-1">{say(`panel:${game.id}`)}</div>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-300 mb-1">Where 📢 Share posts</p>
              <ChannelSelect guildId={guildId} value={g.shareChannelId} onChange={(id) => setGame(game.id, { shareChannelId: id || null })} placeholder="Same channel as the panel" />
              <p className="text-[11px] text-slate-500 -mt-2">
                {g.shareChannelId ? (
                  <>
                    Shared answers post in #{nameOf(g.shareChannelId)}.{" "}
                    <button type="button" className="text-neon-blue hover:underline" onClick={() => setGame(game.id, { shareChannelId: null })}>
                      Post where it&apos;s tapped instead
                    </button>
                  </>
                ) : (
                  "Answers members look up stay hidden until they tap 📢 Share. Pick a channel to send shared answers there, like a chat channel. Leave it empty to post in the channel where they tapped it."
                )}
              </p>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      <ModuleHeader
        guildId={guildId}
        moduleKey="GAME_INTEL"
        title="Game Intel"
        description="Game info in Discord for every game on MetaForge. Members look things up with /intel or drop-down menus, and each game stays in its own channels."
      />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_420px] gap-4 items-start">
        <div>
          <SettingsSection title="🎮 Games" description={`Turn on the games your server plays. ${onCount} on now.`}>
            <div className="grid gap-2 py-3">{INTEL_GAMES.map(gameCard)}</div>
          </SettingsSection>

          <SettingsSection title="🔎 How members look things up" description="Both only show the games that work in that channel.">
            <ul className="grid gap-1.5 py-3 text-sm">
              <li>
                <code className="text-neon-blue">/intel</code>: start typing a name and Discord suggests matches.
              </li>
              <li>
                <b>Menu panel</b>: pick from the drop-down, page through with ◀️ ▶️, or tap 🔎 Search and type a name. Answers only show to them, with a 📢 Share button.
              </li>
              <li className="text-xs text-slate-500">
                Lock /intel to roles, or turn it off, on{" "}
                <Link href={`/dashboard/${guildId}/commands`} className="text-neon-blue hover:underline">
                  Commands → All commands
                </Link>
                .
              </li>
            </ul>
          </SettingsSection>

          {rr.on && (
            <>
              <SettingsSection title="🖥️ ROB RUN server board" description="One post that updates itself every 10 minutes: servers up, maintenance, when the next ones open, and the newest servers.">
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

              <SettingsSection title="👥 ROB RUN players online" description="A voice channel whose name shows how many people are playing. It updates every 10 minutes.">
                <SettingRow label="Channel" help="A voice channel nobody joins. Or let Spartacus make a locked one.">
                  <ChannelSelect guildId={guildId} kind="voice" value={s.playersChannelId} onChange={(id) => set({ playersChannelId: id || null })} placeholder="No channel" />
                </SettingRow>
                <SettingRow label="Name" help={<>Use {"{count}"} for the number. Shows as: {playersChannelName(s.playersFormat, count)}</>} wide>
                  <input className={field} maxLength={90} value={s.playersFormat} aria-label="Channel name" onChange={(e) => set({ playersFormat: e.target.value })} />
                  {!s.playersFormat.includes("{count}") && <p className="text-xs text-amber-300 mt-1">Add {"{count}"} or the default name is used.</p>}
                </SettingRow>
                <div className="py-3 flex flex-wrap gap-2">
                  {!s.playersChannelId ? (
                    <button type="button" className={btn} disabled={!!busy} onClick={() => run("players", () => api.robRunPlayers(guildId, true), "✅ Made the channel. It's locked so nobody can join it.")}>
                      {busy === "players" ? "Making…" : "Make the channel for me"}
                    </button>
                  ) : (
                    <button type="button" className={btn2} disabled={!!busy} onClick={() => run("players", () => api.robRunPlayers(guildId), "✅ Updated the channel name.")}>
                      {busy === "players" ? "Updating…" : "Update it now"}
                    </button>
                  )}
                </div>
                <div className="pb-3">{say("players")}</div>
              </SettingsSection>

              <SettingsSection title="🚨 ROB RUN heist gear on alerts" description="When an Alert Buttons button or place is named after a heist, the alert shows what everyone needs to bring.">
                <div className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Show heist gear on alerts</p>
                    <p className="text-xs text-slate-500">
                      Name a button or place like a heist, for example <b>Looty Bay Bank</b>, on{" "}
                      <Link href={`/dashboard/${guildId}/raid-alerts`} className="text-neon-blue hover:underline">
                        Alert Buttons
                      </Link>
                      .
                    </p>
                  </div>
                  <ToggleSwitch enabled={s.alertGear} onChange={(alertGear) => set({ alertGear })} label="Show heist gear on alerts" />
                </div>
                {s.alertGear && v.heists.length > 0 && (
                  <div className="pb-3 flex flex-wrap gap-1.5">
                    {v.heists.map((x) => (
                      <span key={x.slug} className="rounded-full bg-base-950 border border-white/10 px-2.5 py-1 text-xs">
                        {x.name}
                      </span>
                    ))}
                  </div>
                )}
              </SettingsSection>
            </>
          )}

          <p className="text-xs text-slate-500 mt-3">
            Data comes from{" "}
            <a href="https://metaforge.app" target="_blank" rel="noreferrer" className="text-neon-blue hover:underline">
              MetaForge
            </a>
            , made by their team and players, not the game studios. Every answer links back to them, as their rules ask.
          </p>
        </div>

        <NeonCard>
          <div className="flex items-center justify-between gap-2 mb-3">
            <p className="font-medium">Preview</p>
            <select aria-label="Preview a game" className="bg-base-950 border border-white/10 rounded-lg p-1.5 text-xs max-w-[60%]" value={pg.id} onChange={(e) => setPreview(e.target.value)}>
              {INTEL_GAMES.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.emoji} {g.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-5">
            <div>
              <p className="text-xs text-slate-500 mb-1">The panel</p>
              <DiscordMessage>
                <DiscordEmbed
                  color={hex(pg.color)}
                  title={`${pg.emoji} ${pg.name} Intel`}
                  description={`${pg.sets.length ? "Pick what you want to look up from the menu below, or tap **🔎 Search** and type a name." : "Pick from the menu below."}\nAnswers only show to you. Tap **📢 Share** on one to show everyone.`}
                  footer="Data from MetaForge · metaforge.app"
                />
                <DiscordSelect
                  placeholder="📚 Pick what to look up…"
                  options={[...pg.sets.map((x) => ({ label: x.label, emoji: x.emoji, description: `Browse ${pg.name} ${x.label.toLowerCase()}` })), ...(pg.status ? [{ label: pg.status.replace(/^\S+\s/, ""), emoji: pg.status.split(" ")[0], description: "Live, right now" }] : [])]}
                />
                <DiscordButtonRow>
                  {pg.sets.length > 0 && <DiscordButton label="Search" emoji="🔎" style="primary" />}
                  <DiscordButton label="Open on MetaForge" style="link" />
                </DiscordButtonRow>
              </DiscordMessage>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">Used in the wrong channel (only they see it)</p>
              <div className="rounded-lg bg-[#2b2d31] px-3 py-2 text-sm text-slate-200 whitespace-pre-wrap">
                {wrongText.replace(/\*\*/g, "")}
                <p className="text-[11px] text-slate-500 mt-1">👁️ Only you can see this</p>
              </div>
              {s.games[pg.id].on && !s.games[pg.id].channelIds.length && !s.games[pg.id].categoryIds.length && <p className="text-[11px] text-slate-500 mt-1">{pg.name} works in every channel right now, so nobody sees this yet.</p>}
            </div>
            {pg.id === "rob-run" && (
              <div>
                <p className="text-xs text-slate-500 mb-1">Players online channel</p>
                <div className="rounded-lg bg-[#2b2d31] px-3 py-2 text-sm text-slate-200">🔊 {playersChannelName(s.playersFormat, count)}</div>
                {v.players == null && <p className="text-[11px] text-slate-500 mt-1">Sample number. The real one shows once MetaForge answers.</p>}
              </div>
            )}
          </div>
        </NeonCard>
      </div>

      <SaveStatus status={autoSave} onSave={save} />
    </div>
  );
}

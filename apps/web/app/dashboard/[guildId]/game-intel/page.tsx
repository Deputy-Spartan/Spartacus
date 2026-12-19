"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BOARD_SHOW_PICKS, INTEL_GAMES, INTEL_PLACES_MAX, ROB_RUN_REGIONS, SERVER_LIFE_MS, duration, findServers, intelWrongPlace, playersChannelName, serverLevel, type ClanServer, type GameIntelSettings, type IntelGame, type IntelGameSettings, type RobRunRegion, type ServerPings } from "@spartacus/shared";
import { api, type DiscordChannels, type GameIntelView } from "../../../../lib/api";
import { useAutoSave } from "../../../../lib/useAutoSave";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage, DiscordSelect } from "../../../../components/ui/DiscordPreview";

const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const btn = "rounded-lg bg-neon-blue/20 border border-neon-blue/40 px-4 py-2.5 text-sm font-semibold text-neon-blue disabled:opacity-40";
const btn2 = "rounded-lg border border-white/10 px-4 py-2.5 text-sm disabled:opacity-40";
const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
type Result = { where: string; ok: boolean; text: string } | null;
// ROB RUN gets its own sections; other games only have Setup.
const RR_SUBS: [string, string][] = [["setup", "⚙️ Setup"], ["clan", "⭐ Clan server"], ["board", "🖥️ Server board"], ["pings", "🆕 New server pings"], ["players", "👥 Players online"], ["gear", "🚨 Heist gear on alerts"]];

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

type ServerRow = { id: number; name: string; occupancy: number; startTs: number; vet: boolean };

// Pick the server the clan plays on: a region, then type and tap its name.
function ClanServerPicker({ guildId, value, onChange }: { guildId: string; value: ClanServer | null; onChange: (c: ClanServer | null) => void }) {
  const [region, setRegion] = useState<RobRunRegion>(value?.region ?? "eu");
  const [list, setList] = useState<ServerRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    setList(null);
    setError(null);
    api
      .robRunServerList(guildId, region)
      .then((x) => {
        setList(x.servers);
        setError(x.error);
      })
      .catch(() => setError("Couldn't load the servers. Check your connection."));
  }, [guildId, region]);
  const now = Date.now();
  const current = value ? list?.find((s) => s.id === value.id) : undefined;
  const shown = q.trim() ? findServers(list ?? [], q, 60) : (list ?? []).slice(0, 60);
  return (
    <div className="grid gap-3 py-3">
      {value ? (
        <div className="rounded-lg border border-amber-400/40 bg-amber-400/10 p-3 text-sm">
          <div className="flex items-center justify-between gap-2">
            <b>
              ⭐ {value.name} <span className="font-normal text-slate-400">#{value.id}</span>
            </b>
            <button type="button" className="text-xs text-slate-400 hover:text-white" onClick={() => onChange(null)}>
              Clear
            </button>
          </div>
          {current ? (
            <p className="text-xs text-slate-300 mt-1">
              {serverLevel(current.occupancy).join(" ")} · up {duration(now - current.startTs)} · closes in about {duration(current.startTs + SERVER_LIFE_MS - now)}
            </p>
          ) : (
            list && value.region === region && <p className="text-xs text-rose-300 mt-1">🔴 Not on the server list right now. It may have closed. Pick the new one below.</p>
          )}
        </div>
      ) : (
        <p className="text-xs text-slate-500">No clan server picked yet.</p>
      )}
      <div className="flex gap-2">
        {ROB_RUN_REGIONS.map((r) => (
          <button key={r.id} type="button" aria-pressed={region === r.id} onClick={() => setRegion(r.id)} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${region === r.id ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300"}`}>
            {r.name}
          </button>
        ))}
      </div>
      <input className="w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-base" placeholder="Server name or code, like Iron Sol or 3617" value={q} aria-label="Find the clan server" onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-64 overflow-auto rounded-lg border border-white/10">
        {!list && !error && <p className="p-3 text-xs text-slate-500">Loading every server… this can take a moment the first time.</p>}
        {error && <p className="p-3 text-xs text-rose-300">{error}</p>}
        {list && !shown.length && !error && <p className="p-3 text-xs text-slate-500">No server with that name or code in {ROB_RUN_REGIONS.find((r) => r.id === region)?.name}.</p>}
        {shown.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={value?.id === s.id}
            onClick={() => onChange({ region, id: s.id, name: s.name })}
            className={`flex w-full items-center justify-between gap-3 border-b border-white/5 px-3 py-2.5 text-left text-sm hover:bg-white/5 ${value?.id === s.id ? "bg-amber-400/10" : ""}`}
          >
            <span className="min-w-0 truncate">
              {serverLevel(s.occupancy)[0]} {s.name}
              <span className="text-slate-500"> · #{s.id}</span>
              {s.vet ? <span className="text-slate-500"> · vet</span> : null}
            </span>
            <span className="text-xs text-slate-500 whitespace-nowrap">up {duration(now - s.startTs)}</span>
          </button>
        ))}
      </div>
      {list && list.length > shown.length && <p className="text-[11px] text-slate-500">Showing {shown.length} of {list.length}. Type to narrow it down.</p>}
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
  const [tab, setTab] = useState("overview");
  const [subTab, setSubTab] = useState("games");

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
  const sp = s.serverPings;
  const setPings = (p: Partial<ServerPings>) => set({ serverPings: { ...sp, ...p } });
  // A chip list keeps at least one picked.
  const flip = <T,>(list: T[], x: T) => (list.includes(x) ? (list.length > 1 ? list.filter((y) => y !== x) : list) : [...list, x]);
  const chip = (on: boolean, label: string, onClick: () => void) => (
    <button key={label} type="button" aria-pressed={on} onClick={onClick} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${on ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300"}`}>
      {label}
    </button>
  );
  const onGames = INTEL_GAMES.filter((g) => s.games[g.id]?.on);
  const onCount = onGames.length;
  // Tabs: Overview plus one per game that's on (and the open one, so turning it off doesn't jump away).
  const tabGames = INTEL_GAMES.filter((g) => s.games[g.id]?.on || g.id === tab);
  const game = tab === "overview" ? null : INTEL_GAMES.find((g) => g.id === tab) ?? null;
  const subs: [string, string][] = !game ? [["games", "🎮 Turn games on"], ["how", "🔎 How members look things up"]] : game.id === "rob-run" ? RR_SUBS : [["setup", "⚙️ Setup"]];
  const sub = subs.some(([id]) => id === subTab) ? subTab : subs[0][0];
  const openTab = (id: string) => {
    setTab(id);
    setSubTab(id === "rob-run" ? "setup" : id === "overview" ? "games" : "setup");
    if (id !== "overview") setPreview(id);
  };
  const pg = INTEL_GAMES.find((g) => g.id === (game?.id ?? preview)) ?? INTEL_GAMES[0];
  const nameOf = (id: string) => channels?.categories.find((c) => c.id === id)?.name ?? channels?.textChannels.find((c) => c.id === id)?.name ?? "channel";
  const wrongText = intelWrongPlace(pg, s.games[pg.id]).replace(/<#(\d+)>/g, (_, id: string) => `#${nameOf(id)}`);

  const overviewRow = (gm: IntelGame) => {
    const g = s.games[gm.id];
    return (
      <div key={gm.id} className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${g.on ? "border-white/15 bg-white/[0.02]" : "border-white/5"}`} onMouseEnter={() => setPreview(gm.id)} onFocus={() => setPreview(gm.id)}>
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            {gm.emoji} {gm.name}
          </p>
          <p className="text-xs text-slate-500 truncate">{[...gm.sets.map((x) => x.label), ...(gm.status ? [gm.status.replace(/^\S+\s/, "")] : [])].join(" · ")}</p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {g.on && (
            <button type="button" className="text-xs font-semibold text-neon-blue hover:underline" onClick={() => openTab(gm.id)}>
              Set up →
            </button>
          )}
          <ToggleSwitch enabled={g.on} onChange={(on) => setGame(gm.id, { on })} label={`${gm.name} lookups`} />
        </div>
      </div>
    );
  };

  const setupSection = (gm: IntelGame) => {
    const g = s.games[gm.id];
    return (
      <SettingsSection title={`${gm.emoji} ${gm.name} setup`} description="Where lookups work, the menu panel, and where shared answers post.">
        <div className="flex items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{gm.name} lookups</p>
            <p className="text-xs text-slate-500">Turn it off to hide {gm.name} from /intel and the panels.</p>
          </div>
          <ToggleSwitch enabled={g.on} onChange={(on) => setGame(gm.id, { on })} label={`${gm.name} lookups`} />
        </div>
        {g.on ? (
          <div className="grid gap-4 py-3">
            <div>
              <p className="text-xs font-semibold text-slate-300 mb-1">Where it works</p>
              <PlacesPicker g={g} channels={channels} onChange={(p) => setGame(gm.id, p)} />
              <p className="text-[11px] text-slate-500 mt-1">Anywhere else, /intel and the panel answer with a hidden &quot;only works in…&quot; message.</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-300 mb-1">Menu panel (drop-downs and buttons)</p>
              <ChannelSelect guildId={guildId} value={g.panelChannelId} onChange={(id) => setGame(gm.id, { panelChannelId: id || null })} placeholder="No panel" />
              <button type="button" className={`${v.panels[gm.id] ? btn2 : btn} -mt-2`} disabled={!!busy || !g.panelChannelId} onClick={() => run(`panel:${gm.id}`, () => api.postIntelPanel(guildId, gm.id), "✅ The panel is posted.")}>
                {busy === `panel:${gm.id}` ? "Posting…" : v.panels[gm.id] ? "Update the panel" : "Post the panel"}
              </button>
              <div className="mt-1">{say(`panel:${gm.id}`)}</div>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-300 mb-1">Where 📢 Share posts</p>
              <ChannelSelect guildId={guildId} value={g.shareChannelId} onChange={(id) => setGame(gm.id, { shareChannelId: id || null })} placeholder="Same channel as the panel" />
              <p className="text-[11px] text-slate-500 -mt-2">
                {g.shareChannelId ? (
                  <>
                    Shared answers post in #{nameOf(g.shareChannelId)}.{" "}
                    <button type="button" className="text-neon-blue hover:underline" onClick={() => setGame(gm.id, { shareChannelId: null })}>
                      Post where it&apos;s tapped instead
                    </button>
                  </>
                ) : (
                  "Answers members look up stay hidden until they tap 📢 Share. Pick a channel to send shared answers there, like a chat channel. Leave it empty to post in the channel where they tapped it."
                )}
              </p>
            </div>
          </div>
        ) : (
          <p className="pb-3 text-sm text-slate-400">{gm.name} is off. Turn it on to set it up.</p>
        )}
      </SettingsSection>
    );
  };

  const robRunPart = (id: string) => {
    if (!rr.on) return <p className="text-sm text-slate-400">Turn ROB RUN on under ⚙️ Setup first.</p>;
    if (id === "clan")
      return (
        <SettingsSection title="⭐ Clan server" description="The server your clan plays on. It gets a star on the board and the server list, and members can tap ⭐ Clan server to see its uptime, fill level and when it closes.">
          <ClanServerPicker guildId={guildId} value={s.clanServer} onChange={(clanServer) => set({ clanServer })} />
        </SettingsSection>
      );
    if (id === "pings")
      return (
        <SettingsSection title="🆕 New server pings" description="A ping in Discord when a new server opens, and a heads-up before the daily ones. Spartacus checks MetaForge every 5 minutes.">
          <div className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">Ping when new servers open</p>
              <p className="text-xs text-slate-500">Only servers that open after you turn this on.</p>
            </div>
            <ToggleSwitch enabled={sp.on} onChange={(on) => setPings({ on })} label="Ping when new servers open" />
          </div>
          {sp.on && (
            <>
              <SettingRow label="Post in" help="The channel for the pings.">
                <ChannelSelect guildId={guildId} value={sp.channelId} onChange={(cid) => setPings({ channelId: cid || null })} placeholder="Pick a channel" />
              </SettingRow>
              <SettingRow label="Ping role" help="Who gets notified. Leave empty to post without a ping.">
                <RoleSelect guildId={guildId} value={sp.roleId} onChange={(rid) => setPings({ roleId: rid || null })} placeholder="No ping, just post" />
              </SettingRow>
              <SettingRow label="Regions">
                <div className="flex flex-wrap gap-2">{ROB_RUN_REGIONS.map((r) => chip(sp.regions.includes(r.id), r.name, () => setPings({ regions: flip(sp.regions, r.id) })))}</div>
              </SettingRow>
              <SettingRow label="Server types">
                <div className="flex flex-wrap gap-2">{(["ft", "vet"] as const).map((k) => chip(sp.kinds.includes(k), k === "vet" ? "Veterans" : "First-timers", () => setPings({ kinds: flip(sp.kinds, k) })))}</div>
              </SettingRow>
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">Heads-up before the daily opening</p>
                  <p className="text-xs text-slate-500">New servers open on a schedule every day. This posts before they do.</p>
                </div>
                <ToggleSwitch enabled={sp.headsUp} onChange={(headsUp) => setPings({ headsUp })} label="Heads-up before the daily opening" />
              </div>
              {sp.headsUp && (
                <SettingRow label="How early">
                  <select className={field} value={sp.headsUpMins} aria-label="How early" onChange={(e) => setPings({ headsUpMins: Number(e.target.value) as 15 | 30 | 60 })}>
                    <option value={15}>15 minutes before</option>
                    <option value={30}>30 minutes before</option>
                    <option value={60}>1 hour before</option>
                  </select>
                </SettingRow>
              )}
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">&quot;Notify me&quot; button</p>
                  <p className="text-xs text-slate-500">Members give themselves the ping role, and tap again to stop.</p>
                </div>
                <ToggleSwitch enabled={sp.optIn} onChange={(optIn) => setPings({ optIn })} label="Notify me button" />
              </div>
              <div className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold">Delete old pings</p>
                  <p className="text-xs text-slate-500">Removes a ping once its server has closed (about 7 days).</p>
                </div>
                <ToggleSwitch enabled={sp.cleanup} onChange={(cleanup) => setPings({ cleanup })} label="Delete old pings" />
              </div>
              <div className="py-3 flex flex-wrap gap-2">
                <button type="button" className={btn} disabled={!!busy || !sp.channelId} onClick={() => run("pings", () => api.robRunServerPing(guildId, "test"), "✅ Sent a test ping. Nobody was pinged.")}>
                  {busy === "pings" ? "Sending…" : "Send a test ping"}
                </button>
                {sp.optIn && (
                  <button type="button" className={btn2} disabled={!!busy || !sp.channelId || !sp.roleId} onClick={() => run("pings", () => api.robRunServerPing(guildId, "optin"), "✅ Posted the Notify me button.")}>
                    Post the Notify me button
                  </button>
                )}
              </div>
              <div className="pb-3">{say("pings")}</div>
              {sp.optIn && !sp.roleId && <p className="pb-3 text-xs text-amber-300">Pick a ping role so the Notify me button has a role to give.</p>}
            </>
          )}
        </SettingsSection>
      );
    if (id === "board")
      return (
        <SettingsSection title="🖥️ Server board" description="One post that updates itself every 10 minutes: your clan server, the veteran servers wiping next, and servers with room. Staff can tap ⭐ Change clan server on it.">
          <SettingRow label="Channel" help="Like #rob-run-servers. Members only need to read it.">
            <ChannelSelect guildId={guildId} value={s.boardChannelId} onChange={(cid) => set({ boardChannelId: cid || null })} placeholder="No board" />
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
          <SettingRow label="Servers with room to list" help="How many open servers the board lists under your clan server. 0 hides the list.">
            <div className="flex flex-wrap gap-2">
              {BOARD_SHOW_PICKS.map((n) => (
                <button key={n} type="button" aria-pressed={s.boardShow === n} onClick={() => set({ boardShow: n })} className={`rounded-lg border px-3 py-2 text-sm font-semibold ${s.boardShow === n ? "border-neon-blue bg-neon-blue/10 text-neon-blue" : "border-white/10 text-slate-300"}`}>
                  {n === 0 ? "None" : n}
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
      );
    if (id === "players")
      return (
        <SettingsSection title="👥 Players online" description="A voice channel whose name shows how many people are playing. It updates every 10 minutes.">
          <SettingRow label="Channel" help="A voice channel nobody joins. Or let Spartacus make a locked one.">
            <ChannelSelect guildId={guildId} kind="voice" value={s.playersChannelId} onChange={(cid) => set({ playersChannelId: cid || null })} placeholder="No channel" />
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
      );
    return (
      <SettingsSection title="🚨 Heist gear on alerts" description="When an Alert Buttons button or place is named after a heist, the alert shows what everyone needs to bring.">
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
    );
  };

  const tabClass = (on: boolean) => `shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold ${on ? "border-neon-blue text-white" : "border-transparent text-slate-400 hover:text-slate-200"}`;

  return (
    <div>
      <ModuleHeader
        guildId={guildId}
        moduleKey="GAME_INTEL"
        title="Game Tools"
        description="Game info in Discord for every game on MetaForge. Members look things up with /intel or drop-down menus, and each game stays in its own channels."
      />

      <div role="tablist" aria-label="Games" className="mb-4 flex gap-1 overflow-x-auto border-b border-white/10">
        <button type="button" role="tab" aria-selected={tab === "overview"} className={tabClass(tab === "overview")} onClick={() => openTab("overview")}>
          📋 Overview
        </button>
        {tabGames.map((gm) => (
          <button key={gm.id} type="button" role="tab" aria-selected={tab === gm.id} className={tabClass(tab === gm.id)} onClick={() => openTab(gm.id)}>
            {gm.emoji} {gm.name}
          </button>
        ))}
        <button type="button" className="ml-auto shrink-0 whitespace-nowrap px-3 py-2.5 text-sm font-semibold text-neon-blue" onClick={() => openTab("overview")}>
          + Add a game
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[200px_minmax(0,1fr)_400px] gap-4 items-start">
        <nav aria-label="Sections" className="flex flex-wrap gap-1 xl:flex-col">
          {subs.map(([id, label]) => (
            <button key={id} type="button" aria-current={sub === id ? "page" : undefined} onClick={() => setSubTab(id)} className={`rounded-lg px-3 py-2 text-left text-sm ${sub === id ? "bg-neon-blue/15 text-neon-blue font-semibold" : "text-slate-300 hover:bg-white/5"}`}>
              {label}
            </button>
          ))}
        </nav>

        <div>
          {!game && sub === "games" && (
            <SettingsSection title="🎮 Games" description={`Turn on the games your server plays. Each one gets its own tab. ${onCount} on now.`}>
              <div className="grid gap-2 py-3 md:grid-cols-2">{INTEL_GAMES.map(overviewRow)}</div>
            </SettingsSection>
          )}
          {!game && sub === "how" && (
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
          )}
          {game && sub === "setup" && setupSection(game)}
          {game?.id === "rob-run" && sub !== "setup" && robRunPart(sub)}
          {game?.id === "rob-run" && (
            <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/25 bg-amber-400/[0.06] px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">🎯 Collection Check: free ROB RUN overlay for Windows</p>
                <p className="text-xs text-slate-400">Reads your inventory and labels each item KEEP (the Collection Table still needs it) or SELL. Members sign in with Discord and are let in by hand.</p>
              </div>
              <a href="/collection-check" target="_blank" rel="noreferrer" className="shrink-0 rounded-lg bg-amber-400 px-3.5 py-2 text-sm font-semibold text-slate-950 hover:brightness-110">
                ⬇ Download
              </a>
            </div>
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
            {!game && (
              <select aria-label="Preview a game" className="bg-base-950 border border-white/10 rounded-lg p-1.5 text-xs max-w-[60%]" value={pg.id} onChange={(e) => setPreview(e.target.value)}>
                {INTEL_GAMES.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.emoji} {g.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="grid gap-5">
            <div>
              <p className="text-xs text-slate-500 mb-1">The panel</p>
              <DiscordMessage>
                <DiscordEmbed
                  color={hex(pg.color)}
                  title={`${pg.emoji} ${pg.name} Tools`}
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

"use client";

import { useEffect, useRef, useState } from "react";
import { api, type SoundboardSoundView } from "../../../../lib/api";
import { combinedStatus, useTool } from "../../../../lib/useTool";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { RolesPicker } from "../../../../components/ui/RolesPicker";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { NumberInput, SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";
import { btnBlue, btnGhost, card, ChannelsPicker, CommandList, DaysPicker, input, Msg, RemoveButton, TimeInput, ToolHeader } from "../../../../components/tools/ToolBits";

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("Couldn't read the file."));
    r.readAsDataURL(file);
  });
}

function Soundboard({ guildId }: { guildId: string }) {
  const confirm = useConfirm();
  const [data, setData] = useState<{ sounds: SoundboardSoundView[]; slots: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | undefined>();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const audio = useRef<HTMLAudioElement | null>(null);

  const load = () =>
    api
      .getSounds(guildId)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e) => setError((e as Error).message));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  async function act(fn: () => Promise<string>) {
    setBusy(true);
    try {
      setMsg({ ok: true, text: await fn() });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function play(url: string) {
    audio.current?.pause();
    audio.current = new Audio(url);
    void audio.current.play().catch(() => null);
  }

  if (error) return <p className="text-sm text-rose-400 py-3">{error}</p>;
  if (!data) return <p className="text-sm text-slate-400 py-3">Loading sounds…</p>;
  return (
    <div className="flex flex-col gap-4 py-3">
      <p className="text-sm text-slate-400">
        {data.sounds.length} of {data.slots} sound slots used.
      </p>
      <ul className="flex flex-col gap-2">
        {data.sounds.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 text-sm">
            <button type="button" className={btnGhost} onClick={() => play(s.url)} aria-label={`Play ${s.name}`}>
              ▶
            </button>
            <span className="w-6 text-center">{s.emoji ?? ""}</span>
            <input className={`${input} w-44`} value={edits[s.id] ?? s.name} maxLength={32} onChange={(e) => setEdits((x) => ({ ...x, [s.id]: e.target.value }))} aria-label={`Name of ${s.name}`} />
            {edits[s.id] !== undefined && edits[s.id] !== s.name && (
              <button type="button" className={btnBlue} disabled={busy} onClick={() => act(async () => { await api.editSound(guildId, s.id, { name: edits[s.id] }); setEdits((x) => { const n = { ...x }; delete n[s.id]; return n; }); return "Renamed."; })}>
                Save name
              </button>
            )}
            <span className="text-slate-500 flex-1">{s.by ? `added by ${s.by}` : ""}</span>
            <RemoveButton
              label={`Remove ${s.name}`}
              onClick={async () => {
                if (await confirm("It's deleted from the server's soundboard.", { title: `Remove "${s.name}"?`, confirmLabel: "Remove", danger: true })) void act(async () => { await api.removeSound(guildId, s.id); return `Removed "${s.name}".`; });
              }}
            />
          </li>
        ))}
      </ul>
      <div className={card}>
        <h4 className="text-sm font-semibold text-slate-200">Add a sound</h4>
        <div className="flex flex-wrap items-center gap-2">
          <input type="file" accept="audio/mpeg,audio/ogg,.mp3,.ogg" onChange={(e) => setFile(e.target.files?.[0] ?? null)} aria-label="Sound file" className="text-sm" />
          <input className={`${input} w-44`} placeholder="Name" maxLength={32} value={name} onChange={(e) => setName(e.target.value)} aria-label="Sound name" />
          <input className={`${input} w-20`} placeholder="Emoji" maxLength={8} value={emoji} onChange={(e) => setEmoji(e.target.value)} aria-label="Emoji (optional)" />
          <button
            type="button"
            className={btnBlue}
            disabled={busy || !file || name.trim().length < 2 || data.sounds.length >= data.slots}
            onClick={() =>
              act(async () => {
                if (!file) return "";
                if (file.size > 512 * 1024) throw new Error("That file is over 512 KB. Trim it shorter.");
                const s = await api.addSound(guildId, { name: name.trim(), data: await toBase64(file), contentType: file.type === "audio/ogg" || file.name.endsWith(".ogg") ? "audio/ogg" : "audio/mpeg", volume: 1, emoji });
                setName("");
                setEmoji("");
                setFile(null);
                return `Added "${s.name}".`;
              })
            }
          >
            {busy ? "Working…" : "Upload"}
          </button>
        </div>
        <p className="text-xs text-slate-500">MP3 or OGG, up to 512 KB and 5.2 seconds. Spartacus needs Create Expressions and Manage Expressions.</p>
      </div>
      <Msg m={msg} />
    </div>
  );
}

export default function VoiceToolsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const joinLog = useTool(guildId, "voiceJoinLog");
  const afk = useTool(guildId, "afkMove");
  const role = useTool(guildId, "inVoiceRole");
  const vip = useTool(guildId, "vipPass");
  const hours = useTool(guildId, "voiceHours");
  const kick = useTool(guildId, "voteKick");

  const all = [joinLog, afk, role, vip, hours, kick];
  if (all.some((t) => t.error)) return <p className="text-rose-400">{all.find((t) => t.error)?.error}</p>;
  if (!joinLog.value || !afk.value || !role.value || !vip.value || !hours.value || !kick.value) return <p className="text-slate-400">Loading…</p>;
  const status = combinedStatus(all.map((t) => t.status));
  const hv = hours.value;

  return (
    <div>
      <ToolHeader icon="🎙️" title="Voice Tools" description="Join log in voice chats, AFK auto-move, an in-voice role, VIP pass for full rooms, open hours, vote kick, the soundboard, and /voice commands." />

      <SettingsSection title="📋 Join log in voice chat" description="Posts who joined and left in each voice channel's own text chat, so you can see who was there.">
        <SettingRow label="Join log">
          <ToggleSwitch enabled={joinLog.value.enabled} onChange={(on) => joinLog.set({ enabled: on })} label="Join log" />
        </SettingRow>
        <SettingRow label="Show leaves too">
          <ToggleSwitch enabled={joinLog.value.showLeaves} onChange={(on) => joinLog.set({ showLeaves: on })} label="Show leaves too" />
        </SettingRow>
        <SettingRow label="Only these voice channels" help="Leave empty for every voice channel." wide>
          <ChannelsPicker guildId={guildId} kind="voice" value={joinLog.value.channelIds} onChange={(ids) => joinLog.set({ channelIds: ids })} empty="Every voice channel." add="Add a voice channel" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="💤 AFK auto-move" description="Moves people to the AFK channel when they've been muted and deafened for a while.">
        <SettingRow label="AFK auto-move">
          <ToggleSwitch enabled={afk.value.enabled} onChange={(on) => afk.set({ enabled: on })} label="AFK auto-move" />
        </SettingRow>
        <SettingRow label="After (minutes)">
          <NumberInput label="Minutes" value={afk.value.minutes} min={2} max={240} onChange={(n) => afk.set({ minutes: n })} />
        </SettingRow>
        <SettingRow label="Only when alone" help="Leave people alone if someone else is in the channel with them.">
          <ToggleSwitch enabled={afk.value.onlyAlone} onChange={(on) => afk.set({ onlyAlone: on })} label="Only when alone" />
        </SettingRow>
        <SettingRow label="AFK channel" help="Leave empty to use the AFK channel in your Discord server settings.">
          <ChannelSelect guildId={guildId} kind="voice" value={afk.value.afkChannelId} onChange={(id) => afk.set({ afkChannelId: id || null })} placeholder="Server's AFK channel" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🎧 In-voice role" description="Gives a role while someone is in voice and takes it away when they leave. Use it to unlock a hidden text channel for people in voice.">
        <SettingRow label="In-voice role">
          <ToggleSwitch enabled={role.value.enabled} onChange={(on) => role.set({ enabled: on })} label="In-voice role" />
        </SettingRow>
        <SettingRow label="Role to give" required>
          <RoleSelect guildId={guildId} value={role.value.roleId} onChange={(id) => role.set({ roleId: id || null })} placeholder="Pick a role" />
        </SettingRow>
        <SettingRow label="Only these voice channels" help="Leave empty for every voice channel (the AFK channel never counts)." wide>
          <ChannelsPicker guildId={guildId} kind="voice" value={role.value.channelIds} onChange={(ids) => role.set({ channelIds: ids })} empty="Every voice channel." add="Add a voice channel" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="⭐ VIP full-room pass" description="Members with these roles can use /voice join to get moved into a voice channel even when it's full.">
        <SettingRow label="VIP pass">
          <ToggleSwitch enabled={vip.value.enabled} onChange={(on) => vip.set({ enabled: on })} label="VIP pass" />
        </SettingRow>
        <SettingRow label="VIP roles" wide>
          <RolesPicker guildId={guildId} value={vip.value.roleIds} onChange={(ids) => vip.set({ roleIds: ids })} />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🕖 Voice open hours" description="Voice channels that only open at set times, like a tournament room on Fridays. Outside the hours nobody can join. Uses the time zone on the Channel Tools page.">
        <SettingRow label="Open hours">
          <ToggleSwitch enabled={hv.enabled} onChange={(on) => hours.set({ enabled: on })} label="Open hours" />
        </SettingRow>
        <div className="flex flex-col gap-3 py-3">
          {hv.rules.map((r, n) => {
            const edit = (patch: Partial<typeof r>) => hours.set({ rules: hv.rules.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
            return (
              <div key={n} className={card}>
                <ChannelSelect guildId={guildId} kind="voice" value={r.channelId} onChange={(id) => edit({ channelId: id })} />
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
                  Open from <TimeInput value={r.start} onChange={(t) => edit({ start: t })} label="Opens at" /> to <TimeInput value={r.end} onChange={(t) => edit({ end: t })} label="Closes at" />
                </div>
                <DaysPicker value={r.days} onChange={(d) => edit({ days: d })} />
                <div className="flex items-center gap-3 text-sm text-slate-300">
                  <ToggleSwitch enabled={r.clearAtClose} onChange={(on) => edit({ clearAtClose: on })} label="Disconnect everyone at closing time" size="sm" />
                  Disconnect everyone at closing time
                </div>
                <div>
                  <RemoveButton onClick={() => hours.set({ rules: hv.rules.filter((_, i) => i !== n) })} label="Remove these open hours" />
                </div>
              </div>
            );
          })}
          <div>
            <button type="button" className={btnGhost} disabled={hv.rules.length >= 20} onClick={() => hours.set({ rules: [...hv.rules, { channelId: "", start: "19:00", end: "23:00", days: [5], clearAtClose: false }] })}>
              + Add a voice channel
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="🗳️ Vote kick" description="People in a voice channel can vote to remove someone who's being a problem with /voice votekick. Staff can't be voted out.">
        <SettingRow label="Vote kick">
          <ToggleSwitch enabled={kick.value.enabled} onChange={(on) => kick.set({ enabled: on })} label="Vote kick" />
        </SettingRow>
        <SettingRow label="Only in squad (temp) channels">
          <ToggleSwitch enabled={kick.value.onlyTempChannels} onChange={(on) => kick.set({ onlyTempChannels: on })} label="Only in squad channels" />
        </SettingRow>
        <SettingRow label="Yes votes needed (at least)" help="It also always needs more than half of the others in the channel.">
          <NumberInput label="Yes votes needed" value={kick.value.minVoters} min={2} max={10} onChange={(n) => kick.set({ minVoters: n })} />
        </SettingRow>
        <SettingRow label="Can't rejoin for (minutes)" help="0 = they can rejoin straight away.">
          <NumberInput label="Minutes blocked" value={kick.value.blockMinutes} min={0} max={1440} onChange={(n) => kick.set({ blockMinutes: n })} />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🔊 Soundboard" description="Play, add, rename and remove your server's soundboard sounds.">
        <Soundboard guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="⌨️ Commands">
        <CommandList
          items={[
            { cmd: "/voice status", what: "set the status line under a voice channel's name (anyone in it can)" },
            { cmd: "/voice queue", what: "a raise-hand line for talks and events: Raise hand, Next speaker, Clear" },
            { cmd: "/voice moveall", what: "move everyone from one voice channel to another (Move Members)" },
            { cmd: "/voice endall", what: "disconnect everyone from a channel when an event ends (Move Members)" },
            { cmd: "/voice join", what: "VIP pass: get moved into a full channel" },
            { cmd: "/voice votekick", what: "start a vote to remove someone from your voice channel" },
          ]}
        />
      </SettingsSection>

      <SaveStatus status={status} onSave={() => Promise.all(all.map((t) => t.save()))} />
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { api, type ChannelToolsView } from "../../../../lib/api";
import { combinedStatus, useTool } from "../../../../lib/useTool";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { NumberInput, SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { btnBlue, btnGhost, card, CommandList, DaysPicker, input, Msg, RemoveButton, TimeInput, ToolHeader, useChannelNames, ZoneSelect } from "../../../../components/tools/ToolBits";

const ago = (iso: string) => {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 86_400_000);
  return d < 1 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
};

export default function ChannelToolsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const clock = useTool(guildId, "serverClock");
  const slow = useTool(guildId, "peakSlowmode");
  const archive = useTool(guildId, "autoArchive");
  const topics = useTool(guildId, "rotatingTopics");
  const threads = useTool(guildId, "autoThreads");
  const order = useTool(guildId, "orderLock");
  const [view, setView] = useState<ChannelToolsView | null>(null);
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [topicText, setTopicText] = useState<Record<number, string>>({});
  const names = useChannelNames(guildId);

  const load = () => api.getChannelTools(guildId).then(setView).catch(() => setView(null));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  async function run(key: string, fn: () => Promise<string>) {
    setBusy(key);
    try {
      const text = await fn();
      setMsg((m) => ({ ...m, [key]: { ok: true, text } }));
    } catch (e) {
      setMsg((m) => ({ ...m, [key]: { ok: false, text: (e as Error).message || "Couldn't reach the bot. Try again in a minute." } }));
    } finally {
      setBusy(null);
    }
  }

  const all = [clock, slow, archive, topics, threads, order];
  if (all.some((t) => t.error)) return <p className="text-rose-400">{all.find((t) => t.error)?.error}</p>;
  if (!clock.value || !slow.value || !archive.value || !topics.value || !threads.value || !order.value) return <p className="text-slate-400">Loading…</p>;
  const status = combinedStatus(all.map((t) => t.status));
  const saveAll = () => Promise.all(all.map((t) => t.save()));

  const sv = slow.value;
  const av = archive.value;
  const tv = topics.value;
  const th = threads.value;

  return (
    <div>
      <ToolHeader icon="🗂️" title="Channel Tools" description="Slow mode at busy times, archive quiet channels, rotating topics, auto-threads and a channel order lock. Plus /channels and the Message tools menu." />

      <SettingsSection title="🕒 Server time zone" description="Used by every tool here that runs at set times.">
        <SettingRow label="Time zone">
          <ZoneSelect value={clock.value.timeZone} onChange={(tz) => clock.set({ timeZone: tz })} />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🐢 Peak-hour slow mode" description="Turns slow mode on in a channel during your busiest hours, then puts it back how it was.">
        <SettingRow label="Peak-hour slow mode">
          <ToggleSwitch enabled={sv.enabled} onChange={(on) => slow.set({ enabled: on })} label="Peak-hour slow mode" />
        </SettingRow>
        <div className="flex flex-col gap-3 py-3">
          {sv.rules.map((r, n) => {
            const edit = (patch: Partial<typeof r>) => slow.set({ rules: sv.rules.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
            return (
              <div key={n} className={card}>
                <ChannelSelect guildId={guildId} value={r.channelId} onChange={(id) => edit({ channelId: id })} />
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
                  From <TimeInput value={r.start} onChange={(t) => edit({ start: t })} label="Start time" /> to <TimeInput value={r.end} onChange={(t) => edit({ end: t })} label="End time" />, one message every
                  <input type="number" className={`${input} w-20`} min={1} max={21600} value={r.seconds} onChange={(e) => edit({ seconds: Number(e.target.value) || 1 })} aria-label="Seconds between messages" /> seconds
                </div>
                <DaysPicker value={r.days} onChange={(d) => edit({ days: d })} />
                <div>
                  <RemoveButton onClick={() => slow.set({ rules: sv.rules.filter((_, i) => i !== n) })} label="Remove this slow mode time" />
                </div>
              </div>
            );
          })}
          <div>
            <button type="button" className={btnGhost} disabled={sv.rules.length >= 25} onClick={() => slow.set({ rules: [...sv.rules, { channelId: "", start: "20:00", end: "23:00", seconds: 5, days: [0, 1, 2, 3, 4, 5, 6] }] })}>
              + Add a channel
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="📦 Auto-archive quiet channels" description="Text channels with no messages for a while move to an Archive category and become read-only. Members can still read them, and one tap brings them back with their old place and permissions.">
        <SettingRow label="Auto-archive">
          <ToggleSwitch enabled={av.enabled} onChange={(on) => archive.set({ enabled: on })} label="Auto-archive" />
        </SettingRow>
        <SettingRow label="Archive after (days quiet)">
          <NumberInput label="Days quiet" value={av.days} min={7} max={365} onChange={(n) => archive.set({ days: n })} />
        </SettingRow>
        <SettingRow label="Archive category" help="Leave empty and Spartacus makes '📦 Archive' (or uses one with Archive in its name).">
          <ChannelSelect guildId={guildId} kind="category" value={av.categoryId} onChange={(id) => archive.set({ categoryId: id || null })} placeholder="Spartacus makes one" />
        </SettingRow>
        <SettingRow label="Never archive" help="Channels or whole categories to skip. Rules, system and announcement-update channels are always skipped." wide>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap gap-2">
              {av.skipIds.map((id) => (
                <button key={id} type="button" className="rounded-full bg-white/10 px-3 py-1 text-sm" onClick={() => archive.set({ skipIds: av.skipIds.filter((x) => x !== id) })} aria-label="Remove from skip list">
                  {names[id] ?? "deleted channel"} ✕
                </button>
              ))}
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <ChannelSelect guildId={guildId} value={null} showCurrent={false} placeholder="Add a channel" onChange={(id) => id && archive.set({ skipIds: [...new Set([...av.skipIds, id])] })} />
              <ChannelSelect guildId={guildId} kind="category" value={null} showCurrent={false} placeholder="Add a whole category" onChange={(id) => id && archive.set({ skipIds: [...new Set([...av.skipIds, id])] })} />
            </div>
          </div>
        </SettingRow>
        {view && (
          <div className="flex flex-col gap-4 py-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-200 mb-2">Quiet for {av.days}+ days now ({view.wouldArchive.length})</h4>
              {view.wouldArchive.length === 0 ? (
                <p className="text-sm text-slate-500">None right now.</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {view.wouldArchive.map((c) => (
                    <li key={c.channelId} className="flex items-center gap-3 text-sm">
                      <span className="flex-1">#{c.name} <span className="text-slate-500">· last message {ago(c.lastMessageAt)}</span></span>
                      <button type="button" className={btnGhost} disabled={!!busy} onClick={() => run("arch", async () => { await archive.save(); await api.archiveChannelNow(guildId, c.channelId); await load(); return `Archived #${c.name}.`; })}>
                        Archive now
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h4 className="text-sm font-semibold text-slate-200 mb-2">Archived ({view.archived.length})</h4>
              {view.archived.length === 0 ? (
                <p className="text-sm text-slate-500">Nothing archived yet.</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {view.archived.map((c) => (
                    <li key={c.channelId} className="flex items-center gap-3 text-sm">
                      <span className="flex-1">#{c.name} <span className="text-slate-500">· archived {ago(c.at)}</span></span>
                      <button type="button" className={btnBlue} disabled={!!busy} onClick={() => run("arch", async () => { await api.unarchiveChannel(guildId, c.channelId); await load(); return `Brought back #${c.name}.`; })}>
                        Bring back
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Msg m={msg.arch} />
          </div>
        )}
      </SettingsSection>

      <SettingsSection title="🔁 Rotating channel topic" description="Changes a channel's topic from your list every few hours: tips, rules, links. Discord allows a topic change about every 5 minutes, so an hour is the shortest.">
        <SettingRow label="Rotating topics">
          <ToggleSwitch enabled={tv.enabled} onChange={(on) => topics.set({ enabled: on })} label="Rotating topics" />
        </SettingRow>
        <div className="flex flex-col gap-3 py-3">
          {tv.rules.map((r, n) => {
            const edit = (patch: Partial<typeof r>) => topics.set({ rules: tv.rules.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
            return (
              <div key={n} className={card}>
                <ChannelSelect guildId={guildId} value={r.channelId} onChange={(id) => edit({ channelId: id })} />
                <label className="flex items-center gap-2 text-sm text-slate-300">
                  Change every <input type="number" className={`${input} w-20`} min={1} max={168} value={r.hours} onChange={(e) => edit({ hours: Number(e.target.value) || 1 })} aria-label="Hours between changes" /> hours
                </label>
                <textarea
                  className={`${input} min-h-[110px] w-full`}
                  value={topicText[n] ?? r.topics.join("\n")}
                  onChange={(e) => setTopicText((t) => ({ ...t, [n]: e.target.value }))}
                  onBlur={() => edit({ topics: (topicText[n] ?? r.topics.join("\n")).split("\n").map((t) => t.trim()).filter(Boolean) })}
                  aria-label="Topics, one per line"
                  placeholder={"One topic per line\nTip: use /lfg to find a squad fast."}
                />
                <div>
                  <RemoveButton onClick={() => { setTopicText({}); topics.set({ rules: tv.rules.filter((_, i) => i !== n) }); }} label="Remove this rotating topic" />
                </div>
              </div>
            );
          })}
          <p className="text-xs text-slate-500">A channel is only saved once it has at least one topic.</p>
          <div>
            <button type="button" className={btnGhost} disabled={tv.rules.length >= 10} onClick={() => topics.set({ rules: [...tv.rules, { channelId: "", topics: ["Welcome! Read the rules channel first."], hours: 6 }] })}>
              + Add a channel
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="🧵 Auto-threads" description="Every message in these channels gets its own thread, so replies don't clutter the channel. Good for clips, suggestions and LFG.">
        <SettingRow label="Auto-threads">
          <ToggleSwitch enabled={th.enabled} onChange={(on) => threads.set({ enabled: on })} label="Auto-threads" />
        </SettingRow>
        <div className="flex flex-col gap-3 py-3">
          {th.rules.map((r, n) => {
            const edit = (patch: Partial<typeof r>) => threads.set({ rules: th.rules.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
            return (
              <div key={n} className={card}>
                <ChannelSelect guildId={guildId} value={r.channelId} onChange={(id) => edit({ channelId: id })} />
                <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
                  Thread name
                  <select className={input} value={r.naming} onChange={(e) => edit({ naming: e.target.value === "fixed" ? "fixed" : "words" })} aria-label="Thread name">
                    <option value="words">First words of the message</option>
                    <option value="fixed">Always the same name</option>
                  </select>
                  {r.naming === "fixed" && <input className={input} value={r.fixedName} maxLength={80} onChange={(e) => edit({ fixedName: e.target.value })} aria-label="Thread name" />}
                  Hide after
                  <select className={input} value={r.archiveMinutes} onChange={(e) => edit({ archiveMinutes: Number(e.target.value) as typeof r.archiveMinutes })} aria-label="Hide thread after">
                    <option value={60}>1 hour quiet</option>
                    <option value={1440}>1 day quiet</option>
                    <option value={4320}>3 days quiet</option>
                    <option value={10080}>1 week quiet</option>
                  </select>
                </div>
                <div className="flex items-center gap-3 text-sm text-slate-300">
                  <ToggleSwitch enabled={r.onlyWithMedia} onChange={(on) => edit({ onlyWithMedia: on })} label="Only messages with a picture, video or link" size="sm" />
                  Only messages with a picture, video or link
                </div>
                <div>
                  <RemoveButton onClick={() => threads.set({ rules: th.rules.filter((_, i) => i !== n) })} label="Remove this auto-thread channel" />
                </div>
              </div>
            );
          })}
          <div>
            <button type="button" className={btnGhost} disabled={th.rules.length >= 25} onClick={() => threads.set({ rules: [...th.rules, { channelId: "", naming: "words", fixedName: "Replies", archiveMinutes: 1440, onlyWithMedia: false }] })}>
              + Add a channel
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="📌 Channel order lock" description="Saves your channel layout. If channels get dragged around by accident, Spartacus puts them back a few seconds later. New channels stay wherever you put them.">
        <SettingRow label="Lock the channel order" help={view?.layoutSavedAt ? `Layout saved ${ago(view.layoutSavedAt)} (${view.layoutCount} channels).` : "Save the layout first."}>
          <ToggleSwitch enabled={order.value.enabled} onChange={(on) => order.set({ enabled: on })} label="Lock the channel order" disabled={!view?.layoutSavedAt && !order.value.enabled} />
        </SettingRow>
        <div className="py-3 flex flex-col gap-2">
          <div>
            <button
              type="button"
              className={btnBlue}
              disabled={!!busy}
              onClick={() =>
                run("layout", async () => {
                  const r = await api.saveChannelLayout(guildId);
                  await load();
                  return `Saved the layout of ${r.count} channels. Moving things on purpose? Save again afterwards.`;
                })
              }
            >
              {busy === "layout" ? "Saving…" : "Save the current layout"}
            </button>
          </div>
          <Msg m={msg.layout} />
        </div>
      </SettingsSection>

      <SettingsSection title="⌨️ Commands" description="For staff with Manage Channels (or Manage Messages for the menu).">
        <CommandList
          items={[
            { cmd: "/channels clone", what: "copy a channel with its topic, slow mode and permissions, placed right under it" },
            { cmd: "/channels bulk", what: 'make up to 25 channels at once: names:"apex, cod, r6" in one category' },
            { cmd: "/channels check", what: "find channels whose permissions don't match their category, then sync them" },
            { cmd: "/channels export", what: "save a channel's messages as a file you can open in any browser" },
            { cmd: "Message tools", what: "long-press or right-click a message → Apps → Message tools: move or copy it (and the ones after it) to another channel" },
          ]}
        />
      </SettingsSection>

      <SaveStatus status={status} onSave={saveAll} />
    </div>
  );
}

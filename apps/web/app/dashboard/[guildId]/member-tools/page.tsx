"use client";

import { useEffect, useState } from "react";
import { FIND_TOPICS_MAX, lootMoney, splitLoot, type FindTopic, type MemberToolsSettings } from "@spartacus/shared";
import { api } from "../../../../lib/api";
import { useAutoSave } from "../../../../lib/useAutoSave";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { EmojiPicker } from "../../../../components/ui/EmojiPicker";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../../../../components/ui/DiscordPreview";

const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const SAMPLE_PEOPLE = ["Jay", "Mo", "Rex", "Kai"];
const blankTopic = (): FindTopic => ({ label: "", emoji: "", channelId: "", note: "" });

// A tool's on/off line at the top of its section.
function ToolSwitch({ title, about, on, onChange }: { title: string; about: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-xs text-slate-500">{about}</p>
      </div>
      <ToggleSwitch enabled={on} onChange={onChange} label={title} />
    </div>
  );
}

export default function MemberToolsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const [s, setS] = useState<MemberToolsSettings | null>(null);
  const [posted, setPosted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.getMemberTools(guildId).then((v) => {
      setS(v.settings);
      setPosted(v.posted);
    });
  }, [guildId]);

  // Topics still being filled in aren't saved yet, so keep what's on screen.
  async function save() {
    if (!s) return;
    const v = await api.saveMemberTools(guildId, s);
    setPosted(v.posted);
  }
  const autoSave = useAutoSave(s, save);

  async function post() {
    if (!s) return;
    setBusy(true);
    setResult(null);
    try {
      await api.saveMemberTools(guildId, s);
      const v = await api.postFindPanel(guildId);
      setPosted(v.posted);
      setResult(v.panelError ? { ok: false, text: v.panelError } : { ok: true, text: "✅ Posted. Members can tap it now." });
    } catch {
      setResult({ ok: false, text: "Couldn't post. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  if (!s) return <p className="text-slate-400">Loading…</p>;
  const set = (p: Partial<MemberToolsSettings>) => setS({ ...s, ...p });
  const setTopic = (i: number, p: Partial<FindTopic>) => set({ findTopics: s.findTopics.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const moveTopic = (i: number, by: number) => {
    const list = [...s.findTopics];
    const [t] = list.splice(i, 1);
    list.splice(i + by, 0, t);
    set({ findTopics: list });
  };
  const ready = s.findTopics.filter((t) => t.label.trim() && t.channelId);
  const sample = splitLoot(250_000, SAMPLE_PEOPLE.length, s.splitCut);
  const money = (n: number) => lootMoney(n, s.currency);

  return (
    <div>
      <ModuleHeader
        guildId={guildId}
        moduleKey="MEMBER_TOOLS"
        title="Member Tools"
        description="Tools that make the server easier to use: /split shares loot fairly, /find jumps to the right channel, and reacting 🔖 saves any message to your DMs."
      />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_420px] gap-4 items-start">
        <div>
          <SettingsSection title="💰 Loot split" description="/split amount:250k shares it between everyone in your voice channel, or the people you @ in who.">
            <ToolSwitch title="Loot split" about="Members can use /split." on={s.splitOn} onChange={(v) => set({ splitOn: v })} />
            {s.splitOn && (
              <>
                <SettingRow label="Clan bank cut" help="% kept for the clan bank before sharing. 0 = everything is shared." tip="Anything that doesn't split evenly also goes to the bank. Members can change it for one split with the bank option.">
                  <div className="flex items-center gap-2">
                    <input type="number" inputMode="numeric" min={0} max={100} className={`${field} w-24`} value={s.splitCut} aria-label="Clan bank cut" onChange={(e) => set({ splitCut: Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))) })} />
                    <span className="text-sm text-slate-400">%</span>
                  </div>
                </SettingRow>
                <SettingRow label="Money sign" help="Shown before amounts, like $ or 💵. Leave empty for none.">
                  <input className={`${field} w-24`} maxLength={4} value={s.currency} aria-label="Money sign" onChange={(e) => set({ currency: e.target.value })} />
                </SettingRow>
              </>
            )}
          </SettingsSection>

          <SettingsSection title="🧭 Find a channel" description="/find shows a button for each topic that jumps straight to its channel.">
            <ToolSwitch title="Find a channel" about="Members can use /find and the 🧭 button." on={s.findOn} onChange={(v) => set({ findOn: v })} />
            {s.findOn && (
              <>
                <SettingRow label="Title" wide>
                  <input className={field} maxLength={200} value={s.findTitle} aria-label="Title" onChange={(e) => set({ findTitle: e.target.value })} />
                </SettingRow>
                <SettingRow label={`Topics (${s.findTopics.length}/${FIND_TOPICS_MAX})`} help="Each topic is one button. A topic needs a name and a channel." wide>
                  <div className="grid gap-3">
                    {s.findTopics.map((t, i) => (
                      <div key={i} className="rounded-xl border border-white/10 p-3 grid gap-2">
                        <div className="flex gap-2 items-start">
                          <div className="shrink-0">
                            <EmojiPicker guildId={guildId} value={t.emoji} onChange={(emoji) => setTopic(i, { emoji })} popover placeholder="Emoji" />
                          </div>
                          <input className={`${field} flex-1`} maxLength={80} placeholder="Like Join runs" value={t.label} aria-label={`Topic ${i + 1} name`} onChange={(e) => setTopic(i, { label: e.target.value })} />
                        </div>
                        <ChannelSelect guildId={guildId} value={t.channelId || null} onChange={(channelId) => setTopic(i, { channelId: channelId || "" })} placeholder="Pick the channel" />
                        <input className={field} maxLength={100} placeholder="Optional: a short line, like Sign up for tonight's runs" value={t.note} aria-label={`Topic ${i + 1} note`} onChange={(e) => setTopic(i, { note: e.target.value })} />
                        <div className="flex gap-2">
                          <button type="button" disabled={i === 0} onClick={() => moveTopic(i, -1)} className="rounded-lg border border-white/10 px-3 py-1.5 text-sm disabled:opacity-30" aria-label="Move up">
                            ↑
                          </button>
                          <button type="button" disabled={i === s.findTopics.length - 1} onClick={() => moveTopic(i, 1)} className="rounded-lg border border-white/10 px-3 py-1.5 text-sm disabled:opacity-30" aria-label="Move down">
                            ↓
                          </button>
                          <button type="button" onClick={() => set({ findTopics: s.findTopics.filter((_, j) => j !== i) })} className="ml-auto text-sm text-slate-400 hover:text-rose-400">
                            Remove
                          </button>
                        </div>
                        {(!t.label.trim() || !t.channelId) && <p className="text-xs text-amber-300">Needs a name and a channel before it's saved.</p>}
                      </div>
                    ))}
                    {s.findTopics.length < FIND_TOPICS_MAX && (
                      <button type="button" onClick={() => set({ findTopics: [...s.findTopics, blankTopic()] })} className="justify-self-start text-sm font-semibold text-neon-blue hover:underline">
                        + Add a topic
                      </button>
                    )}
                  </div>
                </SettingRow>
                <SettingRow label="🧭 Button in a channel" help="Optional. Posts a Find a channel button, like in your welcome channel, so new members don't need the command.">
                  <ChannelSelect guildId={guildId} value={s.findChannelId} onChange={(id) => set({ findChannelId: id || null })} placeholder="Don't post a button" />
                </SettingRow>
                {s.findChannelId && (
                  <div className="pb-3 grid gap-2">
                    <button type="button" disabled={busy || !ready.length} onClick={post} className="justify-self-start rounded-lg bg-neon-blue/20 border border-neon-blue/40 px-4 py-2.5 text-sm font-semibold text-neon-blue disabled:opacity-40">
                      {busy ? "Posting…" : posted ? "Update the button" : "Post the button"}
                    </button>
                    {!ready.length && <p className="text-xs text-slate-500">Add a topic first.</p>}
                    {result && <p className={`text-xs ${result.ok ? "text-emerald-400" : "text-rose-400"}`}>{result.text}</p>}
                  </div>
                )}
              </>
            )}
          </SettingsSection>

          <SettingsSection title="🔖 Save a message" description="React to any message and Spartacus DMs you a copy with a link back to it. The reaction is taken off so nobody else sees it.">
            <ToolSwitch title="Save a message" about="Members can save messages by reacting." on={s.saveOn} onChange={(v) => set({ saveOn: v })} />
            {s.saveOn && (
              <SettingRow label="Emoji to react with" help="🔖 unless you pick another.">
                <EmojiPicker guildId={guildId} value={s.saveEmoji} onChange={(saveEmoji) => set({ saveEmoji: saveEmoji || "🔖" })} popover />
              </SettingRow>
            )}
          </SettingsSection>
        </div>

        <NeonCard>
          <p className="font-medium mb-3">Preview</p>
          <div className="grid gap-5">
            {s.splitOn && (
              <div>
                <p className="text-xs text-slate-500 mb-1">/split amount:250k</p>
                <DiscordMessage>
                  <DiscordEmbed
                    color="#2e7d46"
                    title={`💰 Loot split: ${money(250_000)}`}
                    description={[
                      `**4** people in 🔊 Runs · **${money(sample.each)}** each`,
                      sample.bank ? `🏦 Clan bank: **${money(sample.bank)}**${s.splitCut ? ` (${s.splitCut}%)` : ""}` : "",
                      "",
                      ...SAMPLE_PEOPLE.map((p) => `@${p} · ${money(sample.each)}`),
                    ]
                      .filter((l, i) => l || i > 1)
                      .join("\n")}
                    footer="Split by Jay"
                  />
                </DiscordMessage>
              </div>
            )}
            {s.findOn && (
              <div>
                <p className="text-xs text-slate-500 mb-1">/find (only they see it)</p>
                <DiscordMessage ephemeral>
                  <DiscordEmbed color="#f26a1b" title={s.findTitle} description={ready.some((t) => t.note) ? ready.filter((t) => t.note).map((t) => `${t.emoji || "•"} **${t.label}** · ${t.note}`).join("\n") : "Tap a button to jump to the right channel."} />
                  <DiscordButtonRow>
                    {ready.length ? ready.map((t, i) => <DiscordButton key={i} label={t.label} emoji={t.emoji || null} style="link" />) : <DiscordButton label="Add a topic" style="link" disabled />}
                  </DiscordButtonRow>
                </DiscordMessage>
              </div>
            )}
            {s.saveOn && (
              <div>
                <p className="text-xs text-slate-500 mb-1">The DM after reacting {s.saveEmoji}</p>
                <DiscordMessage>
                  <DiscordEmbed color="#f26a1b" author="Mo" title="🔖 Saved from #rob-runs" description="Meet at the north gate, backup spot is the dam." timestamp />
                  <DiscordButtonRow>
                    <DiscordButton label="Jump to message" style="link" />
                  </DiscordButtonRow>
                </DiscordMessage>
              </div>
            )}
          </div>
        </NeonCard>
      </div>

      <SaveStatus status={autoSave} onSave={save} />
    </div>
  );
}

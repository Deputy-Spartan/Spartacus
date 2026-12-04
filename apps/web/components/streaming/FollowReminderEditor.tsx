"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CHAT_TIMERS_MAX, type ChatCommandsConfig, type ChatTimer } from "@spartacus/shared";
import { NeonCard } from "../ui/NeonCard";
import { SaveStatus } from "../ui/SaveStatus";
import { PageGuideButton } from "../nav/PageGuideButton";
import { button, field, hint } from "./CounterParts";
import { useAutoSave } from "../../lib/useAutoSave";
import { api, type ChatCommandsData } from "../../lib/api";
import { ToggleSwitch } from "../ui/ToggleSwitch";

// Streaming › Follow Reminder. One timed message that asks chat to follow,
// with a chat preview and ready wordings. It's the same timer as on
// Chat Commands › Timed messages, so both pages always agree.

const WORDINGS = [
  { name: "Friendly", text: "Enjoying the stream? Hit FOLLOW so you know when I'm live ❤️ Help us reach the follower goal 🎯" },
  { name: "Short", text: "Not following yet? Tap FOLLOW, it's free and helps a ton 💚" },
  { name: "Goal push", text: "We're close to the follower goal 🎯 If you're having fun, hit FOLLOW and help us get there!" },
  { name: "Squad vibe", text: "New here? Welcome to the squad 🪖 Hit FOLLOW to catch every raid, and type !discord to play with us" },
];
const EVERY = [10, 15, 20, 30];
const FOLLOW_ID = "follow";
const CHATTERS: Array<[string, string, string]> = [
  ["glutta", "#ff9f43", "that raid was insane"],
  ["deelow", "#54a0ff", "W squad"],
  ["xRookie", "#c56cf0", "first time here, what game is this?"],
  ["glutta", "#ff9f43", "lol"],
];

// The follow timer: ours by id, or one made earlier on Chat Commands that
// already asks for follows.
const findFollow = (timers: ChatTimer[]) => timers.find((t) => t.id === FOLLOW_ID) ?? timers.find((t) => /\bfollow/i.test(t.text));

export function FollowReminderEditor({ guildId }: { guildId: string }) {
  const [data, setData] = useState<ChatCommandsData | null>(null);
  const [cfg, setCfg] = useState<ChatCommandsConfig | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    api.getChatCommands(guildId).then((d) => { setData(d); setCfg(d.config); }).catch(() => setFailed(true));
  }, [guildId]);
  const status = useAutoSave(cfg, async () => {
    if (!cfg) return;
    const r = await api.saveChatCommands(guildId, cfg);
    setCfg(r.config);
  });

  if (failed) return <p className="text-rose-300">Couldn&apos;t load the follow reminder. Refresh the page to try again.</p>;
  if (!cfg || !data) return <p className="text-slate-400">Loading…</p>;

  const found = findFollow(cfg.timers);
  const timer: ChatTimer = found ?? { id: FOLLOW_ID, text: WORDINGS[0].text, every: 15, chat: 2, on: false };
  const full = !found && cfg.timers.length >= CHAT_TIMERS_MAX;
  const up = (p: Partial<ChatTimer>) => {
    const next = { ...timer, ...p };
    setCfg({ ...cfg, timers: found ? cfg.timers.map((t) => (t.id === found.id ? next : t)) : [...cfg.timers, next] });
  };

  const chatter = data.accounts.find((a) => a.canChat && (a.platform === "kick" ? cfg.kick : cfg.twitch));
  const who = chatter?.displayName || chatter?.login || data.accounts[0]?.login || "you";
  const pick = WORDINGS.findIndex((w) => w.text === timer.text);

  return (
    <div className="max-w-3xl">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">💚 Follow Reminder</h1>
          <p className="text-slate-400 text-sm mt-1">Spartacus asks your chat to follow every so often while you&apos;re live.</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <SaveStatus status={status} />
          <PageGuideButton guildId={guildId} inline />
        </div>
      </div>

      {!chatter && (
        <p className="rounded-lg border border-amber-400/40 bg-amber-400/10 text-amber-100 text-sm p-3 mb-4">
          Spartacus can&apos;t post in your chat yet. Connect Kick or Twitch again on{" "}
          <Link href={`/dashboard/${guildId}/stream-growth`} className="underline">Stream Growth › Accounts</Link>.
        </p>
      )}
      {!cfg.on && (
        <p className="rounded-lg border border-amber-400/40 bg-amber-400/10 text-amber-100 text-sm p-3 mb-4">
          Chat Commands is switched off, so nothing posts. Turn it on at the top of{" "}
          <Link href={`/dashboard/${guildId}/chat-commands`} className="underline">Chat Commands</Link>.
        </p>
      )}

      <NeonCard>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-medium">{timer.on ? "On" : "Off"}</p>
            <p className={hint}>{timer.on ? `Posts every ${timer.every} min while you're live and chat is active.` : "Nothing posts until you turn it on."}</p>
          </div>
          <ToggleSwitch enabled={timer.on} disabled={full} onChange={(v) => up({ on: v })} />
        </div>
        {full && <p className="text-sm text-rose-300 mt-2">You already have {CHAT_TIMERS_MAX} timed messages. Delete one on Chat Commands to add this.</p>}
      </NeonCard>

      <div className="mt-4">
        <ChatPreview who={who} text={timer.text} every={timer.every} />
      </div>

      <NeonCard className="mt-4">
        <p className="font-medium">Wording</p>
        <p className={hint}>Pick one or write your own.</p>
        <div className="grid gap-2 mt-3" role="radiogroup" aria-label="Wording">
          {WORDINGS.map((w, i) => (
            <button
              key={w.name}
              type="button"
              role="radio"
              aria-checked={pick === i}
              onClick={() => up({ text: w.text })}
              className={`text-left rounded-lg border p-3 transition-colors ${pick === i ? "border-neon-blue bg-neon-blue/10" : "border-white/10 hover:border-white/25"}`}
            >
              <span className="block text-xs font-semibold text-slate-400">{w.name}</span>
              <span className="text-sm">{w.text}</span>
            </button>
          ))}
        </div>
        <label className="block mt-3">
          <span className="text-sm">{pick === -1 ? "Your own" : "Or change it"}</span>
          <textarea className={`${field} mt-1 min-h-[64px]`} value={timer.text} maxLength={400} onChange={(e) => up({ text: e.target.value })} />
        </label>
      </NeonCard>

      <NeonCard className="mt-4">
        <p className="font-medium">How often</p>
        <div className="flex flex-wrap gap-2 mt-3">
          {EVERY.map((m) => (
            <button key={m} type="button" aria-pressed={timer.every === m} onClick={() => up({ every: m })} className={`${button} ${timer.every === m ? "!border-neon-blue !bg-neon-blue/15 text-white" : ""}`}>
              Every {m} min
            </button>
          ))}
        </div>
        <label className="block mt-4 max-w-xs">
          <span className="text-sm">Wait for this many chat messages first</span>
          <input type="number" min={0} max={500} className={`${field} mt-1`} value={timer.chat} onChange={(e) => up({ chat: Math.max(0, Math.min(500, Number(e.target.value) || 0)) })} />
        </label>
        <p className={`${hint} mt-2`}>So it never talks to an empty chat. 2 is good for a small chat.</p>
        <p className={`${hint} mt-3`}>
          This is the same message as on <Link href={`/dashboard/${guildId}/chat-commands`} className="text-neon-blue underline">Chat Commands › Timed messages</Link>.
        </p>
      </NeonCard>
    </div>
  );
}

// A pretend chat that drops the reminder in after a few messages.
function ChatPreview({ who, text, every }: { who: string; text: string; every: number }) {
  const [run, setRun] = useState(0);
  const [shown, setShown] = useState(CHATTERS.length + 1);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    if (!run) return;
    setShown(0);
    timers.current.forEach(clearTimeout);
    timers.current = Array.from({ length: CHATTERS.length + 1 }, (_, i) => setTimeout(() => setShown(i + 1), i * 600 + (i === CHATTERS.length ? 300 : 0)));
    return () => timers.current.forEach(clearTimeout);
  }, [run]);
  return (
    <div className="rounded-xl border border-white/10 bg-[#0b0e0f] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 text-sm font-semibold">
        <span>Chat preview</span>
        <span className="rounded bg-[#53fc18] text-black text-xs px-2 py-0.5">LIVE</span>
      </div>
      <div className="h-64 flex flex-col justify-end gap-1.5 px-3 py-2 overflow-hidden" aria-live="polite">
        {CHATTERS.slice(0, shown).map(([n, c, m], i) => (
          <p key={`${run}-${i}`} className="text-sm animate-[fadeIn_.3s_ease-out]">
            <b style={{ color: c }}>{n}</b>: {m}
          </p>
        ))}
        {shown > CHATTERS.length && (
          <div key={`r${run}`} className="rounded-md border-l-[3px] border-[#53fc18] bg-[#53fc18]/10 px-2.5 py-2 text-sm animate-[fadeIn_.3s_ease-out]">
            <span className="block text-[11px] text-slate-400">⏱ Every {every} min</span>
            <b className="text-[#53fc18]">{who}</b>: {text || "…"}
          </div>
        )}
      </div>
      <div className="flex gap-2 px-3 py-2.5 border-t border-white/10">
        <span className="flex-1 rounded-md bg-white/5 px-3 py-2 text-sm text-slate-500">Send a message…</span>
        <button type="button" className="rounded-md bg-[#53fc18] text-black font-semibold text-sm px-4 min-h-[40px]" onClick={() => setRun((r) => r + 1)}>
          ▶ Play
        </button>
      </div>
    </div>
  );
}

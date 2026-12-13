"use client";

import { useEffect, useRef, useState } from "react";
import { TIMER_BODY_MAX, TIMER_COLORS, TIMER_DEFAULTS, TIMER_END_MAX, TIMER_NO_END, TIMER_PRESETS, TIMER_TAGS, timerEndMessage, timerMessage, type TimerInput } from "@spartacus/shared";
import { api, type TimerRow } from "../../../../lib/api";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { RolesPicker } from "../../../../components/ui/RolesPicker";
import { PageGuideButton } from "../../../../components/nav/PageGuideButton";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../../../../components/ui/DiscordPreview";
import { DiscordMarkdown } from "../../../../components/ui/DiscordMarkdown";

// Posts & Stats › Timers: build a countdown, write the message, post it.
// The bot posts one message; Discord's time codes count down by themselves
// and the big clock is edited once a minute (edits never notify).

const label = "text-[11px] uppercase tracking-wider text-slate-500 font-semibold block mb-1.5";
const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
type Draft = Omit<TimerInput, "endsAt" | "startsAt">;
type Length = number | "custom" | "date";
type From = "now" | "ahead" | "date" | "clan";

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

const pad = (n: number) => String(n).padStart(2, "0");
function tomorrowAt8() {
  const d = new Date(Date.now() + 86400_000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T20:00`;
}
function liveClock(ms: number) {
  if (ms <= 0) return "0:00";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor(s / 3600) % 24;
  return `${d ? `${d}d ` : ""}${d || h ? `${h}:` : ""}${d || h ? pad(Math.floor(s / 60) % 60) : Math.floor(s / 60) % 60}:${pad(s % 60)}`;
}
const fmtEnd = (t: number) => new Date(t).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });
const fmtStart = (t: number) => new Date(t).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
function nowLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function TimersPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const draftKey = `timer-draft:${guildId}`;
  const [d, setD] = useState<Draft>(TIMER_DEFAULTS);
  const [length, setLength] = useState<Length>(30);
  const [hrs, setHrs] = useState(0);
  const [mins, setMins] = useState(30);
  const [at, setAt] = useState(tomorrowAt8);
  const [from, setFrom] = useState<From>("now");
  const [fromAt, setFromAt] = useState(nowLocal);
  const [aheadH, setAheadH] = useState(1);
  const [aheadM, setAheadM] = useState(0);
  const [pingRole, setPingRole] = useState(false);
  const [timers, setTimers] = useState<TimerRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const body = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) || "null");
      if (saved?.d) {
        setD({ ...TIMER_DEFAULTS, ...saved.d });
        setPingRole(!!saved.d.ping && saved.d.ping !== "everyone" && saved.d.ping !== "here");
      }
      if (saved?.length !== undefined) setLength(saved.length);
      if (typeof saved?.hrs === "number") setHrs(saved.hrs);
      if (typeof saved?.mins === "number") setMins(saved.mins);
      if (saved?.from === "now" || saved?.from === "ahead" || saved?.from === "date" || saved?.from === "clan") setFrom(saved.from);
      if (typeof saved?.aheadH === "number") setAheadH(saved.aheadH);
      if (typeof saved?.aheadM === "number") setAheadM(saved.aheadM);
      if (typeof saved?.fromAt === "string" && saved.fromAt) setFromAt(saved.fromAt);
    } catch {}
    api.getTimers(guildId).then((v) => setTimers(v.timers)).catch(() => setTimers([]));
    const id = setInterval(() => setNow(Date.now()), 1000);
    // Pick up timers the bot finished while the page is open.
    const sync = setInterval(() => api.getTimers(guildId).then((v) => setTimers(v.timers)).catch(() => null), 30_000);
    return () => {
      clearInterval(id);
      clearInterval(sync);
    };
  }, [guildId, draftKey]);

  useEffect(() => {
    try {
      localStorage.setItem(draftKey, JSON.stringify({ d, length, hrs, mins, from, fromAt, aheadH, aheadM }));
    } catch {}
  }, [draftKey, d, length, hrs, mins, from, fromAt, aheadH, aheadM]);

  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const up = d.mode === "up";
  const endsAt = length === "date" ? new Date(at).getTime() : now + (length === "custom" ? hrs * 60 + mins : length) * 60_000;
  const startsAt = from === "date" ? new Date(fromAt).getTime() : from === "ahead" ? now - (aheadH * 60 + aheadM) * 60_000 : now;
  const embed = d.style === "embed";
  const msg = timerMessage({ ...d, startsAt: Number.isFinite(startsAt) ? startsAt : now, endsAt: Number.isFinite(endsAt) ? endsAt : now }, now);
  const running = (timers ?? []).filter((t) => t.status === "running");
  const badTime = up ? !Number.isFinite(startsAt) || startsAt > now + 60_000 : !Number.isFinite(endsAt) || endsAt < now + 60_000;
  const bodyMax = TIMER_BODY_MAX[embed ? "embed" : "plain"];
  const bodyLen = d.body.trim().length;
  const endLen = d.endMessage.trim().length;
  const missing = [bodyLen > bodyMax && `Shorten the message to ${bodyMax} characters${embed ? "" : " (or switch to Card style)"}`, !up && d.endOn && endLen > TIMER_END_MAX && `Shorten the time's up message to ${TIMER_END_MAX} characters`, !d.channelId && "Pick a channel", pingRole && !d.ping && "Pick the role to ping", !d.body.trim() && !(embed && d.title.trim()) && "Write a message", badTime && (up ? "Pick a start time that is now or earlier" : "Pick a time at least a minute away")].filter(Boolean) as string[];

  function addTag(tag: string) {
    const ta = body.current;
    const start = ta?.selectionStart ?? d.body.length;
    const end = ta?.selectionEnd ?? start;
    set({ body: d.body.slice(0, start) + tag + d.body.slice(end) });
    requestAnimationFrame(() => {
      ta?.focus();
      ta?.setSelectionRange(start + tag.length, start + tag.length);
    });
  }

  async function act(run: () => Promise<{ timers: TimerRow[] }>, ok: string) {
    setBusy(true);
    setResult(null);
    try {
      const v = await run();
      setTimers(v.timers);
      setResult({ ok: true, text: ok });
    } catch (e) {
      setResult({ ok: false, text: e instanceof Error ? e.message : "Something went wrong." });
    } finally {
      setBusy(false);
    }
  }

  const post = () =>
    act(
      () => api.postTimer(guildId, up ? { ...d, followClan: from === "clan", startsAt: new Date(from === "date" ? startsAt : from === "ahead" ? Date.now() - (aheadH * 60 + aheadM) * 60_000 : Date.now()).toISOString(), endsAt: TIMER_NO_END } : { ...d, startsAt: null, endsAt: new Date(endsAt).toISOString() }),
      "✓ Timer posted.",
    );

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

  const pingChoice: string = pingRole ? "role" : d.ping ?? "";
  const preview = (
    <div className="grid gap-3">
      <DiscordMessage content={msg.content} time={`Today at ${new Date(now).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`}>
        {msg.embed && <DiscordEmbed color={msg.embed.color} title={msg.embed.title} description={msg.embed.description} footer={up ? `Started • ${fmtStart(Number.isFinite(startsAt) ? startsAt : now)}` : `Ends • ${fmtEnd(endsAt)}`} />}
        {up && d.buttons && (
          <DiscordButtonRow>
            <DiscordButton label="Update" emoji="✏️" />
            <DiscordButton label="New server (start at 0)" emoji="🔄" />
          </DiscordButtonRow>
        )}
      </DiscordMessage>
      {!up && d.endOn && (
        <div>
          <p className="text-xs text-slate-500 mb-1.5">⏰ When time is up</p>
          <DiscordMessage content={timerEndMessage({ ...d, endsAt })} time={Number.isFinite(endsAt) ? fmtEnd(endsAt) : ""} />
        </div>
      )}
      <p className="text-xs text-slate-500">
        {up ? <>&quot;2 hours ago&quot; counts up by itself in Discord, in each person&apos;s own time zone. A count-up timer runs until you press Stop.</> : <>&quot;in 29 minutes&quot; counts down by itself in Discord, in each person&apos;s own time zone.</>} The big clock changes once a minute. Edits never send a notification.
      </p>
    </div>
  );

  return (
    <div>
      <div className="flex items-start justify-between gap-3 mb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">⏳ Timers</h1>
          <p className="text-slate-400 text-sm mt-1">Post a timer in a channel. It counts down (or up) by itself, and a countdown can post a message when time is up.</p>
        </div>
        <PageGuideButton guildId={guildId} inline />
      </div>

      <div className="grid grid-cols-1 gap-5 items-start xl:grid-cols-[minmax(0,1.1fr)_minmax(320px,1fr)]">
        <div className="grid gap-4 min-w-0">
          <NeonCard>
            <p className="font-semibold mb-3">1. The time</p>
            <span className={label}>Counts</span>
            <div className="mb-3">
              <Chips<"down" | "up">
                value={d.mode}
                options={[
                  ["down", "⏳ Down (countdown)"],
                  ["up", "⏱️ Up (stopwatch)"],
                ]}
                onChange={(mode) => set({ mode })}
              />
            </div>
            {up && (
              <>
                <span className={label}>Start</span>
                <Chips<From>
                  value={from}
                  options={[
                    ["now", "When I post it (0m)"],
                    ["ahead", "Already going for…"],
                    ["date", "Pick a date"],
                    ["clan", "🖥️ Our ROB RUN clan server"],
                  ]}
                  onChange={setFrom}
                />
                {from === "clan" && <p className="text-xs text-slate-500 mt-3">Counts from when your clan server opened (pick it under Game Tools › ROB RUN). When you pick a new clan server, the timer switches to it by itself within 5 minutes.</p>}
                {from === "ahead" && (
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    <div>
                      <label className={label} htmlFor="t-ah">Hours</label>
                      <input id="t-ah" type="number" min={0} max={8760} className={field} value={aheadH} onChange={(e) => setAheadH(Math.max(0, Math.min(8760, Number(e.target.value) || 0)))} />
                    </div>
                    <div>
                      <label className={label} htmlFor="t-am">Minutes</label>
                      <input id="t-am" type="number" min={0} max={59} className={field} value={aheadM} onChange={(e) => setAheadM(Math.max(0, Math.min(59, Number(e.target.value) || 0)))} />
                    </div>
                    <p className="col-span-2 text-xs text-slate-500">The stopwatch starts at {aheadH ? `${aheadH}h ` : ""}{aheadM}m and keeps going from there.</p>
                  </div>
                )}
                {from === "date" && (
                  <div className="mt-3">
                    <label className={label} htmlFor="t-from">Started at <span className="normal-case tracking-normal font-normal">(now or in the past, like the day your server opened)</span></label>
                    <input id="t-from" type="datetime-local" className={field} value={fromAt} max={nowLocal()} onChange={(e) => setFromAt(e.target.value)} />
                  </div>
                )}
                <p className="text-xs text-slate-500 mt-2">Keeps counting until you press Stop.</p>
              </>
            )}
            {!up && <span className={label}>How long</span>}
            {!up && <Chips<Length> value={length} options={[...TIMER_PRESETS, ["custom", "Custom"], ["date", "Pick a date"]]} onChange={setLength} />}
            {!up && length === "custom" && (
              <div className="grid grid-cols-2 gap-3 mt-3">
                <div>
                  <label className={label} htmlFor="t-hrs">Hours</label>
                  <input id="t-hrs" type="number" min={0} max={720} className={field} value={hrs} onChange={(e) => setHrs(Math.max(0, Math.min(720, Number(e.target.value) || 0)))} />
                </div>
                <div>
                  <label className={label} htmlFor="t-mins">Minutes</label>
                  <input id="t-mins" type="number" min={0} max={59} className={field} value={mins} onChange={(e) => setMins(Math.max(0, Math.min(59, Number(e.target.value) || 0)))} />
                </div>
              </div>
            )}
            {!up && length === "date" && (
              <div className="mt-3">
                <label className={label} htmlFor="t-at">Ends at</label>
                <input id="t-at" type="datetime-local" className={field} value={at} onChange={(e) => setAt(e.target.value)} />
              </div>
            )}
          </NeonCard>

          <NeonCard>
            <p className="font-semibold mb-3">2. The message</p>
            <div className="grid gap-4">
              <div>
                <label className={label} htmlFor="t-name">Timer name <span className="normal-case tracking-normal font-normal">(shows in your list, and as {"{name}"})</span></label>
                <input id="t-name" className={field} maxLength={60} value={d.name} onChange={(e) => set({ name: e.target.value })} />
              </div>
              <div>
                <span className={label}>Post in</span>
                <ChannelSelect guildId={guildId} value={d.channelId} onChange={(id) => set({ channelId: id || null })} placeholder="Pick a channel, like #events" />
              </div>
              <div>
                <span className={label}>Ping</span>
                <Chips
                  value={pingChoice}
                  options={[
                    ["", "Nobody"],
                    ["everyone", "@everyone"],
                    ["here", "@here"],
                    ["role", "A role"],
                  ]}
                  onChange={(v) => {
                    setPingRole(v === "role");
                    set({ ping: v === "role" || v === "" ? null : v });
                  }}
                />
                {pingRole && (
                  <div className="mt-2">
                    <RoleSelect guildId={guildId} value={d.ping} onChange={(id) => set({ ping: id || null })} placeholder="Pick a role to ping" />
                  </div>
                )}
              </div>
              <div>
                <span className={label}>Style</span>
                <Chips
                  value={d.style}
                  options={[
                    ["embed", "Card style"],
                    ["plain", "Plain text"],
                  ]}
                  onChange={(style) => set({ style })}
                />
              </div>
              {embed && (
                <div>
                  <label className={label} htmlFor="t-title">Title</label>
                  <input id="t-title" className={field} maxLength={256} value={d.title} onChange={(e) => set({ title: e.target.value })} />
                </div>
              )}
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <label className={label} htmlFor="t-body">Message</label>
                  <span className={`text-[11px] font-mono mb-1.5 ${bodyLen > bodyMax ? "text-red-400 font-semibold" : bodyLen > bodyMax * 0.9 ? "text-amber-400" : "text-slate-600"}`}>
                    {bodyLen}/{bodyMax}
                  </span>
                </div>
                <textarea id="t-body" ref={body} className={`${field} ${bodyLen > bodyMax ? "!border-red-500/70" : ""}`} rows={bodyLen > 300 ? 10 : 3} value={d.body} onChange={(e) => set({ body: e.target.value })} aria-invalid={bodyLen > bodyMax} />
                {bodyLen > bodyMax && (
                  <p className="text-xs text-red-400 mt-1">
                    {bodyLen - bodyMax} characters too long. Discord won't post it.{!embed && " Card style fits up to 4000."}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                  {TIMER_TAGS.map((tag) => (
                    <button key={tag} type="button" onClick={() => addTag(tag)} className="rounded-md border border-white/10 bg-base-950 px-2 py-1 font-mono text-xs text-slate-300 hover:border-white/25">
                      {tag}
                    </button>
                  ))}
                  <span className="text-xs text-slate-500">tap to add</span>
                </div>
              </div>
              {embed && (
                <div>
                  <span className={label}>Side color</span>
                  <div className="flex flex-wrap items-center gap-2">
                    {TIMER_COLORS.map((c) => (
                      <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={d.color === c} onClick={() => set({ color: c })} className={`w-8 h-8 rounded-full border-2 ${d.color === c ? "border-white" : "border-transparent"} ring-1 ring-black/30`} style={{ background: c }} />
                    ))}
                    <input type="color" aria-label="Pick any color" value={d.color} onChange={(e) => set({ color: e.target.value.toLowerCase() })} className="w-9 h-9 rounded-md bg-transparent border border-white/10 cursor-pointer" />
                  </div>
                </div>
              )}
            </div>
          </NeonCard>

          <NeonCard>
            <p className="font-semibold mb-3">3. Options</p>
            <div className="grid gap-2">
              {switchRow("🕒 Big clock", `Large "${up ? "18h 51m" : "29m left"}" under the message. Changes once a minute, no pings.`, d.bigClock, (bigClock) => set({ bigClock }))}
              {!up && switchRow("⏰ Time's up message", "A new post in the same channel when it ends.", d.endOn, (endOn) => set({ endOn }), <div>
                  <textarea className={`${field} ${endLen > TIMER_END_MAX ? "!border-red-500/70" : ""}`} rows={2} value={d.endMessage} onChange={(e) => set({ endMessage: e.target.value })} aria-label="Time's up message" aria-invalid={endLen > TIMER_END_MAX} />
                  <p className={`text-[11px] font-mono text-right ${endLen > TIMER_END_MAX ? "text-red-400 font-semibold" : "text-slate-600"}`}>{endLen}/{TIMER_END_MAX}</p>
                </div>)}
              {!up && d.endOn && d.ping && switchRow("🔔 Ping again when time is up", "Pings the same people in the time's up message.", d.rePing, (rePing) => set({ rePing }))}
              {up &&
                switchRow(
                  "✏️ Update buttons on the post",
                  "Update (set how long it's been up) and New server (start at 0), right on the post.",
                  d.buttons,
                  (buttons) => set({ buttons }),
                  <div>
                    <span className={label}>🔒 Who can use them</span>
                    <RolesPicker guildId={guildId} value={d.editRoleIds} onChange={(editRoleIds) => set({ editRoleIds })} empty="No roles picked: only people with Manage Server can." add="Add a role that can update…" />
                  </div>,
                )}
              {!up && switchRow("🗑️ Delete the timer post when it ends", "Off leaves it in the channel, showing Time's up.", d.deleteWhenDone, (deleteWhenDone) => set({ deleteWhenDone }))}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="button" disabled={busy || missing.length > 0} title={missing[0]} onClick={() => void post()} className="rounded-lg bg-neon-blue px-5 py-2.5 text-sm font-semibold text-base-950 disabled:opacity-40">
                {busy ? "Posting…" : "Post timer"}
              </button>
              {missing.length > 0 && <p className="text-xs text-rose-400">{missing.join(", ")}.</p>}
              {result && <p className={`text-xs ${result.ok ? "text-emerald-400" : "text-rose-400"}`}>{result.text}</p>}
            </div>
          </NeonCard>
        </div>

        <div className="grid gap-4 min-w-0 xl:sticky xl:top-4">
          <div className="rounded-xl border border-white/10 bg-base-900/60 p-4">
            <p className="font-medium mb-3">👁 Preview in Discord</p>
            {preview}
          </div>
          <NeonCard>
            <p className="font-semibold mb-2">Your timers{running.length ? ` · ${running.length} running` : ""}</p>
            {timers === null ? (
              <p className="text-sm text-slate-500">Loading…</p>
            ) : timers.length === 0 ? (
              <p className="text-sm text-slate-500">No timers yet. Post one to see it here.</p>
            ) : (
              <ul className="divide-y divide-white/5">
                {timers.map((t) => {
                  const end = new Date(t.endsAt).getTime();
                  const live = t.status === "running";
                  const countUp = t.mode === "up";
                  const start = new Date(t.startsAt ?? t.createdAt).getTime();
                  return (
                    <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                      <div className="min-w-0 flex-1 basis-40">
                        <p className="text-sm font-semibold truncate">
                          {countUp ? "⏱️ " : ""}
                          {t.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          <DiscordMarkdown inline text={`<#${t.channelId}>`} /> · {countUp ? `${live ? "counting up since" : "stopped · started"} ${fmtStart(start)}` : `${live ? "ends" : t.status === "stopped" ? "stopped" : "ended"} ${fmtEnd(end)}`}
                        </p>
                      </div>
                      <span className={`font-mono text-base font-bold tabular-nums whitespace-nowrap ${live ? "" : "text-slate-500"}`}>{live ? liveClock(countUp ? now - start : end - now) : t.status === "stopped" ? "Stopped" : "Done"}</span>
                      {live ? (
                        <>
                          {!countUp && (
                          <button type="button" disabled={busy} onClick={() => void act(() => api.extendTimer(guildId, t.id, 5), "✓ Added 5 minutes. No one was pinged.")} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold hover:border-white/25">
                            +5 min
                          </button>
                          )}
                          <button type="button" disabled={busy} onClick={() => void act(() => api.stopTimer(guildId, t.id), "✓ Stopped. The post was removed.")} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-rose-400 hover:border-rose-400/40">
                            Stop
                          </button>
                        </>
                      ) : (
                        <button type="button" disabled={busy} onClick={() => void act(() => api.removeTimer(guildId, t.id), "✓ Removed from the list.")} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-400 hover:border-white/25">
                          Remove
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </NeonCard>
        </div>
      </div>
    </div>
  );
}

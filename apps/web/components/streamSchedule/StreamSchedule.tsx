"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CALENDAR_LAYOUTS,
  CALENDAR_LAYOUT_LABELS,
  CALENDAR_LOOKS,
  CALENDAR_LOOK_LABELS,
  CALENDAR_PLACES,
  CALENDAR_PLACE_LABELS,
  COMMON_TIMEZONES,
  DAY_PICKERS,
  DAY_PICKER_LABELS,
  REPEAT_LABELS,
  SCHEDULE_PLAN_WEEKS,
  SCHEDULE_POST_DEFAULTS,
  SCHEDULE_QUICK_TIMES,
  SCHEDULE_TIPS,
  SCHEDULE_EVENT_MODES,
  SCHEDULE_EVENT_MODE_LABELS,
  SOCIAL_INFO,
  SOCIAL_TYPES,
  STREAMER_COLORS,
  addDaysIso,
  dayOfDate,
  formatTimeOfDay,
  isLiveSocial,
  occursOn,
  scheduleWeekLabel,
  socialHandle,
  socialHandleOk,
  streamerSocialUrl,
  todayIn,
  type ScheduleRepeat,
  type SocialType,
  type StreamerSocial,
} from "@spartacus/shared";
import { NeonCard } from "../ui/NeonCard";
import { ChannelSelect } from "../ui/ChannelSelect";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { useConfirm } from "../ui/ConfirmDialog";
import { ModuleMessage, designFrom } from "../embedCreator/ModuleMessage";
import { SOCIAL_LOGO_PATHS } from "../../lib/socialLogos";
import { api, type ScheduleRecentRow, type ScheduleStreamerInput, type ScheduleStreamerRow, type StreamScheduleData, type StreamSlotRow } from "../../lib/api";

// Stream Schedule module: Streamers (set up once), Weekly Planner (up to a
// month ahead) and Recent Streams (add again in one tap). Games and
// categories are remembered and suggested everywhere.

const label = "text-xs uppercase tracking-wide text-slate-500 block mb-2";
const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const hint = "text-xs text-slate-500";
const chip = (on: boolean) =>
  `inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium ${on ? "border-neon-blue bg-neon-blue/15 text-white" : "border-white/10 text-slate-300 hover:border-white/30"}`;
const btn = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold bg-neon-blue/20 border border-neon-blue/50 text-white hover:bg-neon-blue/30 disabled:opacity-40";
const ghost = "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border border-white/10 text-slate-300 hover:text-white hover:border-white/30 disabled:opacity-40";
const DOW = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LENGTHS = [60, 120, 180, 240, 300, 360, 480];

const dowIndex = (date: string) => (dayOfDate(date) + 6) % 7; // 0 = Monday
const niceDay = (date: string, long = false) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: long ? "long" : "short", month: "short", day: "numeric" });
const shortDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const hours = (min: number) => `${Math.round((min / 60) * 10) / 10}h`;

type Tab = "streamers" | "planner" | "recent" | "settings";
// dirty = changed since it was opened or last saved (existing ones save by themselves).
type DayModal = { kind: "day"; streamerId: string; date: string; editId?: string; repeating?: boolean; startMinutes: number; durationMin: number; game: string; title: string; repeat: ScheduleRepeat; dirty?: boolean };
type MultiModal = { kind: "multi"; streamerId: string; dates: string[]; startMinutes: number; durationMin: number; game: string; title: string; repeat: ScheduleRepeat; from?: string };
type StreamerModal = { kind: "streamer"; isNew: boolean; draft: ScheduleStreamerInput & { id?: string }; dirty?: boolean };
export type AutoSave = "idle" | "saving" | "saved" | "error";
const streamerBody = (d: ScheduleStreamerInput): ScheduleStreamerInput => ({
  ...d,
  socials: d.socials.map((x) => ({ ...x, url: streamerSocialUrl(x.type, x.url) ?? "" })).filter((x) => x.url),
});
type Modal = DayModal | MultiModal | StreamerModal | null;

export function StreamSchedule({ guildId }: { guildId: string }) {
  const confirm = useConfirm();
  const [data, setData] = useState<StreamScheduleData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("planner");
  const [pick, setPick] = useState<string | null>(null);
  const [week, setWeek] = useState(0);
  const [recentWho, setRecentWho] = useState("all");
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      api
        .getStreamSchedule(guildId)
        .then((d) => {
          setData(d);
          setError(null);
          setNote(d.note ?? null);
          setPick((p) => (p && d.streamers.some((s) => s.id === p) ? p : (d.streamers[0]?.id ?? null)));
          setTab((t) => (t === "planner" && !d.streamers.length ? "streamers" : t));
        })
        .catch((e: Error) => setError(e.message || "Couldn't load the schedule.")),
    [guildId]
  );
  useEffect(() => {
    void reload();
  }, [reload]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  async function run(work: () => Promise<{ note?: string | null } | unknown>, done: string) {
    setBusy(true);
    try {
      const r = (await work()) as { note?: string | null } | undefined;
      setNote(r && typeof r === "object" && "note" in r ? (r.note ?? null) : null);
      setModal(null);
      setToast(done);
      await reload();
    } catch (e) {
      setToast(e instanceof Error ? e.message : "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  }

  // Auto-save: an existing stream or streamer saves a moment after each change.
  const [autoState, setAutoState] = useState<AutoSave>("idle");
  const autoSave = useCallback(
    async (m: Modal) => {
      if (!m) return;
      try {
        let r: { note?: string | null } | null = null;
        if (m.kind === "day" && m.editId) {
          r = await api.updatePlannedStream(guildId, m.editId, { startMinutes: m.startMinutes, durationMin: m.durationMin, game: m.game.trim() || null, title: m.title.trim() || null, repeat: m.repeat, date: m.date });
        } else if (m.kind === "streamer" && !m.isNew && m.draft.id) {
          if (!m.draft.name.trim()) return setAutoState("error");
          r = await api.updateScheduleStreamer(guildId, m.draft.id, streamerBody(m.draft));
        } else return;
        setNote(r?.note ?? null);
        setAutoState("saved");
        // Saved: unless something changed again meanwhile.
        setModal((prev) => (prev === m && "dirty" in prev ? { ...prev, dirty: false } : prev));
        void reload();
      } catch {
        setAutoState("error");
      }
    },
    [guildId, reload]
  );
  const autoSaves = (m: Modal) => !!m && "dirty" in m && !!m.dirty && ((m.kind === "day" && !!m.editId) || (m.kind === "streamer" && !m.isNew));
  useEffect(() => {
    if (!autoSaves(modal)) return;
    setAutoState("saving");
    const t = setTimeout(() => void autoSave(modal), 800);
    return () => clearTimeout(t);
  }, [modal, autoSave]);
  // Closing right after a change still saves it.
  function closeModal() {
    if (autoSaves(modal)) void autoSave(modal);
    setModal(null);
    setAutoState("idle");
  }

  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!data) return <p className="text-slate-400">Loading…</p>;

  const tz = data.config.scheduleTimezone;
  const today = todayIn(tz);
  const week0 = addDaysIso(today, -dowIndex(today));
  const byId = (id: string | null | undefined) => data.streamers.find((s) => s.id === id);

  return (
    <div className="space-y-4">
      <div className="flex gap-1 border-b border-white/10 overflow-x-auto">
        {(
          [
            ["streamers", "👤 Streamers"],
            ["planner", "📅 Weekly Planner"],
            ["recent", "🕘 Recent Streams"],
          ] as const
        ).map(([k, n]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-4 py-2.5 text-sm font-medium border-b-2 whitespace-nowrap transition-colors ${tab === k ? "border-neon-blue text-neon-blue" : "border-transparent text-slate-500 hover:text-slate-300"}`}
          >
            {n}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setTab("settings")}
          className={`ml-auto px-3 py-2.5 text-sm whitespace-nowrap border-b-2 ${tab === "settings" ? "border-neon-blue text-neon-blue" : "border-transparent text-slate-500 hover:text-slate-300"}`}
        >
          ⚙ Post settings
        </button>
      </div>

      {note && <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">⚠️ {note}</div>}

      {tab === "streamers" && (
        <StreamersTab
          data={data}
          onAdd={() =>
            setModal({
              kind: "streamer",
              isNew: true,
              draft: { name: "", color: STREAMER_COLORS[data.streamers.length % STREAMER_COLORS.length], userId: null, socials: [{ type: "twitch", url: "", live: true }], game: "", title: "", startMinutes: 20 * 60, durationMin: 120 },
            })
          }
          onEdit={(s) => setModal({ kind: "streamer", isNew: false, draft: JSON.parse(JSON.stringify(s)) })}
          onPlan={(id) => {
            setPick(id);
            setTab("planner");
          }}
          onForget={(g) => run(() => api.setScheduleGames(guildId, data.games.filter((x) => x !== g)), `Forgot ${g}`)}
        />
      )}

      {tab === "planner" && (
        <PlannerTab
          data={data}
          today={today}
          week0={week0}
          week={week}
          setWeek={setWeek}
          pick={pick}
          setPick={setPick}
          onAddDay={(date) => {
            const s = byId(pick);
            if (s) setModal({ kind: "day", streamerId: s.id, date, startMinutes: s.startMinutes, durationMin: s.durationMin, game: s.game ?? "", title: s.title ?? "", repeat: "ONCE" });
          }}
          onEditSlot={(slot, date) =>
            setModal({
              kind: "day",
              streamerId: slot.streamerId ?? "",
              date,
              editId: slot.id,
              repeating: slot.repeat !== "ONCE",
              startMinutes: slot.startMinutes,
              durationMin: slot.durationMin,
              game: slot.title ?? "",
              title: slot.streamTitle ?? "",
              repeat: (slot.repeat ?? "WEEKLY") as ScheduleRepeat,
            })
          }
          onMulti={() => {
            const s = byId(pick);
            if (s) setModal({ kind: "multi", streamerId: s.id, dates: [], startMinutes: s.startMinutes, durationMin: s.durationMin, game: s.game ?? "", title: s.title ?? "", repeat: "ONCE" });
          }}
          onEditStreamer={(s) => setModal({ kind: "streamer", isNew: false, draft: JSON.parse(JSON.stringify(s)) })}
          onCopyWeek={() => {
            // The week's one-time streams, one request per streamer and setup.
            const start = addDaysIso(week0, week * 7);
            const groups = new Map<string, { streamerId: string; dates: string[]; s: StreamSlotRow }>();
            for (let i = 0; i < 7; i++) {
              const d = addDaysIso(start, i);
              for (const s of data.slots.filter((x) => x.repeat === "ONCE" && x.startDate === d && x.streamerId)) {
                const k = [s.streamerId, s.startMinutes, s.durationMin, s.title, s.streamTitle].join("|");
                const g = groups.get(k) ?? { streamerId: s.streamerId!, dates: [], s };
                g.dates.push(addDaysIso(d, 7));
                groups.set(k, g);
              }
            }
            if (!groups.size) return setToast("Nothing to copy. Weekly streams already repeat by themselves.");
            void run(async () => {
              let last: { note: string | null } | null = null;
              for (const g of groups.values()) {
                last = await api.planStreams(guildId, { streamerId: g.streamerId, dates: g.dates, startMinutes: g.s.startMinutes, durationMin: g.s.durationMin, game: g.s.title ?? null, title: g.s.streamTitle ?? null, repeat: "ONCE" });
              }
              setWeek((w) => Math.min(SCHEDULE_PLAN_WEEKS - 1, w + 1));
              return last;
            }, "Copied to next week");
          }}
        />
      )}

      {tab === "recent" && (
        <RecentTab
          data={data}
          today={today}
          who={recentWho}
          setWho={setRecentWho}
          onSameNext={(r, date) =>
            run(() => api.planStreams(guildId, { streamerId: r.streamerId, dates: [date], startMinutes: r.startMinutes, durationMin: r.durationMin, game: r.game, title: r.title, repeat: "ONCE" }), `Added ${niceDay(date)}`)
          }
          onPickDays={(r) =>
            setModal({ kind: "multi", streamerId: r.streamerId, dates: [], startMinutes: r.startMinutes, durationMin: r.durationMin, game: r.game ?? "", title: r.title ?? "", repeat: "ONCE", from: niceDay(r.lastDate, true) })
          }
        />
      )}

      {tab === "settings" && <SettingsTab guildId={guildId} data={data} onSaved={reload} setNote={setNote} />}

      {modal?.kind === "streamer" && (
        <StreamerDialog
          modal={modal}
          games={data.games}
          goingLive={data.goingLive}
          busy={busy}
          autoState={autoState}
          onChange={(draft) => setModal({ ...modal, draft, dirty: true })}
          onClose={closeModal}
          onSave={() => {
            const d = modal.draft;
            if (!d.name.trim()) return setToast("Give the streamer a name.");
            const body = streamerBody(d);
            void run(
              async () => {
                if (modal.isNew) {
                  const r = await api.addScheduleStreamer(guildId, body);
                  setPick(r.streamer.id);
                  return r;
                }
                return api.updateScheduleStreamer(guildId, d.id!, body);
              },
              modal.isNew ? `${d.name} added` : "Saved"
            );
          }}
          onDelete={async () => {
            const d = modal.draft;
            if (!(await confirm(`Remove ${d.name}? Their planned streams come off the schedule too.`, { confirmLabel: "Remove" }))) return;
            void run(() => api.deleteScheduleStreamer(guildId, d.id!), "Removed");
          }}
        />
      )}

      {modal?.kind === "day" && (
        <DayDialog
          modal={modal}
          streamer={byId(modal.streamerId)}
          games={data.games}
          busy={busy}
          autoState={autoState}
          onChange={(m) => setModal({ ...m, dirty: true })}
          onClose={closeModal}
          onSave={() => {
            const m = modal;
            const body = { startMinutes: m.startMinutes, durationMin: m.durationMin, game: m.game.trim() || null, title: m.title.trim() || null, repeat: m.repeat };
            void run(
              () => (m.editId ? api.updatePlannedStream(guildId, m.editId, { ...body, date: m.date }) : api.planStreams(guildId, { ...body, streamerId: m.streamerId, dates: [m.date] })),
              m.editId ? "Saved" : `Added ${niceDay(m.date)}`
            );
          }}
          onSkip={() => run(() => api.skipPlannedStream(guildId, modal.editId!, modal.date), `Skipped ${niceDay(modal.date)}`)}
          onRemove={async () => {
            if (!(await confirm(modal.repeating ? "Remove this stream from every week?" : "Remove this stream?", { confirmLabel: "Remove" }))) return;
            void run(() => api.deleteStreamSlot(guildId, modal.editId!), "Removed");
          }}
        />
      )}

      {modal?.kind === "multi" && (
        <MultiDialog
          modal={modal}
          streamer={byId(modal.streamerId)}
          data={data}
          today={today}
          week0={week0}
          busy={busy}
          onChange={(m) => setModal(m)}
          onClose={() => setModal(null)}
          onSave={() => {
            const m = modal;
            void run(async () => {
              const r = await api.planStreams(guildId, { streamerId: m.streamerId, dates: m.dates, startMinutes: m.startMinutes, durationMin: m.durationMin, game: m.game.trim() || null, title: m.title.trim() || null, repeat: m.repeat });
              setPick(m.streamerId);
              setWeek(Math.max(0, Math.floor(daysBetween(week0, m.dates[0]) / 7)));
              setTab("planner");
              return r;
            }, `Added ${m.dates.length} stream${m.dates.length === 1 ? "" : "s"}`);
          }}
        />
      )}

      {toast && (
        <div role="status" className="fixed left-1/2 -translate-x-1/2 bottom-24 md:bottom-6 z-50 rounded-full bg-slate-100 text-slate-900 text-xs font-bold px-4 py-2 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

// ---------- shared bits ----------
function Avatar({ s, small = false }: { s: { name: string; color: string }; small?: boolean }) {
  return (
    <span className={`${small ? "w-5 h-5 text-[10px]" : "w-9 h-9 text-sm"} rounded-full grid place-items-center font-extrabold text-slate-950 shrink-0`} style={{ background: s.color }}>
      {s.name.trim()[0]?.toUpperCase() ?? "?"}
    </span>
  );
}
// The platform's real logo on its brand color, like an app icon.
const LIGHT_BRANDS = new Set(["kick", "snapchat"]); // these get a dark logo
const INSTAGRAM_BG = "radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%, #d6249f 60%, #285AEB 90%)";
function SocialIcon({ type, size = 20 }: { type: SocialType; size?: number }) {
  const i = SOCIAL_INFO[type];
  const path = SOCIAL_LOGO_PATHS[type];
  const fill = LIGHT_BRANDS.has(type) ? "#000" : "#fff";
  return (
    <span
      className="inline-grid place-items-center shrink-0 rounded-md ring-1 ring-white/10"
      style={{ width: size, height: size, background: type === "instagram" ? INSTAGRAM_BG : i.color }}
      title={i.name}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} fill={path ? fill : "none"} stroke={path ? undefined : "#1b1300"} strokeWidth={path ? undefined : 2.2} strokeLinecap="round" strokeLinejoin="round">
        {path ? (
          <path d={path} />
        ) : type === "website" ? (
          // A globe
          <>
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
          </>
        ) : (
          // A chain link
          <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
        )}
      </svg>
    </span>
  );
}
function GameField({ value, games, onChange, id }: { value: string; games: string[]; onChange: (v: string) => void; id: string }) {
  return (
    <div>
      <input id={id} className={field} list={`${id}-list`} value={value} maxLength={80} placeholder="Type or pick a game" onChange={(e) => onChange(e.target.value)} />
      <datalist id={`${id}-list`}>
        {games.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
      {games.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mt-2">
          {games.slice(0, 8).map((g) => (
            <button key={g} type="button" onClick={() => onChange(g)} className={chip(g === value)} aria-pressed={g === value}>
              {g}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
function TimePicker({ value, usual, onChange }: { value: number; usual?: number; onChange: (m: number) => void }) {
  const hhmm = `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {SCHEDULE_QUICK_TIMES.map((t) => (
          <button key={t} type="button" onClick={() => onChange(t)} className={chip(value === t)} aria-pressed={value === t}>
            {formatTimeOfDay(t)}
            {t === usual ? " ★" : ""}
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-xs text-slate-400">
        Other time
        <input
          type="time"
          value={hhmm}
          onChange={(e) => {
            const [h, m] = e.target.value.split(":").map(Number);
            if (Number.isFinite(h)) onChange((h || 0) * 60 + (m || 0));
          }}
          className="bg-base-950 border border-white/10 rounded-lg px-2 py-1 text-sm text-slate-200"
        />
      </label>
    </div>
  );
}
// How often a stream repeats, worded for the day picked.
const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th"}`;
function RepeatPicker({ value, onChange, date, several = false }: { value: ScheduleRepeat; onChange: (r: ScheduleRepeat) => void; date?: string; several?: boolean }) {
  const day = date ? DOW[dowIndex(date)] : "day";
  const opts: Array<[ScheduleRepeat, string]> = several
    ? [
        ["ONCE", "Just these days"],
        ["WEEKLY", "Every week"],
        ["BIWEEKLY", "Every 2 weeks"],
        ["MONTHLY", "Every month"],
      ]
    : [
        ["ONCE", "Just once"],
        ["WEEKLY", `Every ${day}`],
        ["BIWEEKLY", `Every other ${day}`],
        ["MONTHLY", date ? `Monthly on the ${ordinal(Number(date.slice(8)))}` : "Every month"],
        ["WEEKDAYS", "Weekdays (Mon–Fri)"],
        ["WEEKENDS", "Weekends (Sat & Sun)"],
        ["DAILY", "Every day"],
      ];
  return (
    <div>
      <span className={label}>Repeat</span>
      <div className="flex flex-wrap gap-1.5">
        {opts.map(([r, n]) => (
          <button key={r} type="button" className={chip(value === r)} aria-pressed={value === r} onClick={() => onChange(r)}>
            {n}
          </button>
        ))}
      </div>
      {value !== "ONCE" && (
        <p className={`${hint} mt-1.5`}>
          {several
            ? `Each day you picked repeats ${value === "WEEKLY" ? "every week" : value === "BIWEEKLY" ? "every 2 weeks" : "every month on the same date"}.`
            : "It starts on this day and keeps going until you remove it. You can skip single days."}
        </p>
      )}
    </div>
  );
}
function LengthPicker({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {LENGTHS.map((m) => (
        <button key={m} type="button" onClick={() => onChange(m)} className={chip(value === m)} aria-pressed={value === m}>
          {hours(m)}
        </button>
      ))}
    </div>
  );
}
function SaveNote({ state }: { state: AutoSave }) {
  if (state === "idle") return null;
  return (
    <span role="status" className={`text-xs ${state === "error" ? "text-rose-300" : state === "saved" ? "text-emerald-400" : "text-slate-500"}`}>
      {state === "saving" ? "Saving…" : state === "saved" ? "✓ Saved" : "Couldn't save. Check the name and try again."}
    </span>
  );
}
function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 bg-black/70 grid place-items-center p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={title} className="w-full max-w-lg max-h-[90vh] overflow-auto rounded-2xl border border-white/10 bg-base-900 p-5 space-y-4">
        <div className="flex items-center gap-2">
          <p className="flex-1 font-semibold">{title}</p>
          <button type="button" onClick={onClose} aria-label="Close" className="w-8 h-8 rounded-lg text-slate-400 hover:bg-white/5">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------- 👤 Streamers ----------
function StreamersTab({
  data,
  onAdd,
  onEdit,
  onPlan,
  onForget,
}: {
  data: StreamScheduleData;
  onAdd: () => void;
  onEdit: (s: ScheduleStreamerRow) => void;
  onPlan: (id: string) => void;
  onForget: (g: string) => void;
}) {
  return (
    <div className="space-y-4">
      <NeonCard>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <p className="font-medium">Streamers</p>
            <p className={hint}>Set each streamer up once. Their socials, usual game, title and start time fill in everywhere.</p>
          </div>
          <button type="button" className={btn} onClick={onAdd}>
            ＋ Add streamer
          </button>
        </div>
        {data.streamers.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">No streamers yet. Add your first one to start planning.</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {data.streamers.map((s) => (
              <div key={s.id} className="rounded-xl border border-white/10 bg-base-950/50 p-3 space-y-2">
                <div className="flex items-center gap-3">
                  <Avatar s={s} />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">{s.name}</p>
                    <p className={hint}>
                      Usually {s.game || "—"} · {formatTimeOfDay(s.startMinutes)} · {hours(s.durationMin)}
                    </p>
                  </div>
                  <button type="button" className={ghost} onClick={() => onEdit(s)}>
                    Edit
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {s.socials.length ? (
                    s.socials.map((x, i) => (
                      <a key={i} href={x.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-2 py-0.5 text-xs hover:border-white/30">
                        <SocialIcon type={x.type} />
                        {SOCIAL_INFO[x.type].name}
                        {x.live && <span className="text-emerald-400">● live</span>}
                      </a>
                    ))
                  ) : (
                    <span className={hint}>No socials yet</span>
                  )}
                </div>
                <button type="button" className={ghost} onClick={() => onPlan(s.id)}>
                  📅 Plan streams
                </button>
              </div>
            ))}
          </div>
        )}
      </NeonCard>

      <NeonCard>
        <p className="font-medium mb-1">Saved games</p>
        <p className={`${hint} mb-3`}>Every game or category you use is saved here and suggested next time. Tap × to forget one.</p>
        {data.games.length ? (
          <div className="flex flex-wrap gap-1.5">
            {data.games.map((g) => (
              <span key={g} className="inline-flex items-center gap-1 rounded-full border border-white/10 pl-3 pr-1 py-1 text-sm">
                {g}
                <button type="button" onClick={() => onForget(g)} aria-label={`Forget ${g}`} className="w-5 h-5 rounded-full text-slate-500 hover:text-rose-300 hover:bg-white/5">
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : (
          <p className={hint}>None yet. They're saved as you plan streams.</p>
        )}
      </NeonCard>
    </div>
  );
}

function StreamerDialog({
  modal,
  games,
  goingLive,
  busy,
  autoState,
  onChange,
  onClose,
  onSave,
  onDelete,
}: {
  modal: StreamerModal;
  games: string[];
  goingLive: StreamScheduleData["goingLive"];
  busy: boolean;
  autoState: AutoSave;
  onChange: (d: StreamerModal["draft"]) => void;
  onClose: () => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  const d = modal.draft;
  const set = (p: Partial<StreamerModal["draft"]>) => onChange({ ...d, ...p });
  const setSocial = (i: number, p: Partial<StreamerSocial>) => set({ socials: d.socials.map((x, j) => (j === i ? { ...x, ...p } : x)) });
  // Going Live streamers, grouped by name, to fill everything in one tap.
  const imports = useMemo(() => {
    const m = new Map<string, { name: string; userId: string | null; socials: StreamerSocial[] }>();
    for (const g of goingLive) {
      const k = g.userId || g.name.toLowerCase();
      const row = m.get(k) ?? { name: g.name, userId: g.userId, socials: [] };
      const type = (SOCIAL_TYPES as readonly string[]).includes(g.platform) ? (g.platform as SocialType) : "other";
      if (!row.socials.some((x) => x.type === type)) row.socials.push({ type, url: g.url, live: isLiveSocial(type) });
      m.set(k, row);
    }
    return [...m.values()];
  }, [goingLive]);

  return (
    <Dialog title={modal.isNew ? "Add a streamer" : `Edit ${d.name}`} onClose={onClose}>
      {modal.isNew && imports.length > 0 && (
        <div>
          <span className={label}>Quick fill from Going Live</span>
          <div className="flex flex-wrap gap-1.5">
            {imports.map((g) => (
              <button key={g.name} type="button" className={chip(d.name === g.name)} onClick={() => set({ name: g.name, userId: g.userId, socials: g.socials })}>
                {g.name}
              </button>
            ))}
          </div>
        </div>
      )}
      <div>
        <label className={label} htmlFor="ss-name">
          Name
        </label>
        <input id="ss-name" className={field} value={d.name} maxLength={60} placeholder="e.g. Deputy Spartan" onChange={(e) => set({ name: e.target.value })} />
      </div>
      <div>
        <span className={label}>Color on the planner</span>
        <div className="flex flex-wrap gap-2">
          {STREAMER_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => set({ color: c })}
              aria-label={`Color ${c}`}
              aria-pressed={d.color === c}
              className={`w-8 h-8 rounded-full border-2 ${d.color === c ? "border-white" : "border-transparent"}`}
              style={{ background: c }}
            />
          ))}
        </div>
      </div>
      <SocialsEditor socials={d.socials} onChange={(socials) => set({ socials })} setSocial={setSocial} />
      <div>
        <span className={label}>Usual game or category</span>
        <GameField id="ss-game" value={d.game ?? ""} games={games} onChange={(v) => set({ game: v })} />
      </div>
      <div>
        <label className={label} htmlFor="ss-title">
          Usual title
        </label>
        <input id="ss-title" className={field} value={d.title ?? ""} maxLength={100} placeholder="e.g. Ranked grind 🏆" onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div>
        <span className={label}>Usual start time</span>
        <TimePicker value={d.startMinutes} onChange={(m) => set({ startMinutes: m })} />
      </div>
      <div>
        <span className={label}>Usual length</span>
        <LengthPicker value={d.durationMin} onChange={(m) => set({ durationMin: m })} />
      </div>
      <div className="flex items-center justify-between gap-2 pt-1">
        {modal.isNew ? (
          <span />
        ) : (
          <button type="button" className={`${ghost} text-rose-300 border-rose-500/30`} onClick={onDelete} disabled={busy}>
            Remove streamer
          </button>
        )}
        {modal.isNew ? (
          <button type="button" className={btn} onClick={onSave} disabled={busy}>
            {busy ? "Saving…" : "Add streamer"}
          </button>
        ) : (
          <div className="flex items-center gap-3">
            <SaveNote state={autoState} />
            <button type="button" className={btn} onClick={onClose}>
              Done
            </button>
          </div>
        )}
      </div>
      {!modal.isNew && <p className={hint}>Changes save by themselves, and their planned streams update too.</p>}
    </Dialog>
  );
}

// Socials: tap an icon, the link's start is filled in, type just the name.
// Each row keeps what was typed (the username part); it becomes a link on save.
function SocialsEditor({
  socials,
  onChange,
  setSocial,
}: {
  socials: StreamerSocial[];
  onChange: (s: StreamerSocial[]) => void;
  setSocial: (i: number, p: Partial<StreamerSocial>) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [focus, setFocus] = useState<number | null>(null);
  const [pulled, setPulled] = useState<number | null>(null);
  const used = new Set(socials.map((x) => x.type));
  useEffect(() => {
    if (focus === null) return;
    document.getElementById(`soc-${focus}`)?.focus();
    setFocus(null);
  }, [focus]);
  useEffect(() => {
    if (pulled === null) return;
    const t = setTimeout(() => setPulled(null), 3000);
    return () => clearTimeout(t);
  }, [pulled]);

  return (
    <div className="space-y-2">
      <span className={label}>Socials</span>
      {socials.map((x, i) => {
        const info = SOCIAL_INFO[x.type];
        const handle = socialHandle(x.type, x.url);
        const good = !!handle && socialHandleOk(x.type, handle);
        const link = streamerSocialUrl(x.type, handle);
        return (
          <div key={i} className="rounded-xl border border-white/10 bg-base-950/50 p-3 space-y-2 min-w-0">
            <div className="flex items-center gap-2">
              <SocialIcon type={x.type} size={26} />
              <b className="flex-1 min-w-0 truncate text-sm">{info.name}</b>
              <button type="button" onClick={() => onChange(socials.filter((_, j) => j !== i))} aria-label={`Remove ${info.name}`} className="w-8 h-8 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-white/5">
                ✕
              </button>
            </div>
            <label className={label} htmlFor={`soc-${i}`} style={{ marginBottom: 0 }}>
              {info.ask}
            </label>
            <div className="flex items-stretch min-w-0 rounded-lg border border-white/10 bg-base-950 focus-within:border-neon-blue/60 overflow-hidden">
              <span className="self-center pl-3 text-sm text-slate-500 whitespace-nowrap">{info.prefix}</span>
              <input
                id={`soc-${i}`}
                className="flex-1 min-w-0 bg-transparent py-2.5 pr-3 pl-px text-sm outline-none"
                value={handle}
                maxLength={200}
                placeholder={info.placeholder}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                inputMode={info.full ? "url" : "text"}
                onChange={(e) => {
                  const raw = e.target.value;
                  const next = socialHandle(x.type, raw);
                  if (!info.full && raw.includes("/") && next !== raw.trim()) setPulled(i);
                  setSocial(i, { url: next });
                }}
              />
            </div>
            {pulled === i ? (
              <p className="text-xs text-emerald-400">✓ Pulled the username out of your link.</p>
            ) : !handle ? (
              <p className={hint}>Type the {info.full ? "address" : "name"}, or paste their whole link.</p>
            ) : good && link ? (
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-emerald-400 min-w-0">
                <span className="truncate min-w-0">✓ {link.replace(/^https:\/\//, "")}</span>
                <a href={link} target="_blank" rel="noopener noreferrer" className="text-neon-blue font-semibold whitespace-nowrap hover:underline">
                  Open to check ↗
                </a>
              </p>
            ) : (
              <p className="text-xs text-rose-300">{info.why}</p>
            )}
            {isLiveSocial(x.type) && (
              <label className="flex items-center gap-2 text-xs text-slate-400">
                <ToggleSwitch size="sm" enabled={x.live} onChange={(v) => setSocial(i, { live: v })} />
                <span>
                  <b className="text-slate-200">Streams here</b> · shows as a watch link on the schedule
                </span>
              </label>
            )}
          </div>
        );
      })}

      {picking ? (
        <div className="rounded-xl border border-neon-blue/30 bg-base-950/70 p-3 space-y-2">
          <div className="flex items-center gap-2">
            <b className="flex-1 text-sm">Pick a social</b>
            <button type="button" onClick={() => setPicking(false)} aria-label="Close" className="w-8 h-8 rounded-lg text-slate-500 hover:bg-white/5">
              ✕
            </button>
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
            {SOCIAL_TYPES.map((t) => {
              const taken = used.has(t) && !SOCIAL_INFO[t].many;
              return (
                <button
                  key={t}
                  type="button"
                  disabled={taken}
                  onClick={() => {
                    onChange([...socials, { type: t, url: "", live: isLiveSocial(t) }]);
                    setPicking(false);
                    setFocus(socials.length);
                  }}
                  className="grid justify-items-center gap-1 rounded-lg border border-white/10 bg-base-900 px-1 py-2 text-[11.5px] font-semibold text-center hover:border-white/30 disabled:opacity-35"
                >
                  <SocialIcon type={t} size={32} />
                  {SOCIAL_INFO[t].name}
                  {taken && <span className="text-[9.5px] text-emerald-400">✓ added</span>}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setPicking(true)}
          disabled={socials.length >= 15}
          className="w-full rounded-lg border-[1.5px] border-dashed border-neon-blue/40 py-2.5 text-sm font-bold text-neon-blue disabled:opacity-40"
        >
          ＋ Add a social
        </button>
      )}
    </div>
  );
}

// ---------- 📅 Weekly Planner ----------
function PlannerTab({
  data,
  today,
  week0,
  week,
  setWeek,
  pick,
  setPick,
  onAddDay,
  onEditSlot,
  onMulti,
  onEditStreamer,
  onCopyWeek,
}: {
  data: StreamScheduleData;
  today: string;
  week0: string;
  week: number;
  setWeek: (w: number) => void;
  pick: string | null;
  setPick: (id: string) => void;
  onAddDay: (date: string) => void;
  onEditSlot: (s: StreamSlotRow, date: string) => void;
  onMulti: () => void;
  onEditStreamer: (s: ScheduleStreamerRow) => void;
  onCopyWeek: () => void;
}) {
  const s = data.streamers.find((x) => x.id === pick);
  const start = addDaysIso(week0, week * 7);
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(start, i));
  const color = (id?: string | null) => data.streamers.find((x) => x.id === id)?.color ?? "#64748b";
  const on = (date: string) => data.slots.filter((x) => occursOn(x, date)).sort((a, b) => a.startMinutes - b.startMinutes);

  return (
    <div className="space-y-4">
      <NeonCard>
        <p className="font-medium">Weekly planner</p>
        <p className={`${hint} mb-4`}>Pick a streamer, then tap ＋ on a day. Their usual game and time fill in. You can plan up to a month ahead.</p>

        <span className={label}>1 · Who&apos;s streaming</span>
        {data.streamers.length ? (
          <div className="flex flex-wrap gap-1.5">
            {data.streamers.map((x) => (
              <button key={x.id} type="button" className={chip(pick === x.id)} aria-pressed={pick === x.id} onClick={() => setPick(x.id)}>
                <Avatar s={x} small />
                {x.name}
              </button>
            ))}
          </div>
        ) : (
          <p className={hint}>Add a streamer in the Streamers tab first.</p>
        )}
        {s && (
          <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-slate-400">
            <Avatar s={s} small />
            {s.name} usually streams <b className="text-slate-200">{s.game || "—"}</b> at <b className="text-slate-200">{formatTimeOfDay(s.startMinutes)}</b> for {hours(s.durationMin)}
            <button type="button" className={ghost} onClick={() => onEditStreamer(s)}>
              Change usuals
            </button>
          </div>
        )}

        <span className={`${label} mt-4`}>2 · Pick the week</span>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {Array.from({ length: SCHEDULE_PLAN_WEEKS }, (_, w) => (
            <button key={w} type="button" className={`${chip(week === w)} whitespace-nowrap`} aria-pressed={week === w} onClick={() => setWeek(w)}>
              {w === 0 ? "This week" : w === 1 ? "Next week" : `Week of ${shortDate(addDaysIso(week0, w * 7))}`}
            </button>
          ))}
        </div>

        {!s && <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-200">👆 Pick a streamer first. Then the ＋ buttons turn on.</p>}

        <div className="grid grid-cols-1 md:grid-cols-7 gap-1.5 mt-4">
          {days.map((d) => {
            const past = d < today;
            const items = on(d);
            return (
              <div
                key={d}
                className={`rounded-xl border p-2 grid grid-cols-[64px_1fr] md:grid-cols-1 gap-2 content-start md:min-h-[150px] ${d === today ? "border-neon-blue/60" : "border-white/10"} ${past ? "opacity-45" : ""} bg-base-950/50`}
              >
                <p className="text-xs font-bold text-slate-500">
                  {DOW[dowIndex(d)]}
                  <span className="block text-base text-slate-200">{Number(d.slice(8))}</span>
                </p>
                <div className="grid gap-1.5 content-start">
                  {items.map((x) => (
                    <button
                      key={x.id}
                      type="button"
                      onClick={() => onEditSlot(x, d)}
                      className={`text-left rounded-lg px-2 py-1.5 text-xs bg-neon-blue/10 hover:bg-neon-blue/20 min-w-0 ${x.startDate !== d ? "opacity-70" : ""}`}
                      style={{ borderLeft: `3px solid ${color(x.streamerId)}` }}
                    >
                      <b className="block truncate">
                        {formatTimeOfDay(x.startMinutes)} · {x.streamer.split(" ")[0]}
                      </b>
                      <span className="block truncate text-slate-400">{x.title || "—"}</span>
                      {x.repeat && x.repeat !== "ONCE" && <span className="block text-slate-500 truncate">🔁 {REPEAT_LABELS[x.repeat]}</span>}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => onAddDay(d)}
                    disabled={!s || past}
                    aria-label={`Add a stream on ${niceDay(d, true)}`}
                    className="rounded-lg border border-dashed border-neon-blue/40 py-1.5 text-sm font-bold text-neon-blue disabled:opacity-30"
                  >
                    ＋
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 mt-4">
          <button type="button" className={btn} onClick={onMulti} disabled={!s}>
            ＋ Add several days
          </button>
          <button type="button" className={ghost} onClick={onCopyWeek} disabled={week >= SCHEDULE_PLAN_WEEKS - 1}>
            Copy this week to next week
          </button>
          <span className={hint}>Faded = repeats from an earlier week.</span>
        </div>
      </NeonCard>

      <WeekPreview data={data} days={days} />
    </div>
  );
}

// What that week's post says, roughly as it shows in Discord.
function WeekPreview({ data, days }: { data: StreamScheduleData; days: string[] }) {
  if (data.config.schedulePostStyle === "calendar" && data.config.scheduleCalendar) {
    return (
      <NeonCard>
        <p className="font-medium mb-1">What posts in Discord</p>
        <p className={hint}>
          One post with the calendar picture and a short how-to, then the {data.config.scheduleDayPicker === "dropdown" ? "Pick a day dropdown" : data.config.scheduleDayPicker === "off" ? "" : "day buttons"}
          {data.config.scheduleAddButton ? " and the Open full calendar button" : ""}. It updates a few seconds after you change anything here.
        </p>
      </NeonCard>
    );
  }
  if (data.config.schedulePostStyle !== "classic") return <CleanPreview data={data} days={days} />;
  return (
    <NeonCard>
      <p className="font-medium mb-1">What posts in Discord</p>
      <p className={`${hint} mb-3`}>
        {niceDay(days[0])} – {niceDay(days[6])} · times show in each member&apos;s own time zone
      </p>
      <div className="rounded-xl bg-[#2b2d31] border-l-4 border-[#5865F2] p-3 space-y-2 text-sm text-[#dbdee1]">
        {days.map((d) => {
          const items = data.slots.filter((x) => occursOn(x, d)).sort((a, b) => a.startMinutes - b.startMinutes);
          return (
            <div key={d}>
              <p className="font-bold text-white">📆 {niceDay(d, true)}</p>
              {items.length ? (
                items.map((x) => (
                  <p key={x.id}>
                    🔴 <b>{formatTimeOfDay(x.startMinutes)}</b> · {x.streamer}
                    {x.title ? ` · ${x.title}` : ""}
                    {x.streamTitle && <span className="block text-[#b5bac1] text-xs">{x.streamTitle}</span>}
                    {!!x.platforms?.length && <span className="block text-[#00a8fc] text-xs">{x.platforms.map((p) => SOCIAL_INFO[p.platform].name).join(" · ")}</span>}
                  </p>
                ))
              ) : (
                <p className="text-[#80848e] text-xs">No stream</p>
              )}
            </div>
          );
        })}
      </div>
    </NeonCard>
  );
}

// The clean style: next up on top, big bold days and times, title, then the game small.
function CleanPreview({ data, days }: { data: StreamScheduleData; days: string[] }) {
  // Like the bot: this week starts today and puts the next stream on top; later weeks are a plain list.
  const today = todayIn(data.config.scheduleTimezone);
  const active = days.includes(today);
  const items = days
    .filter((d) => d >= today)
    .flatMap((d) => data.slots.filter((x) => occursOn(x, d)).map((x) => ({ x, d })))
    .sort((a, b) => (a.d === b.d ? a.x.startMinutes - b.x.startMinutes : a.d < b.d ? -1 : 1));
  const multi = new Set(items.map((i) => i.x.streamer)).size > 1;
  const block = ({ x, d }: { x: StreamSlotRow; d: string }, big: boolean) => {
    const game = x.title || "";
    const headline = x.streamTitle || game || x.streamer;
    return (
      <div key={`${x.id}-${d}`}>
        <p className={`${big ? "text-xl" : "text-lg"} font-extrabold text-white leading-tight`}>
          {niceDay(d, true).replace(/^(\w+), /, "$1, ")} · <span className="rounded bg-[#1e1f22] px-1 text-[0.8em] font-semibold">{formatTimeOfDay(x.startMinutes)}</span>
        </p>
        <p>
          {headline}
          {multi && <b className="text-white"> · {x.streamer}</b>}
        </p>
        {game && game !== headline && <p className="text-xs text-[#949ba4]">🎮 {game}</p>}
        {x.message && <p className="text-xs text-[#949ba4]">💬 {x.message}</p>}
      </div>
    );
  };
  const [first, ...rest] = items;
  const links = [...new Map(items.map((i) => [i.x.streamer, i.x.platforms ?? []])).entries()];
  return (
    <NeonCard>
      <p className="font-medium mb-1">What posts in Discord</p>
      <p className={`${hint} mb-3`}>
        {niceDay(days[0])} – {niceDay(days[6])} · the clean style · times show in each member&apos;s own time zone
      </p>
      <div className="rounded-xl bg-[#2b2d31] border-l-4 border-[#5865F2] p-3 space-y-3 text-sm text-[#dbdee1]">
        {!first ? (
          days
            .filter((d) => d >= today)
            .map((d) => (
              <div key={d}>
                <p className="text-lg font-extrabold text-white leading-tight">{niceDay(d, true)}</p>
                <p className="text-xs text-[#949ba4]">No stream</p>
              </div>
            ))
        ) : (
          <>
            {active && (
              <>
                <div className="rounded-md bg-[#1e1f22] p-2.5 space-y-0.5">
                  <p className="text-xs font-extrabold tracking-wide text-[#ed4245]">🔴 NEXT UP</p>
                  {block(first, true)}
                </div>
                <p className="text-xs font-extrabold tracking-wide text-[#949ba4]">COMING UP</p>
              </>
            )}
            {/* Every day, even with no stream. */}
            {days
              .filter((d) => d >= today)
              .map((d) => {
                const todays = (active ? rest : items).filter((i) => i.d === d);
                if (todays.length) return todays.map((i) => block(i, false));
                return (
                  <div key={d}>
                    <p className="text-lg font-extrabold text-white leading-tight">{niceDay(d, true)}</p>
                    <p className="text-xs text-[#949ba4]">{active && first.d === d ? "↑ Next up" : "No stream"}</p>
                  </div>
                );
              })}
            {links.some(([, p]) => p.length) && (
              <p className="text-xs text-[#949ba4] border-t border-white/10 pt-2">
                {links.map(([who, p]) => (
                  <span key={who} className="block">
                    {multi ? <b>{who} </b> : "Watch: "}
                    <span className="text-[#00a8fc]">{p.map((x) => SOCIAL_INFO[x.platform].name).join(" · ")}</span>
                  </span>
                ))}
              </p>
            )}
          </>
        )}
      </div>
    </NeonCard>
  );
}

function DayDialog({
  modal,
  streamer,
  games,
  busy,
  autoState,
  onChange,
  onClose,
  onSave,
  onSkip,
  onRemove,
}: {
  modal: DayModal;
  streamer?: ScheduleStreamerRow;
  games: string[];
  busy: boolean;
  autoState: AutoSave;
  onChange: (m: DayModal) => void;
  onClose: () => void;
  onSave: () => void;
  onSkip: () => void;
  onRemove: () => void;
}) {
  const set = (p: Partial<DayModal>) => onChange({ ...modal, ...p });
  return (
    <Dialog title={`${streamer?.name ?? "Stream"} · ${niceDay(modal.date, true)}`} onClose={onClose}>
      <div>
        <span className={label}>Start time</span>
        <TimePicker value={modal.startMinutes} usual={streamer?.startMinutes} onChange={(m) => set({ startMinutes: m })} />
      </div>
      <div>
        <span className={label}>Game or category</span>
        <GameField id="sd-game" value={modal.game} games={games} onChange={(v) => set({ game: v })} />
      </div>
      <div>
        <label className={label} htmlFor="sd-title">
          Title
        </label>
        <input id="sd-title" className={field} value={modal.title} maxLength={100} onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div>
        <span className={label}>Length</span>
        <LengthPicker value={modal.durationMin} onChange={(m) => set({ durationMin: m })} />
      </div>
      <RepeatPicker date={modal.date} value={modal.repeat} onChange={(r) => set({ repeat: r })} />
      {modal.editId ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            {modal.repeating && (
              <button type="button" className={ghost} onClick={onSkip} disabled={busy}>
                Skip just this day
              </button>
            )}
            <button type="button" className={`${ghost} text-rose-300 border-rose-500/30`} onClick={onRemove} disabled={busy}>
              {modal.repeating ? "Remove every time" : "Remove"}
            </button>
          </div>
          <div className="flex items-center gap-3">
            <SaveNote state={autoState} />
            <button type="button" className={btn} onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={`${btn} w-full`} onClick={onSave} disabled={busy}>
          {busy ? "Adding…" : "Add stream"}
        </button>
      )}
      <p className={hint}>
        {modal.editId
          ? `Changes save by themselves.${modal.repeating ? " They apply every time it repeats." : ""}`
          : "★ = their usual time. Everything starts filled in, so you can just press Add."}
      </p>
    </Dialog>
  );
}

function MultiDialog({
  modal,
  streamer,
  data,
  today,
  week0,
  busy,
  onChange,
  onClose,
  onSave,
}: {
  modal: MultiModal;
  streamer?: ScheduleStreamerRow;
  data: StreamScheduleData;
  today: string;
  week0: string;
  busy: boolean;
  onChange: (m: MultiModal) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const set = (p: Partial<MultiModal>) => onChange({ ...modal, ...p });
  const all = Array.from({ length: SCHEDULE_PLAN_WEEKS * 7 }, (_, i) => addDaysIso(week0, i));
  const busyDay = (d: string) => data.slots.some((x) => occursOn(x, d));
  const toggle = (d: string) => set({ dates: modal.dates.includes(d) ? modal.dates.filter((x) => x !== d) : [...modal.dates, d].sort() });
  const n = modal.dates.length;
  return (
    <Dialog title={`${modal.from ? "Stream this again" : "Add several days"} · ${streamer?.name ?? ""}`} onClose={onClose}>
      {modal.from && <p className={hint}>Same game, title, time and length as {modal.from}. Pick the days.</p>}
      <div>
        <span className={label}>Pick days (up to a month)</span>
        <div className="grid grid-cols-7 gap-1">
          {DOW.map((d) => (
            <span key={d} className="text-center text-[11px] font-bold text-slate-500">
              {d}
            </span>
          ))}
          {all.map((d, i) => {
            const past = d < today;
            const on = modal.dates.includes(d);
            return (
              <button
                key={d}
                type="button"
                disabled={past}
                onClick={() => toggle(d)}
                aria-pressed={on}
                aria-label={niceDay(d, true)}
                className={`rounded-lg border py-1.5 text-sm tabular-nums disabled:opacity-25 ${on ? "bg-neon-blue border-neon-blue text-slate-950 font-extrabold" : "border-white/10 bg-base-950/60"}`}
                style={busyDay(d) && !on ? { boxShadow: "inset 0 -3px 0 #36d399" } : undefined}
              >
                {(i === 0 || d.endsWith("-01")) && <span className="block text-[9px] opacity-70">{new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short" })}</span>}
                {Number(d.slice(8))}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-1.5 mt-2 text-xs">
          <span className="text-slate-500">Quick picks:</span>
          {DOW.map((d, i) => (
            <button key={d} type="button" className={ghost} onClick={() => set({ dates: [...new Set([...modal.dates, ...all.filter((x) => x >= today && dowIndex(x) === i)])].sort() })}>
              Every {d}
            </button>
          ))}
          <button type="button" className={ghost} onClick={() => set({ dates: [] })}>
            Clear
          </button>
        </div>
        <p className={`${hint} mt-1`}>Green line = something&apos;s already planned that day.</p>
      </div>
      <div>
        <span className={label}>Start time</span>
        <TimePicker value={modal.startMinutes} usual={streamer?.startMinutes} onChange={(m) => set({ startMinutes: m })} />
      </div>
      <div>
        <span className={label}>Game or category</span>
        <GameField id="sm-game" value={modal.game} games={data.games} onChange={(v) => set({ game: v })} />
      </div>
      <div>
        <label className={label} htmlFor="sm-title">
          Title
        </label>
        <input id="sm-title" className={field} value={modal.title} maxLength={100} onChange={(e) => set({ title: e.target.value })} />
      </div>
      <div>
        <span className={label}>Length</span>
        <LengthPicker value={modal.durationMin} onChange={(m) => set({ durationMin: m })} />
      </div>
      <RepeatPicker value={modal.repeat} onChange={(r) => set({ repeat: r })} several />
      <button type="button" className={`${btn} w-full`} onClick={onSave} disabled={!n || busy}>
        {busy ? "Adding…" : n ? `Add ${n} stream${n === 1 ? "" : "s"}` : "Pick at least one day"}
      </button>
    </Dialog>
  );
}

// ---------- 🕘 Recent Streams ----------
function RecentTab({
  data,
  today,
  who,
  setWho,
  onSameNext,
  onPickDays,
}: {
  data: StreamScheduleData;
  today: string;
  who: string;
  setWho: (v: string) => void;
  onSameNext: (r: ScheduleRecentRow, date: string) => void;
  onPickDays: (r: ScheduleRecentRow) => void;
}) {
  const list = data.recent.filter((r) => who === "all" || r.streamerId === who);
  return (
    <NeonCard>
      <p className="font-medium">Recent streams</p>
      <p className={`${hint} mb-3`}>Streams planned lately. Doing the same thing again? Add it back in one tap.</p>
      <div className="flex flex-wrap gap-1.5 mb-4">
        <button type="button" className={chip(who === "all")} aria-pressed={who === "all"} onClick={() => setWho("all")}>
          Everyone
        </button>
        {data.streamers.map((s) => (
          <button key={s.id} type="button" className={chip(who === s.id)} aria-pressed={who === s.id} onClick={() => setWho(s.id)}>
            <Avatar s={s} small />
            {s.name}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">Nothing yet. Streams you plan show up here so you can add them again.</div>
      ) : (
        <div className="space-y-2">
          {list.map((r) => {
            const s = data.streamers.find((x) => x.id === r.streamerId);
            if (!s) return null;
            // The same weekday, a week later (and never in the past).
            let next = addDaysIso(r.lastDate, 7);
            while (next < today) next = addDaysIso(next, 7);
            return (
              <div key={r.id} className="grid grid-cols-[auto_1fr] sm:grid-cols-[auto_1fr_auto] gap-3 items-center rounded-xl border border-white/10 bg-base-950/50 p-3">
                <Avatar s={s} />
                <div className="min-w-0">
                  <p className="font-semibold truncate">
                    {r.game || "Stream"} <span className="font-normal text-slate-500">· {s.name}</span>
                  </p>
                  {r.title && <p className="text-sm truncate">{r.title}</p>}
                  <p className={hint}>
                    Last planned {niceDay(r.lastDate, true)} · {formatTimeOfDay(r.startMinutes)} · {hours(r.durationMin)}
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1 flex flex-wrap gap-2 sm:justify-end">
                  <button type="button" className={btn} onClick={() => onSameNext(r, next)}>
                    Same time {niceDay(next)}
                  </button>
                  <button type="button" className={ghost} onClick={() => onPickDays(r)}>
                    Pick days…
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </NeonCard>
  );
}

// ---------- ⚙ Post settings ----------
function SettingsTab({ guildId, data, onSaved, setNote }: { guildId: string; data: StreamScheduleData; onSaved: () => Promise<unknown>; setNote: (n: string | null) => void }) {
  const c = data.config;
  const [msg, setMsg] = useState<string | null>(null);
  async function save(patch: Record<string, unknown>) {
    setMsg("Saving…");
    try {
      const r = await api.saveStreamExtras(guildId, patch);
      setNote(r.scheduleNote);
      setMsg("Saved.");
      await onSaved();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Couldn't save it.");
    }
  }
  const count = data.slots.length;
  return (
    <div className="space-y-4 max-w-3xl">
      <NeonCard>
        <p className="font-medium mb-1">Where the schedule posts</p>
        <p className={`${hint} mb-3`}>One post that keeps itself up to date: the next 7 days, the calendar picture and the buttons. Every time shows in each viewer&apos;s own time zone.</p>
        <label className={label}>Schedule channel</label>
        <ChannelSelect guildId={guildId} value={c.scheduleChannelId} onChange={(id) => save({ scheduleChannelId: id || null })} kind="text" />
        <div className="grid sm:grid-cols-2 gap-4 mt-4">
          <div className="min-w-0">
            <label className={label}>Your time zone</label>
            <select className={field} value={c.scheduleTimezone} onChange={(e) => save({ scheduleTimezone: e.target.value })}>
              {[...new Set([c.scheduleTimezone, ...COMMON_TIMEZONES])].map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
            <p className={`${hint} mt-1`}>The times you pick are in this zone.</p>
          </div>
          <div className="min-w-0">
            <label className={label}>Discord events</label>
            <label className="flex items-center gap-3 min-h-[42px] text-sm text-slate-300">
              <ToggleSwitch enabled={c.scheduleCreateEvents} onChange={(v) => save({ scheduleCreateEvents: v })} />
              Make Discord events (members tap Interested for a reminder)
            </label>
          </div>
        </div>
        <div className="mt-4 pt-4 border-t border-white/5">
          <p className="text-sm font-medium mb-2">Post style</p>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["calendar", "📅 Calendar + how-to"],
                ["clean", "✨ Day list (next up on top)"],
                ["classic", "📋 Classic (a box per day)"],
              ] as const
            ).map(([k, n]) => (
              <button key={k} type="button" className={chip(c.schedulePostStyle === k)} aria-pressed={c.schedulePostStyle === k} onClick={() => save({ schedulePostStyle: k })}>
                {n}
              </button>
            ))}
          </div>
          <p className={`${hint} mt-1.5`}>
            {c.schedulePostStyle === "calendar"
              ? "Just the calendar picture, with a short how-to at the top: tapping a day, Remind me, and what the website button does. It matches your buttons or dropdown. (Needs the calendar picture on.)"
              : c.schedulePostStyle === "classic"
                ? "Every day gets its own box with the watch links on each stream."
                : "The next stream is on top with a countdown, then every day of the week with its streams."}
          </p>
        </div>
        <div className="mt-4 pt-4 border-t border-white/5 space-y-3">
          <label className="flex items-center gap-3 text-sm text-slate-300">
            <ToggleSwitch enabled={c.scheduleCalendar} onChange={(v) => save({ scheduleCalendar: v })} />
            <span>
              <b className="text-slate-100">Calendar picture</b> on this week&apos;s post
            </span>
          </label>
          {c.scheduleCalendar && (
            <>
              <div>
                <span className={label}>Layout</span>
                <div className="flex flex-wrap gap-2">
                  {CALENDAR_LAYOUTS.map((k) => (
                    <button key={k} type="button" className={chip(c.scheduleCalendarLayout === k)} aria-pressed={c.scheduleCalendarLayout === k} onClick={() => save({ scheduleCalendarLayout: k })}>
                      {CALENDAR_LAYOUT_LABELS[k]}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className={label}>Where the picture goes</span>
                <div className="flex flex-wrap gap-2">
                  {CALENDAR_PLACES.map((k) => (
                    <button key={k} type="button" className={chip(c.scheduleCalendarPlace === k)} aria-pressed={c.scheduleCalendarPlace === k} onClick={() => save({ scheduleCalendarPlace: k })}>
                      {CALENDAR_PLACE_LABELS[k]}
                    </button>
                  ))}
                </div>
                <p className={`${hint} mt-1.5`}>
                  {c.scheduleCalendarPlace === "inside" ? "The picture sits at the bottom of the post's box." : "The picture is attached to the message on its own, outside the post's box. Members can tap it to open it full size."}
                </p>
              </div>
              <div>
                <span className={label}>Look</span>
                <div className="flex flex-wrap gap-2">
                  {CALENDAR_LOOKS.map((k) => (
                    <button key={k} type="button" className={chip(c.scheduleCalendarLook === k)} aria-pressed={c.scheduleCalendarLook === k} onClick={() => save({ scheduleCalendarLook: k })}>
                      {CALENDAR_LOOK_LABELS[k]}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
          <div>
            <span className={label}>Tap a day (under the post)</span>
            <div className="flex flex-wrap gap-2">
              {DAY_PICKERS.map((k) => (
                <button key={k} type="button" className={chip(c.scheduleDayPicker === k)} aria-pressed={c.scheduleDayPicker === k} onClick={() => save({ scheduleDayPicker: k })}>
                  {DAY_PICKER_LABELS[k]}
                </button>
              ))}
            </div>
            <p className={`${hint} mt-1.5`}>Pick one. Members tap a day to see its streams privately, in their own time zone, with Add to Google Calendar and 🔔 Remind me (a DM 15 minutes before).</p>
          </div>
          <label className="flex items-center gap-3 text-sm text-slate-300">
            <ToggleSwitch enabled={c.scheduleAddButton} onChange={(v) => save({ scheduleAddButton: v })} />
            <span>
              <b className="text-slate-100">Open full calendar</b> button
            </span>
          </label>
          {c.scheduleAddButton && (
            <p className={hint}>
              The full calendar page:{" "}
              <a href={c.pageUrl} target="_blank" rel="noopener noreferrer" className="text-neon-blue hover:underline break-all">
                {c.pageUrl}
              </a>
              . Anyone can open it, no login. It has an Add to my calendar button for Google, Apple or Outlook, and their calendars update by themselves.
            </p>
          )}
        </div>
        <div className="mt-4 pt-4 border-t border-white/5 space-y-3">
          <label className="flex items-center gap-3 text-sm text-slate-300">
            <ToggleSwitch enabled={c.schedulePin} onChange={(v) => save({ schedulePin: v })} />
            <span>
              <b className="text-slate-100">Pin the post</b> <span className={hint}>(off: it&apos;s never pinned)</span>
            </span>
          </label>
          {c.scheduleCreateEvents && (
            <div>
              <span className={label}>Discord events at a time</span>
              <div className="flex flex-wrap gap-2">
                {SCHEDULE_EVENT_MODES.map((k) => (
                  <button key={k} type="button" className={chip(c.scheduleEventsMode === k)} aria-pressed={c.scheduleEventsMode === k} onClick={() => save({ scheduleEventsMode: k })}>
                    {SCHEDULE_EVENT_MODE_LABELS[k]}
                  </button>
                ))}
              </div>
              <p className={`${hint} mt-1.5`}>
                {c.scheduleEventsMode === "all"
                  ? "Every planned stream gets an event. With a month planned that's a lot in the Events list."
                  : "When a stream finishes, the next one's event is made automatically, so the Events list stays short."}
              </p>
            </div>
          )}
        </div>
        <div className="flex items-center gap-3 mt-4">
          <button
            type="button"
            className={ghost}
            onClick={async () => {
              setMsg("Updating…");
              try {
                const r = await api.refreshStreamSchedule(guildId);
                setNote(r.note);
                setMsg("Updated.");
              } catch (e) {
                setMsg(e instanceof Error ? e.message : "Couldn't update it.");
              }
            }}
          >
            Update the posts now
          </button>
          {msg && <span className={hint}>{msg}</span>}
        </div>
      </NeonCard>

      <ModuleMessage
        guildId={guildId}
        title="Schedule post"
        description="The look of each week's post. That week's days are added under its first embed, a section per day."
        ownerKey="streamExtras:schedulePost"
        savedEmbedId={c.scheduleEmbedId}
        onSavedEmbedChange={(id) => save({ scheduleEmbedId: id })}
        seed={() => designFrom({ title: SCHEDULE_POST_DEFAULTS.title, description: SCHEDULE_POST_DEFAULTS.description, footer: SCHEDULE_POST_DEFAULTS.footer, color: SCHEDULE_POST_DEFAULTS.color })}
        tokens={[
          { token: "{when}", description: "This week, Next week, In 2 weeks…" },
          { token: "{week}", description: "That week's dates, e.g. Mon, Nov 30 – Sun, Dec 6" },
          { token: "{count}", description: "How many streams that week, e.g. 14 streams" },
          { token: "{tips}", description: "The time zone and /schedule add tips (only on this week's post)" },
          { token: "{timezone}", description: "Your server's time zone" },
        ]}
        tokenValues={{ "{timezone}": c.scheduleTimezone, "{when}": "This week", "{week}": scheduleWeekLabel(c.scheduleTimezone, false), "{count}": `${count} stream${count === 1 ? "" : "s"}`, "{tips}": SCHEDULE_TIPS }}
      />
    </div>
  );
}

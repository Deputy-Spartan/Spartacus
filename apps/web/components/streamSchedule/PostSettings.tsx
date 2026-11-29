"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CALENDAR_CHIPS,
  CALENDAR_CHIP_LABELS,
  CALENDAR_LAYOUTS,
  CALENDAR_LAYOUT_LABELS,
  CALENDAR_LOOKS,
  CALENDAR_LOOK_LABELS,
  CALENDAR_PLACES,
  CALENDAR_PLACE_LABELS,
  CALENDAR_THEMES,
  COMMON_TIMEZONES,
  DAY_PICKERS,
  DAY_PICKER_LABELS,
  SCHEDULE_DEFAULT_TITLE,
  SCHEDULE_EVENT_MODES,
  SCHEDULE_EVENT_MODE_LABELS,
  SCHEDULE_LOOK_DEFAULTS,
  SCHEDULE_POST_DEFAULTS,
  SCHEDULE_TIPS,
  addDaysIso,
  defaultScheduleText,
  fillScheduleText,
  scheduleOccurrences,
  scheduleWeekLabel,
  todayIn,
  type ScheduleLook,
} from "@spartacus/shared";
import { checkDiscordText } from "@spartacus/shared";
import { ChannelSelect } from "../ui/ChannelSelect";
import { DiscordMarkdown } from "../ui/DiscordMarkdown";
import { DiscordInput, DiscordTextarea } from "../ui/DiscordTextBox";
import { PreviewSheet, StepFlow, type FlowStep, type StepTone } from "../ui/StepFlow";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { ModuleMessage, designFrom } from "../embedCreator/ModuleMessage";
import { api, type StreamScheduleData } from "../../lib/api";

// Stream Schedule › ⚙ Post settings: a few tidy sections, a draft that only
// goes live on "Save & update post", and a preview of the real post and
// website (the server draws the real calendar picture and page from the draft).

type Config = StreamScheduleData["config"];
type Draft = Pick<
  Config,
  | "scheduleChannelId"
  | "scheduleTimezone"
  | "scheduleCreateEvents"
  | "scheduleEventsMode"
  | "schedulePin"
  | "scheduleCalendar"
  | "scheduleCalendarLayout"
  | "scheduleCalendarLook"
  | "scheduleCalendarPlace"
  | "scheduleDayPicker"
  | "scheduleAddButton"
  | "schedulePostStyle"
  | "scheduleLook"
>;
const KEYS: Array<keyof Draft> = [
  "scheduleChannelId",
  "scheduleTimezone",
  "scheduleCreateEvents",
  "scheduleEventsMode",
  "schedulePin",
  "scheduleCalendar",
  "scheduleCalendarLayout",
  "scheduleCalendarLook",
  "scheduleCalendarPlace",
  "scheduleDayPicker",
  "scheduleAddButton",
  "schedulePostStyle",
  "scheduleLook",
];
const draftOf = (c: Config): Draft => JSON.parse(JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, c[k]])))) as Draft;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const label = "text-[11px] uppercase tracking-wider text-slate-500 font-semibold block mb-1.5";
const field = "w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm";
const hint = "text-xs text-slate-500";
const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm font-medium ${on ? "border-neon-blue bg-neon-blue/15 text-white" : "border-white/10 text-slate-300 hover:border-white/30"}`;
const SIDE_COLORS = ["#5865F2", "#FF7A1A", "#36D399", "#E1306C", "#FFB547", "#9146FF", "#53FC18", "#F2F3F5"];
const ACCENTS = ["", "#9FC1FF", "#FF7A1A", "#36D399", "#E1306C", "#FFB547", "#B48CFF"];

function Chips<T extends string>({ value, options, labels, onChange }: { value: T; options: readonly T[]; labels: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o} type="button" className={chip(value === o)} aria-pressed={value === o} onClick={() => onChange(o)}>
          {labels[o]}
        </button>
      ))}
    </div>
  );
}
function Swatches({ value, colors, onChange, themeColor }: { value: string; colors: string[]; onChange: (c: string) => void; themeColor?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {colors.map((c) => (
        <button
          key={c || "theme"}
          type="button"
          onClick={() => onChange(c)}
          aria-pressed={value.toUpperCase() === c.toUpperCase()}
          aria-label={c ? `Color ${c}` : "The theme's own color"}
          title={c ? c : "The theme's own color"}
          className={`w-7 h-7 rounded-full border-2 ${value.toUpperCase() === c.toUpperCase() ? "border-white" : "border-transparent"} ring-1 ring-black/30 grid place-items-center text-[10px] font-bold`}
          style={{ background: c || themeColor }}
        >
          {c ? "" : "A"}
        </button>
      ))}
      <input type="color" aria-label="Pick any color" value={(value || themeColor || "#5865F2").slice(0, 7)} onChange={(e) => onChange(e.target.value.toUpperCase())} className="w-8 h-8 rounded-md bg-transparent border border-white/10 cursor-pointer" />
    </div>
  );
}
function Switch({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-3 text-sm text-slate-300">
      <ToggleSwitch size="sm" enabled={on} onChange={onChange} />
      <span>{children}</span>
    </label>
  );
}

export function PostSettings({ guildId, data, onSaved, setNote }: { guildId: string; data: StreamScheduleData; onSaved: () => Promise<unknown>; setNote: (n: string | null) => void }) {
  const saved = useMemo(() => draftOf(data.config), [data.config]);
  const [d, setD] = useState<Draft>(saved);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  // A fresh load (after saving) becomes the new starting point.
  useEffect(() => setD(saved), [saved]);
  const dirty = !same(d, saved);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const look = d.scheduleLook;
  const setLook = (p: Partial<ScheduleLook>) => setD((x) => ({ ...x, scheduleLook: { ...x.scheduleLook, ...p } }));
  const theme = CALENDAR_THEMES[d.scheduleCalendarLook] ?? CALENDAR_THEMES.steel;
  const defaultText = defaultScheduleText({ layout: d.scheduleCalendarLayout, picker: d.scheduleDayPicker, websiteButton: d.scheduleAddButton });

  async function save() {
    const patch = Object.fromEntries(KEYS.filter((k) => !same(d[k], saved[k])).map((k) => [k, d[k]]));
    setBusy(true);
    setMsg(null);
    try {
      const r = await api.saveStreamExtras(guildId, patch as never);
      setNote(r.scheduleNote);
      await onSaved();
      setMsg("Saved. The post updates in a few seconds.");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Couldn't save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const textarea = useRef<HTMLTextAreaElement>(null);
  function insert(tok: string) {
    const el = textarea.current;
    const base = look.text || defaultText;
    const at = el ? el.selectionStart : base.length;
    const end = el ? el.selectionEnd : base.length;
    setLook({ text: base.slice(0, at) + tok + base.slice(end) });
  }

  const sections: Array<{ id: string; icon: string; name: string; summary: string; body: React.ReactNode }> = [
    {
      id: "where",
      icon: "📍",
      name: "Where it posts",
      summary: `${d.scheduleChannelId ? "Channel picked" : "No channel yet"} · ${d.scheduleTimezone}`,
      body: (
        <>
          <div className="min-w-0">
            <span className={label}>Channel</span>
            <ChannelSelect guildId={guildId} value={d.scheduleChannelId} onChange={(id) => set({ scheduleChannelId: id || null })} kind="text" />
            <p className={`${hint} mt-1.5`}>Spartacus keeps one post here and edits it whenever the schedule changes. It never spams new posts.</p>
          </div>
          <div className="min-w-0">
            <label className={label} htmlFor="ps-tz">
              Your time zone
            </label>
            <select id="ps-tz" className={field} value={d.scheduleTimezone} onChange={(e) => set({ scheduleTimezone: e.target.value })}>
              {[...new Set([d.scheduleTimezone, ...COMMON_TIMEZONES])].map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </select>
            <p className={`${hint} mt-1.5`}>The times you type in the planner are in this zone. Members always see times in their own zone.</p>
          </div>
        </>
      ),
    },
    {
      id: "words",
      icon: "✏️",
      name: "Post words",
      summary: `"${look.title || SCHEDULE_DEFAULT_TITLE}" · ${look.text ? "your own text" : "the default text"}`,
      body: (
        <>
          <div>
            <label className={label} htmlFor="ps-title">
              Title
            </label>
            <DiscordInput guildId={guildId} kind="title" id="ps-title" className={field} value={look.title} placeholder={SCHEDULE_DEFAULT_TITLE} maxLength={100} onChange={(v) => setLook({ title: v })} />
            <p className={`${hint} mt-1.5`}>Shown in bold at the top of the post. Empty uses &quot;{SCHEDULE_DEFAULT_TITLE}&quot;.</p>
          </div>
          <div>
            <label className={label} htmlFor="ps-text">
              Text above the calendar
            </label>
            <DiscordTextarea
              guildId={guildId}
              kind="description"
              id="ps-text"
              textareaRef={textarea}
              className={`${field} min-h-44 leading-snug`}
              value={look.text || defaultText}
              maxLength={2000}
              placeholders
              onChange={(v) => setLook({ text: v === defaultText ? "" : v })}
              below={
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className={hint}>Fill in for you:</span>
                  {[
                    ["{timezone}", "your time zone"],
                    ["{range}", "the dates shown"],
                    ["{count}", "how many streams"],
                  ].map(([t, what]) => (
                    <button key={t} type="button" title={`Adds ${what}`} onClick={() => insert(t)} className="rounded-md border border-white/10 bg-base-950 px-2 py-0.5 font-mono text-xs text-slate-300 hover:border-white/30">
                      {t}
                    </button>
                  ))}
                </div>
              }
            />
            <p className={`${hint} mt-1.5`}>Tap a button above the box to add bold, headings, links, times and more where your cursor is. {look.text ? "" : "The default text changes by itself to match your buttons."}</p>
          </div>
          <div>
            <span className={label}>Side color</span>
            <Swatches value={look.side} colors={SIDE_COLORS} onChange={(c) => setLook({ side: c || SCHEDULE_LOOK_DEFAULTS.side })} />
          </div>
          {(look.title || look.text) && (
            <button type="button" className="justify-self-start text-xs font-semibold text-neon-blue hover:underline" onClick={() => setLook({ title: "", text: "" })}>
              ↺ Back to the default words
            </button>
          )}
        </>
      ),
    },
    {
      id: "look",
      icon: "🎨",
      name: "Calendar look",
      summary: `${CALENDAR_LOOK_LABELS[d.scheduleCalendarLook]} · weeks start ${look.weekStart === "mon" ? "Monday" : "Sunday"} · ${CALENDAR_CHIP_LABELS[look.chip].toLowerCase()}`,
      body: (
        <>
          <p className={hint}>Used by both the Discord picture and the website, so they match.</p>
          <div>
            <span className={label}>Theme</span>
            <Chips value={d.scheduleCalendarLook} options={CALENDAR_LOOKS} labels={CALENDAR_LOOK_LABELS} onChange={(v) => set({ scheduleCalendarLook: v })} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <span className={label}>Today&apos;s highlight</span>
              <Swatches value={look.accent} colors={ACCENTS} themeColor={theme.accent} onChange={(c) => setLook({ accent: c })} />
            </div>
            <div>
              <span className={label}>Week starts on</span>
              <Chips value={look.weekStart} options={["sun", "mon"] as const} labels={{ sun: "Sunday", mon: "Monday" }} onChange={(v) => setLook({ weekStart: v })} />
            </div>
          </div>
          <div>
            <span className={label}>Each stream shows</span>
            <Chips value={look.chip} options={CALENDAR_CHIPS} labels={CALENDAR_CHIP_LABELS} onChange={(v) => setLook({ chip: v })} />
          </div>
          <Switch on={look.rounded} onChange={(v) => setLook({ rounded: v })}>
            Rounded corners
          </Switch>
        </>
      ),
    },
    {
      id: "picture",
      icon: "🖼️",
      name: "Discord picture",
      summary: d.scheduleCalendar ? `${CALENDAR_LAYOUT_LABELS[d.scheduleCalendarLayout]} · ${CALENDAR_PLACE_LABELS[d.scheduleCalendarPlace].toLowerCase()}` : "Off",
      body: (
        <>
          <Switch on={d.scheduleCalendar} onChange={(v) => set({ scheduleCalendar: v })}>
            Show the calendar picture on the post
          </Switch>
          {d.scheduleCalendar && (
            <>
              <div>
                <span className={label}>Shows</span>
                <Chips value={d.scheduleCalendarLayout} options={CALENDAR_LAYOUTS} labels={CALENDAR_LAYOUT_LABELS} onChange={(v) => set({ scheduleCalendarLayout: v })} />
              </div>
              <div>
                <span className={label}>Where it goes</span>
                <Chips value={d.scheduleCalendarPlace} options={CALENDAR_PLACES} labels={CALENDAR_PLACE_LABELS} onChange={(v) => set({ scheduleCalendarPlace: v })} />
              </div>
              <div>
                <label className={label} htmlFor="ps-header">
                  Small heading on the picture
                </label>
                <input id="ps-header" className={field} value={look.header} placeholder="SERVER NAME · STREAM CALENDAR" maxLength={60} onChange={(e) => setLook({ header: e.target.value })} />
              </div>
              <Switch on={look.legend} onChange={(v) => setLook({ legend: v })}>
                Show who&apos;s who and the time zone under it
              </Switch>
            </>
          )}
        </>
      ),
    },
    {
      id: "buttons",
      icon: "👇",
      name: "Buttons under the post",
      summary: `${DAY_PICKER_LABELS[d.scheduleDayPicker]} · website button ${d.scheduleAddButton ? "on" : "off"}`,
      body: (
        <>
          <div>
            <span className={label}>Tap a day</span>
            <Chips value={d.scheduleDayPicker} options={DAY_PICKERS} labels={DAY_PICKER_LABELS} onChange={(v) => set({ scheduleDayPicker: v })} />
            <p className={`${hint} mt-1.5`}>Members see that day&apos;s streams privately, in their own time zone, with Remind me and Add to Google Calendar.</p>
          </div>
          <Switch on={d.scheduleAddButton} onChange={(v) => set({ scheduleAddButton: v })}>
            🌐 Open full calendar button
          </Switch>
        </>
      ),
    },
    {
      id: "web",
      icon: "🌐",
      name: "Website page",
      summary: `"${look.webTitle || "Server name"}" · past streams ${look.webPast ? "shown" : "hidden"}`,
      body: (
        <>
          <div>
            <label className={label} htmlFor="ps-wt">
              Page title
            </label>
            <input id="ps-wt" className={field} value={look.webTitle} placeholder="Your server's name" maxLength={60} onChange={(e) => setLook({ webTitle: e.target.value })} />
          </div>
          <div>
            <label className={label} htmlFor="ps-ws">
              Line under the title
            </label>
            <input id="ps-ws" className={field} value={look.webSub} maxLength={120} onChange={(e) => setLook({ webSub: e.target.value })} />
          </div>
          <div>
            <label className={label} htmlFor="ps-wb">
              Add-to-calendar button
            </label>
            <input id="ps-wb" className={field} value={look.webBtn} maxLength={40} onChange={(e) => setLook({ webBtn: e.target.value })} />
          </div>
          <Switch on={look.webPast} onChange={(v) => setLook({ webPast: v })}>
            Show past streams (crossed out)
          </Switch>
          <a href={data.config.pageUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-neon-blue hover:underline justify-self-start">
            Open the live page ↗
          </a>
        </>
      ),
    },
    {
      id: "reminders",
      icon: "🔔",
      name: "Reminders",
      summary: `Events: ${d.scheduleCreateEvents ? SCHEDULE_EVENT_MODE_LABELS[d.scheduleEventsMode].toLowerCase() : "off"} · ${d.schedulePin ? "pinned" : "not pinned"}`,
      body: (
        <>
          <Switch on={d.scheduleCreateEvents} onChange={(v) => set({ scheduleCreateEvents: v })}>
            Make Discord events (members tap Interested for a reminder)
          </Switch>
          {d.scheduleCreateEvents && (
            <div>
              <span className={label}>Events at a time</span>
              <Chips value={d.scheduleEventsMode} options={SCHEDULE_EVENT_MODES} labels={SCHEDULE_EVENT_MODE_LABELS} onChange={(v) => set({ scheduleEventsMode: v })} />
            </div>
          )}
          <Switch on={d.schedulePin} onChange={(v) => set({ schedulePin: v })}>
            Pin the post
          </Switch>
        </>
      ),
    },
    {
      id: "advanced",
      icon: "⚙️",
      name: "Advanced",
      summary: d.schedulePostStyle === "calendar" ? "Calendar post (recommended)" : d.schedulePostStyle === "clean" ? "Day list post" : "Classic post",
      body: (
        <>
          <div>
            <span className={label}>Post style</span>
            <Chips
              value={d.schedulePostStyle}
              options={["calendar", "clean", "classic"] as const}
              labels={{ calendar: "📅 Calendar + words", clean: "✨ Day list", classic: "📋 Box per day" }}
              onChange={(v) => set({ schedulePostStyle: v })}
            />
            <p className={`${hint} mt-1.5`}>The calendar style uses Post words above. The other two list the days as text instead.</p>
          </div>
          {d.schedulePostStyle !== "calendar" && (
            <ModuleMessage
              guildId={guildId}
              title="Day list post look"
              description="The title and top text of the day list post. The days are added under it."
              ownerKey="streamExtras:schedulePost"
              savedEmbedId={data.config.scheduleEmbedId}
              onSavedEmbedChange={(id) => api.saveStreamExtras(guildId, { scheduleEmbedId: id }).then(() => onSaved())}
              seed={() => designFrom({ title: SCHEDULE_POST_DEFAULTS.title, description: SCHEDULE_POST_DEFAULTS.description, footer: SCHEDULE_POST_DEFAULTS.footer, color: SCHEDULE_POST_DEFAULTS.color })}
              tokens={[
                { token: "{when}", description: "Coming up" },
                { token: "{week}", description: "The dates, e.g. Mon, Nov 30 – Sun, Dec 6" },
                { token: "{count}", description: "How many streams, e.g. 4 streams" },
                { token: "{tips}", description: "The time zone and /schedule add tips" },
                { token: "{timezone}", description: "Your server's time zone" },
              ]}
              tokenValues={{ "{timezone}": d.scheduleTimezone, "{when}": "Coming up", "{week}": scheduleWeekLabel(d.scheduleTimezone, false), "{count}": `${data.slots.length} streams`, "{tips}": SCHEDULE_TIPS }}
            />
          )}
          <button
            type="button"
            className="justify-self-start rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-white/30"
            onClick={async () => {
              setMsg("Updating…");
              try {
                const r = await api.refreshStreamSchedule(guildId);
                setNote(r.note);
                setMsg("The post was updated.");
              } catch (e) {
                setMsg(e instanceof Error ? e.message : "Couldn't update it.");
              }
            }}
          >
            Update the post now
          </button>
        </>
      ),
    },
  ];

  // What's wrong, per step: the post's words are checked like Discord would.
  const titleCheck = checkDiscordText("title", look.title, { max: 100 });
  const textCheck = checkDiscordText("description", look.text || defaultText, { max: 2000, placeholders: true });
  const problems: Array<{ step: string; level: "warn" | "bad"; text: string }> = [];
  if (!d.scheduleChannelId) problems.push({ step: "where", level: "bad", text: "Pick a channel for the post." });
  for (const [c, name] of [
    [titleCheck, "Title"],
    [textCheck, "Text"],
  ] as const) {
    if (c.level !== "ok") problems.push({ step: "words", level: c.level, text: `${name}: ${c.notes[0] ?? c.head}` });
  }
  const bad = problems.filter((p) => p.level === "bad").length;
  const toneOf = (id: string): StepTone | undefined => (problems.some((p) => p.step === id && p.level === "bad") ? "bad" : problems.some((p) => p.step === id) ? "warn" : undefined);

  const main = sections.filter((s) => s.id !== "advanced");
  const advanced = sections.find((s) => s.id === "advanced")!;
  const steps: FlowStep[] = [
    ...main.map((s) => ({ id: s.id, icon: s.icon, name: s.name, what: WHAT[s.id], body: s.body, tone: toneOf(s.id) })),
    {
      id: "review",
      icon: "✅",
      name: "Review & save",
      what: WHAT.review,
      body: (
        <>
          {bad ? (
            <Verdict tone="bad" title="✕ This won't post yet." items={problems} onFix={(id) => setStep(main.findIndex((s) => s.id === id))} />
          ) : problems.length ? (
            <Verdict tone="warn" title={`⚠ This will post, but ${problems.length} thing${problems.length > 1 ? "s" : ""} will look off.`} items={problems} onFix={(id) => setStep(main.findIndex((s) => s.id === id))} />
          ) : (
            <Verdict tone="ok" title="✓ Everything will post to Discord correctly." items={[]} onFix={() => {}} />
          )}
          <div className="grid gap-1.5">
            {main.map((s, i) => (
              <button key={s.id} type="button" onClick={() => setStep(i)} className="flex items-center gap-3 rounded-lg border border-white/10 bg-base-950 px-3 py-2.5 text-left hover:border-white/25">
                <span className="text-lg">{s.icon}</span>
                <span className="flex-1 min-w-0">
                  <b className="block text-sm">
                    {i + 1}. {s.name}
                  </b>
                  <span className="block truncate text-xs text-slate-500">{s.summary}</span>
                </span>
                <span className="text-xs text-slate-500">Edit ›</span>
              </button>
            ))}
          </div>
          {dirty && (
            <button type="button" disabled={busy} onClick={() => setD(saved)} className="justify-self-start text-xs font-semibold text-slate-400 hover:text-rose-300">
              ↺ Discard my changes
            </button>
          )}
          <details className="rounded-lg border border-white/10 bg-base-950/60 px-3 py-2">
            <summary className="cursor-pointer text-sm font-semibold">⚙️ Advanced · {advanced.summary}</summary>
            <div className="grid gap-4 pt-3">{advanced.body}</div>
          </details>
        </>
      ),
    },
  ];

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,480px)] gap-4 items-start pb-4">
      <StepFlow
        steps={steps}
        step={step}
        setStep={setStep}
        status={
          bad
            ? { tone: "bad", text: `✕ Won't post: ${bad} to fix` }
            : busy
              ? { tone: "idle", text: "Saving…" }
              : dirty
                ? { tone: "dirty", text: problems.length ? `● Not saved · ⚠ ${problems.length}` : "● Not saved yet" }
                : { tone: problems.length ? "warn" : "idle", text: msg || (problems.length ? `⚠ ${problems.length} heads-up` : "✓ Everything is saved") }
        }
        finish={{ label: busy ? "Saving…" : "Save & update post", onClick: save, disabled: !dirty || busy || bad > 0, title: bad ? "Fix the red items first" : undefined }}
        onPreview={() => setSheet(true)}
      />

      <aside className="hidden xl:block sticky top-4">
        <Preview guildId={guildId} data={data} d={d} dirty={dirty} />
      </aside>

      <PreviewSheet open={sheet} onClose={() => setSheet(false)}>
        <Preview guildId={guildId} data={data} d={d} dirty={dirty} />
      </PreviewSheet>
    </div>
  );
}

const WHAT: Record<string, React.ReactNode> = {
  where: (
    <>
      <span>
        <b>What this does:</b> picks the Discord channel your schedule post lives in, and the time zone you plan your streams in.
      </span>
    </>
  ),
  words: (
    <>
      <span>
        <b>What this does:</b> the title and the short text at the top of the post, above the calendar picture.
      </span>
      <span>Use the buttons above each box for bold, headings, links, times and more. The line under each box turns green, yellow or red so you know it will post right.</span>
    </>
  ),
  look: (
    <span>
      <b>What this does:</b> how the calendar looks, both in the Discord picture and on the website, so they always match.
    </span>
  ),
  picture: (
    <span>
      <b>What this does:</b> the calendar picture in the Discord post. Spartacus draws it and redraws it every time the schedule changes.
    </span>
  ),
  buttons: (
    <>
      <span>
        <b>What this does:</b> the buttons members tap under the post.
      </span>
      <span>
        <b>Day buttons</b> show one button per stream day. <b>Dropdown</b> is a single &quot;Pick a day&quot; menu, tidier for busy months. Either one shows that day&apos;s streams privately, with <b>Remind me</b> and <b>Add to Google Calendar</b>.
      </span>
    </>
  ),
  web: (
    <span>
      <b>What this does:</b> the public calendar page the 🌐 button opens. Anyone can view it without logging in. It shows the whole month and lets people add your streams to Google, Apple or Outlook.
    </span>
  ),
  reminders: (
    <>
      <span>
        <b>What this does:</b> optional Discord events. Members tap <b>Interested</b> on an event and Discord reminds them when it starts.
      </span>
      <span>Only a few events are made at a time, so your Events list doesn&apos;t get crowded.</span>
    </>
  ),
  review: (
    <span>
      <b>Last step:</b> check everything. Tap any line to jump back and change it, then press <b>Save &amp; update post</b>. Nothing in Discord changes until you do.
    </span>
  ),
};

function Verdict({ tone, title, items, onFix }: { tone: "ok" | "warn" | "bad"; title: string; items: Array<{ step: string; text: string }>; onFix: (step: string) => void }) {
  const box = tone === "bad" ? "border-rose-500/40 bg-rose-500/10 text-rose-300" : tone === "warn" ? "border-amber-400/30 bg-amber-400/10 text-amber-300" : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300";
  return (
    <div className={`rounded-xl border p-3 grid gap-1.5 text-sm ${box}`}>
      <b>{title}</b>
      {items.map((x) => (
        <div key={x.text} className="flex items-center gap-2 text-xs">
          <span className="flex-1">{x.text}</span>
          <button type="button" onClick={() => onFix(x.step)} className="font-bold underline">
            Fix ›
          </button>
        </div>
      ))}
    </div>
  );
}

// The preview: the Discord post (with the real picture) or the real website page.
function Preview({ guildId, data, d, dirty }: { guildId: string; data: StreamScheduleData; d: Draft; dirty: boolean }) {
  const [tab, setTab] = useState<"discord" | "web">("discord");
  const [img, setImg] = useState<string | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const look = d.scheduleLook;
  const tz = d.scheduleTimezone;

  // The real calendar picture, redrawn a moment after the look changes.
  const picKey = JSON.stringify([look, d.scheduleCalendarLook, d.scheduleCalendarLayout]);
  useEffect(() => {
    if (!d.scheduleCalendar) return setImg(null);
    let url: string | null = null;
    const t = setTimeout(() => {
      api
        .previewSchedulePicture(guildId, { look, theme: d.scheduleCalendarLook, layout: d.scheduleCalendarLayout })
        .then((b) => {
          url = URL.createObjectURL(b);
          setImg(url);
          setErr(null);
        })
        .catch((e: Error) => setErr(e.message));
    }, 600);
    return () => {
      clearTimeout(t);
      if (url) URL.revokeObjectURL(url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId, picKey, d.scheduleCalendar]);

  // The real website page, only when that tab is open.
  const pageKey = JSON.stringify([look, d.scheduleCalendarLook]);
  useEffect(() => {
    if (tab !== "web") return;
    const t = setTimeout(() => {
      api
        .previewSchedulePage(guildId, { look, theme: d.scheduleCalendarLook })
        .then(setHtml)
        .catch((e: Error) => setErr(e.message));
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId, pageKey, tab]);

  // The post's words, filled in like the bot does.
  const zone = useMemo(() => {
    try {
      return new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "long" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? tz;
    } catch {
      return tz;
    }
  }, [tz]);
  const today = todayIn(tz);
  const days = d.scheduleCalendarLayout === "month" ? 35 : d.scheduleCalendarLayout === "two" ? 14 : 7;
  const occ = useMemo(() => scheduleOccurrences(data.slots, tz, today, Math.max(14, days)), [data.slots, tz, today, days]);
  const nice = (x: string, o: Intl.DateTimeFormatOptions) => new Date(`${x}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...o });
  const text = fillScheduleText(look.text || defaultScheduleText({ layout: d.scheduleCalendarLayout, picker: d.scheduleDayPicker, websiteButton: d.scheduleAddButton }), {
    timezone: zone,
    range: `${nice(today, { month: "short", day: "numeric" })} – ${nice(addDaysIso(today, days - 1), { month: "short", day: "numeric" })}`,
    count: occ.filter((o) => o.date < addDaysIso(today, days)).length,
  });
  const streamDays = [...new Set(occ.map((o) => o.date))].slice(0, 15);
  const calendarPost = d.schedulePostStyle === "calendar" && d.scheduleCalendar;
  const picture = img && <img src={img} alt="The calendar picture" className="w-full rounded-md" />;

  return (
    <div className="rounded-xl border border-white/10 bg-base-900/60 p-3 grid gap-3">
      <div className="flex gap-1 rounded-lg bg-base-950 p-1" role="group" aria-label="Preview">
        {(
          [
            ["discord", "Discord post"],
            ["web", "Website"],
          ] as const
        ).map(([k, n]) => (
          <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={`flex-1 rounded-md py-1.5 text-sm font-semibold ${tab === k ? "bg-base-800 text-white" : "text-slate-500"}`}>
            {n}
          </button>
        ))}
      </div>
      <p className={`text-center text-xs ${dirty ? "text-amber-300" : "text-slate-500"}`}>{dirty ? "Preview of your unsaved changes" : "This is what's live now"}</p>
      {err && <p className="text-xs text-rose-300">{err}</p>}

      {tab === "discord" ? (
        <div className="rounded-xl bg-[#313338] p-3 text-[#dbdee1]">
          <div className="flex gap-2.5">
            <span className="w-9 h-9 rounded-full bg-gradient-to-br from-slate-400 to-slate-700 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                <b className="text-[#3ba55d]">Spartacus</b> <span className="rounded bg-[#5865f2] px-1 text-[10px] font-bold text-white">APP</span>
              </p>
              {d.scheduleCalendarPlace === "attached" && calendarPost && <div className="mt-1.5">{picture}</div>}
              <div className="mt-1.5 rounded border-l-4 bg-[#2b2d31] p-3 grid gap-2" style={{ borderLeftColor: look.side }}>
                <DiscordMarkdown inline as="p" guildId={guildId} className="font-bold text-white" text={calendarPost ? look.title || SCHEDULE_DEFAULT_TITLE : "📅 Coming up"} />
                {calendarPost ? <DiscordMarkdown text={text} guildId={guildId} className="text-[14px] leading-snug" /> : <p className="text-xs text-[#949ba4]">The day list post shows each day&apos;s streams here.</p>}
                {d.scheduleCalendarPlace !== "attached" && d.scheduleCalendar && picture}
              </div>
              {d.scheduleDayPicker === "buttons" && streamDays.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {streamDays.map((x) => (
                    <span key={x} className="rounded bg-[#4e5058] px-3 py-1.5 text-[13px] font-semibold text-white">
                      {nice(x, { weekday: "short" })} {Number(x.slice(8))}
                    </span>
                  ))}
                </div>
              )}
              {d.scheduleDayPicker === "dropdown" && streamDays.length > 0 && (
                <div className="mt-2 flex max-w-sm justify-between rounded border border-black/30 bg-[#1e1f22] px-3 py-2 text-sm text-[#949ba4]">
                  Pick a day… <span>▾</span>
                </div>
              )}
              {d.scheduleAddButton && (
                <div className="mt-2">
                  <span className="inline-block rounded bg-[#4e5058] px-3 py-1.5 text-[13px] font-semibold text-white">🌐 Open full calendar ↗</span>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : html ? (
        <iframe title="Website preview" srcDoc={html} sandbox="allow-scripts allow-popups" className="w-full h-[640px] rounded-lg border border-white/10 bg-black" />
      ) : (
        <p className={hint}>Loading the website preview…</p>
      )}
    </div>
  );
}

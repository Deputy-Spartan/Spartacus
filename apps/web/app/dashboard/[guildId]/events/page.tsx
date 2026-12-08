"use client";

import { DiscordUser } from "../../../../components/ui/DiscordUser";
import { DiscordEnhance } from "../../../../components/ui/DiscordTextBox";
import { useEffect, useState } from "react";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { PanelHeader } from "../../../../components/ui/PanelHeader";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { ModuleMessage, designFrom, type ModuleButton } from "../../../../components/embedCreator/ModuleMessage";
import { EmojiPicker } from "../../../../components/ui/EmojiPicker";
import { MAX_RSVP_OPTIONS, parseEventCode, type RsvpOption, type RsvpOptionColor } from "@spartacus/shared";
import { StickyPreview } from "../../../../components/ui/StickyPreview";
import { ButtonsEditor } from "../../../../components/ui/ButtonsEditor";
import { EmbedExtraFields } from "../../../../components/ui/EmbedExtraFields";
import { useConfirm, usePrompt } from "../../../../components/ui/ConfirmDialog";
import { Required } from "../../../../components/ui/Required";
import { DateTimeZoneField } from "../../../../components/ui/DateTimeZoneField";
import { FormError } from "../../../../components/ui/FormError";
import {
  api,
  type EventInput,
  type EventRow,
  type EventSettingsRow,
  type EventTemplateInput,
  type EventTemplateRow,
  type SavedEmbedInput,
  type SavedEmbedRow,
  type RsvpRole,
} from "../../../../lib/api";
import type { EmbedExtra } from "../../../../lib/embedExtra";

type View = "root" | "create" | "embed" | "calendar" | "current" | "past" | "scheduled" | "attendance" | "templates" | "settings";

const ROLE_ICONS: Record<string, string> = {
  TANK: "🛡️",
  DPS: "⚔️",
  HEALER: "✨",
  ATTENDING: "✅",
  ABSENT: "❌",
  TENTATIVE: "❔",
};

const MENU: Array<{ view: View; label: string; icon: string; color: string }> = [
  { view: "create", label: "Create Event", icon: "📋", color: "#818cf8" },
  { view: "embed", label: "Create Embed", icon: "🧩", color: "#f472b6" },
  { view: "calendar", label: "Calendar", icon: "📅", color: "#fbbf24" },
  { view: "current", label: "Current Events", icon: "✅", color: "#34d399" },
  { view: "past", label: "Past Events", icon: "🗓️", color: "#f87171" },
  { view: "scheduled", label: "Scheduled Events", icon: "⏱️", color: "#2dd4bf" },
  { view: "attendance", label: "Attendance", icon: "▦", color: "#a78bfa" },
  { view: "templates", label: "Custom Templates", icon: "📄", color: "#c084fc" },
  { view: "settings", label: "Server Settings", icon: "⚙️", color: "#94a3b8" },
];

const ALL_ROLES: RsvpRole[] = ["TANK", "DPS", "HEALER", "ATTENDING", "ABSENT"];

const EMPTY_EVENT: EventInput = {
  title: "",
  description: "",
  channelId: "",
  startTime: "",
  reminderMinutesBefore: 15,
  embedEnabled: true,
  embedColor: "#00E5FF",
  buttons: [],
  enabledRoles: [...ALL_ROLES],
  rsvpOptions: [],
  embedExtra: {},
};

// Same colors as Discord's button styles.
const OPTION_COLORS: Array<{ value: RsvpOptionColor; label: string; swatch: string; style: ModuleButton["style"] }> = [
  { value: "blue", label: "Blue", swatch: "#5865f2", style: "primary" },
  { value: "grey", label: "Grey", swatch: "#4e5058", style: "secondary" },
  { value: "green", label: "Green", swatch: "#248046", style: "success" },
  { value: "red", label: "Red", swatch: "#da373c", style: "danger" },
];

const STARTER_OPTIONS: RsvpOption[] = [
  { key: "going", emoji: "✅", label: "Going", color: "green", going: true },
  { key: "maybe", emoji: "❔", label: "Maybe", color: "grey", going: true },
  { key: "out", emoji: "❌", label: "Out", color: "grey", going: false },
];

function newOptionKey(existing: RsvpOption[]) {
  let key = "";
  do key = `o${Math.random().toString(36).slice(2, 8)}`;
  while (existing.some((o) => o.key === key));
  return key;
}

// The emoji shown for a sign-up in the event list / attendance table.
function signupIcon(event: EventRow, s: { role: string; choice?: string | null }) {
  if (s.choice) return event.rsvpOptions?.find((o) => o.key === s.choice)?.emoji || "•";
  return ROLE_ICONS[s.role] ?? s.role;
}

function RsvpOptionsEditor({ guildId, options, onChange }: { guildId: string; options: RsvpOption[]; onChange: (next: RsvpOption[]) => void }) {
  const set = (i: number, patch: Partial<RsvpOption>) => onChange(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const move = (i: number, by: number) => {
    const next = [...options];
    const [item] = next.splice(i, 1);
    next.splice(i + by, 0, item);
    onChange(next);
  };
  return (
    <div className="space-y-2">
      {options.map((o, i) => (
        <div key={o.key} className="rounded-lg bg-base-950 border border-white/10 p-2.5">
          <div className="flex items-center gap-2">
            <div className="w-24 shrink-0">
              <EmojiPicker guildId={guildId} popover value={o.emoji} onChange={(emoji) => set(i, { emoji })} placeholder="Emoji" />
            </div>
            <input
              className="flex-1 min-w-0 bg-base-900 border border-white/10 rounded-lg p-2 text-sm"
              value={o.label}
              maxLength={60}
              placeholder="Button name"
              onChange={(e) => set(i, { label: e.target.value })}
            />
            <button type="button" onClick={() => onChange(options.filter((_, j) => j !== i))} className="text-slate-500 hover:text-rose-400 text-sm px-1" aria-label="Remove button">
              ✕
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-2">
            <div className="flex items-center gap-1.5">
              {OPTION_COLORS.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  title={c.label}
                  aria-label={`${c.label} button`}
                  aria-pressed={o.color === c.value}
                  onClick={() => set(i, { color: c.value })}
                  className={`w-6 h-6 rounded-md border-2 ${o.color === c.value ? "border-white" : "border-transparent opacity-60 hover:opacity-100"}`}
                  style={{ background: c.swatch }}
                />
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-400">
              <ToggleSwitch size="sm" enabled={o.going} onChange={(going) => set(i, { going })} label="Counts as coming" />
              Counts as coming (gets the reminder)
            </label>
            <div className="flex items-center gap-1 ml-auto">
              <button type="button" disabled={i === 0} onClick={() => move(i, -1)} className="text-slate-500 hover:text-neon-blue disabled:opacity-30 text-xs px-1" aria-label="Move up">
                ↑
              </button>
              <button type="button" disabled={i === options.length - 1} onClick={() => move(i, 1)} className="text-slate-500 hover:text-neon-blue disabled:opacity-30 text-xs px-1" aria-label="Move down">
                ↓
              </button>
            </div>
          </div>
        </div>
      ))}
      {options.length < MAX_RSVP_OPTIONS ? (
        <button
          type="button"
          onClick={() => onChange([...options, { key: newOptionKey(options), emoji: "", label: "", color: "grey", going: true }])}
          className="neon-button-sm"
        >
          + Add button
        </button>
      ) : (
        <p className="text-xs text-slate-500">That's the most Discord allows here ({MAX_RSVP_OPTIONS}).</p>
      )}
    </div>
  );
}

function PasteEventCode({ onLoad }: { onLoad: (text: string) => boolean }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="mb-4 pb-4 border-b border-white/5">
      <button type="button" onClick={() => setOpen(!open)} className="text-xs font-semibold text-neon-blue hover:underline">
        {open ? "▾" : "▸"} Paste event code
      </button>
      {open && (
        <div className="mt-2">
          <p className="text-xs text-slate-600 mb-2">Got event code (from Claude or a copied event)? Paste it here to fill in everything below. You can still change anything after.</p>
          <textarea
            className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-xs font-mono min-h-20 mb-2"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder='{"title": "…", "description": "…", "rsvpOptions": […]}'
          />
          <button
            type="button"
            className="neon-button-sm"
            onClick={() => {
              const ok = onLoad(text);
              setNote(ok ? { ok, text: "Filled in. Check it over, pick a channel, then press Create Event." } : { ok, text: "That code didn't work. Copy it again and paste the whole thing." });
              if (ok) setText("");
            }}
          >
            Fill in event
          </button>
          {note && <p className={`text-xs mt-2 ${note.ok ? "text-emerald-400" : "text-rose-400"}`}>{note.text}</p>}
        </div>
      )}
    </div>
  );
}

export default function EventsPage({ params }: { params: { guildId: string } }) {
  const confirm = useConfirm();
  const [view, setView] = useState<View>("root");
  const [events, setEvents] = useState<EventRow[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<EventInput>(EMPTY_EVENT);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<EventTemplateRow[]>([]);
  const [embedToLoad, setEmbedToLoad] = useState<SavedEmbedRow | undefined>(undefined);
  const [reposting, setReposting] = useState<EventRow | null>(null);
  // Names a new event's own embed until it's created.
  const [formKey, setFormKey] = useState(() => `new-${Date.now().toString(36)}`);

  function refreshEvents() {
    api.getEvents(params.guildId).then(setEvents);
  }
  useEffect(refreshEvents, [params.guildId]);
  useEffect(() => {
    api.getEventTemplates(params.guildId).then(setTemplates);
  }, [params.guildId]);

  function goCreate() {
    setEditingId(null);
    setForm(EMPTY_EVENT);
    setFormKey(`new-${Date.now().toString(36)}`);
    setError(null);
    setView("create");
  }

  function goEdit(event: EventRow) {
    setEditingId(event.id);
    setForm({
      title: event.title,
      description: event.description ?? "",
      channelId: event.channelId,
      startTime: event.startTime,
      reminderMinutesBefore: event.reminderMinutesBefore,
      embedEnabled: event.embedEnabled,
      embedColor: event.embedColor ?? "#00E5FF",
      buttons: event.buttons,
      enabledRoles: event.enabledRoles,
      rsvpOptions: event.rsvpOptions ?? [],
      embedExtra: event.embedExtra ?? {},
      savedEmbedId: event.savedEmbedId ?? null,
    });
    setError(null);
    setView("create");
  }

  // Fills the whole form from pasted event code. Keeps the same post design
  // (it fills in {title}/{description} itself) so no leftover "Event post"
  // copies pile up in the library; the color only applies to a new design.
  function loadEventCode(text: string): boolean {
    const code = parseEventCode(text);
    if (!code) return false;
    setForm((prev) => ({
      ...prev,
      title: code.title,
      description: code.description,
      startTime: code.startTime ?? prev.startTime,
      reminderMinutesBefore: code.reminderMinutesBefore ?? prev.reminderMinutesBefore,
      embedEnabled: true,
      embedColor: code.embedColor ?? prev.embedColor,
      rsvpOptions: code.rsvpOptions,
    }));
    return true;
  }

  async function saveEvent() {
    if (!form.title || !form.channelId || !form.startTime) {
      setError("Enter a title, select a channel, and set a start time before saving.");
      return;
    }
    if (form.rsvpOptions.some((o) => !o.label.trim())) {
      setError("Give every RSVP button a name (or remove the empty one).");
      return;
    }
    setError(null);
    setSaving(true);
    if (editingId) {
      await api.updateEvent(params.guildId, editingId, form);
    } else {
      await api.createEvent(params.guildId, form);
    }
    setSaving(false);
    setView("root");
    refreshEvents();
  }

  // Posts a past event again: same everything, new date/time from the pop-up.
  async function repostEvent(event: EventRow, startTime: string) {
    await api.createEvent(params.guildId, {
      title: event.title,
      description: event.description ?? "",
      channelId: event.channelId,
      startTime,
      reminderMinutesBefore: event.reminderMinutesBefore,
      embedEnabled: event.embedEnabled,
      embedColor: event.embedColor ?? "#00E5FF",
      buttons: event.buttons,
      enabledRoles: event.enabledRoles,
      rsvpOptions: event.rsvpOptions ?? [],
      embedExtra: event.embedExtra ?? {},
      savedEmbedId: event.savedEmbedId ?? null,
    });
    setReposting(null);
    refreshEvents();
  }

  async function removeEvent(id: string) {
    if (!(await confirm("Delete this event? RSVPs will be lost."))) return;
    await api.deleteEvent(params.guildId, id);
    refreshEvents();
  }

  function applyTemplate(t: EventTemplateRow) {
    setForm((prev) => ({
      ...prev,
      title: t.title,
      description: t.description ?? "",
      reminderMinutesBefore: t.reminderMinutesBefore,
      embedEnabled: t.embedEnabled,
      embedColor: t.embedColor ?? "#00E5FF",
      buttons: t.buttons,
      enabledRoles: t.enabledRoles,
      embedExtra: t.embedExtra ?? {},
    }));
  }

  const now = Date.now();
  const current = events.filter((e) => new Date(e.startTime).getTime() >= now);
  const past = events.filter((e) => new Date(e.startTime).getTime() < now);

  return (
    <div>
      <ModuleHeader
        guildId={params.guildId}
        moduleKey="EVENTS"
        title="Event Scheduler"
        description="Create a raid, stream, or meeting — signups sync live in Discord."
      />

      {view === "root" && (
        <NeonCard>
          <div className="divide-y divide-white/5">
            {MENU.map((item) => (
              <button
                key={item.view}
                onClick={() => setView(item.view)}
                className="w-full flex items-center gap-3 py-3 px-1 text-left hover:bg-base-800/40 transition-colors first:pt-1 last:pb-1"
                style={{ borderLeft: `3px solid ${item.color}` }}
              >
                <span className="pl-3 text-lg w-6 text-center" style={{ color: item.color }}>
                  {item.icon}
                </span>
                <span className="text-sm text-slate-200 font-medium">{item.label}</span>
              </button>
            ))}
          </div>
        </NeonCard>
      )}

      {view === "create" && (
        <div>
          <PanelHeader title={editingId ? "Edit Event" : "Create Event"} onBack={() => setView("root")} />
          <div>
            <NeonCard className="max-w-3xl mb-6">
              {!editingId && templates.length > 0 && (
                <div className="mb-4">
                  <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Load Template</label>
                  <select
                    className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                    defaultValue=""
                    onChange={(e) => {
                      const t = templates.find((t) => t.id === e.target.value);
                      if (t) applyTemplate(t);
                    }}
                  >
                    <option value="">Select a template…</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {!editingId && <PasteEventCode onLoad={loadEventCode} />}

              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
                Title
                <Required />
              </label>
              <input
                className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
              />

              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Description</label>
              <DiscordEnhance kind="description">
              <textarea
                className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4 min-h-16"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
              </DiscordEnhance>

              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
                Channel
                <Required />
              </label>
              <ChannelSelect
                guildId={params.guildId}
                value={form.channelId || null}
                onChange={(channelId) => setForm({ ...form, channelId })}
                placeholder="Select a channel…"
              />
              {editingId && <p className="text-xs text-slate-500 -mt-2 mb-4">Pick a new channel to move the post there. Everyone who signed up stays signed up.</p>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
                <div>
                  <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
                    Start Time
                    <Required />
                  </label>
                  <DateTimeZoneField value={form.startTime} onChange={(startTime) => setForm({ ...form, startTime })} />
                </div>
                <div>
                  <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Reminder (min before)</label>
                  <input
                    type="number"
                    className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                    value={form.reminderMinutesBefore}
                    onChange={(e) => setForm({ ...form, reminderMinutesBefore: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="mb-4 pb-4 border-b border-white/5">
                <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">RSVP Buttons</label>
                <label className="flex items-center gap-2 text-sm text-slate-300 mb-3">
                  <ToggleSwitch
                    enabled={form.rsvpOptions.length > 0}
                    onChange={(on) => setForm({ ...form, rsvpOptions: on ? STARTER_OPTIONS.map((o) => ({ ...o })) : [] })}
                    label="Make my own RSVP buttons"
                  />
                  Make my own RSVP buttons
                </label>
                {form.rsvpOptions.length > 0 ? (
                  <>
                    <p className="text-xs text-slate-600 mb-2">
                      Up to {MAX_RSVP_OPTIONS} buttons, 5 per row. Each one gets its own sign-up list on the post.
                    </p>
                    <RsvpOptionsEditor guildId={params.guildId} options={form.rsvpOptions} onChange={(rsvpOptions) => setForm({ ...form, rsvpOptions })} />
                  </>
                ) : (
                  <>
                <p className="text-xs text-slate-600 mb-2">
                  Toggle which RSVP buttons appear on the event — a disabled role also drops its stat field from the embed.
                </p>
                <div className="flex flex-wrap gap-2">
                  {ALL_ROLES.map((role) => {
                    const enabled = form.enabledRoles.includes(role);
                    return (
                      <button
                        key={role}
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            enabledRoles: enabled ? form.enabledRoles.filter((r) => r !== role) : [...form.enabledRoles, role],
                          })
                        }
                        className={[
                          "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs border transition-colors",
                          enabled
                            ? "bg-base-800 text-neon-blue font-medium border-neon-blue/40 shadow-glow-blue"
                            : "bg-base-800 text-slate-500 border-white/10 hover:text-slate-300",
                        ].join(" ")}
                      >
                        {ROLE_ICONS[role]} {role.charAt(0) + role.slice(1).toLowerCase()}
                      </button>
                    );
                  })}
                </div>
                  </>
                )}
              </div>


              <div className="mb-4">
                <ButtonsEditor guildId={params.guildId} buttons={form.buttons} onChange={(next) => setForm({ ...form, buttons: next })} />
              </div>

            </NeonCard>

            <ModuleMessage
              key={editingId ?? formKey}
              guildId={params.guildId}
              title="Event post"
              description="Posted in the channel. The sign-up lists are added to the first embed, and the RSVP buttons go under it."
              ownerKey={`event:${editingId ?? formKey}`}
              savedEmbedId={form.savedEmbedId ?? null}
              onSavedEmbedChange={(id) => setForm((f) => ({ ...f, savedEmbedId: id }))}
              seed={() =>
                form.embedEnabled
                  ? designFrom({ title: "⚔️ {title}", description: "{description}", color: form.embedColor, footer: "Spartacus Event Coordination", extra: form.embedExtra })
                  : designFrom({ content: "**{title}**\n{description}\n🕒 {start}" })
              }
              tokens={[
                { token: "{title}", description: "The event's title" },
                { token: "{description}", description: "The event's description" },
                { token: "{start}", description: "When it starts (date and time)" },
                { token: "{starts_in}", description: "When it starts, as a countdown" },
              ]}
              tokenValues={{
                "{title}": form.title || "Event title",
                "{description}": form.description || "No description provided.",
                "{start}": form.startTime ? new Date(form.startTime).toLocaleString() : "Saturday 8:00 PM",
                "{starts_in}": "in 2 days",
              }}
              moduleButtons={
                form.rsvpOptions.length > 0
                  ? form.rsvpOptions.map((o) => ({ label: o.label || "Button", emoji: o.emoji || null, style: OPTION_COLORS.find((c) => c.value === o.color)?.style }))
                  : form.enabledRoles.map((r) => r.charAt(0) + r.slice(1).toLowerCase())
              }
              reservedRows={
                (form.rsvpOptions.length > 0 ? Math.ceil(form.rsvpOptions.length / 5) : form.enabledRoles.length > 0 ? 1 : 0) + (form.buttons.length > 0 ? 1 : 0)
              }
            />
            {/* Always in plain view (not tucked inside the post designer's
                last step), so it's easy to find on a phone. */}
            <NeonCard className="max-w-3xl">
              <button onClick={saveEvent} disabled={saving} className="neon-button w-full sm:w-auto">
                {saving ? "Saving…" : editingId ? "Save Changes" : "Create Event"}
              </button>
              <p className="text-xs text-slate-500 mt-2">
                {editingId ? "Updates the post in Discord." : "Posts the event in the channel you picked, within about 15 seconds."}
              </p>
              <FormError message={error} />
            </NeonCard>
          </div>
        </div>
      )}

      {view === "embed" && (
        <CreateEmbedView
          key={embedToLoad?.id ?? "new"}
          guildId={params.guildId}
          initial={embedToLoad}
          onBack={() => {
            setEmbedToLoad(undefined);
            setView("root");
          }}
        />
      )}

      {view === "calendar" && <CalendarView events={events} onBack={() => setView("root")} onSelect={goEdit} />}

      {(view === "current" || view === "scheduled") && (
        <div>
          <PanelHeader title={view === "current" ? "Current Events" : "Scheduled Events"} onBack={() => setView("root")} />
          <NeonCard>
            <div className="flex justify-end mb-3">
              <button onClick={goCreate} className="neon-button-sm">
                + New Event
              </button>
            </div>
            <EventList
              events={view === "scheduled" ? current.filter((e) => e.status === "SCHEDULED") : current}
              onEdit={goEdit}
              onDelete={removeEvent}
              empty="no events found"
            />
          </NeonCard>
        </div>
      )}

      {view === "past" && (
        <div>
          <PanelHeader title="Past Events" onBack={() => setView("root")} />
          <NeonCard>
            <EventList events={past} onEdit={goEdit} onDelete={removeEvent} onRepost={setReposting} empty="no events found" dim />
          </NeonCard>
        </div>
      )}

      {reposting && (
        <RepostDialog
          event={reposting}
          onCancel={() => setReposting(null)}
          onRepost={(startTime) => repostEvent(reposting, startTime)}
          onChangeMore={(startTime) => {
            goEdit({ ...reposting, startTime });
            setEditingId(null);
            setFormKey(`new-${Date.now().toString(36)}`);
            setReposting(null);
          }}
        />
      )}

      {view === "attendance" && <AttendanceView events={events} onBack={() => setView("root")} />}

      {view === "templates" && (
        <TemplatesView
          guildId={params.guildId}
          templates={templates}
          onRefresh={() => api.getEventTemplates(params.guildId).then(setTemplates)}
          onBack={() => setView("root")}
          onUseTemplate={(t) => {
            setEditingId(null);
            setForm({ ...EMPTY_EVENT });
            applyTemplate(t);
            setView("create");
          }}
          onUseSavedEmbed={(e) => {
            setEmbedToLoad(e);
            setView("embed");
          }}
        />
      )}

      {view === "settings" && <SettingsView guildId={params.guildId} onBack={() => setView("root")} />}
    </div>
  );
}

// Same day and time as the old event, moved forward a week at a time until
// it's in the future — a good guess for weekly raids/streams.
function nextSameSlot(startTime: string): string {
  const week = 7 * 24 * 60 * 60 * 1000;
  let t = new Date(startTime).getTime();
  const now = Date.now();
  if (Number.isNaN(t)) return "";
  if (t <= now) t += Math.ceil((now - t) / week) * week;
  return new Date(t).toISOString();
}

function RepostDialog({
  event,
  onCancel,
  onRepost,
  onChangeMore,
}: {
  event: EventRow;
  onCancel: () => void;
  onRepost: (startTime: string) => Promise<void>;
  onChangeMore: (startTime: string) => void;
}) {
  const [startTime, setStartTime] = useState(() => nextSameSlot(event.startTime));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go() {
    if (!startTime) return setError("Pick a date and time.");
    if (new Date(startTime).getTime() <= Date.now()) return setError("Pick a time that hasn't happened yet.");
    setError(null);
    setBusy(true);
    try {
      await onRepost(startTime);
    } catch {
      setError("Couldn't repost. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="dialog" aria-label="Repost event" onClick={onCancel}>
      <div className="w-full max-w-md rounded-xl bg-base-900 border border-white/10 p-5" onClick={(e) => e.stopPropagation()}>
        <p className="font-semibold mb-1">Repost event</p>
        <p className="text-sm text-slate-400 mb-4 truncate">⚔️ {event.title}</p>
        <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">New date and time</label>
        <DateTimeZoneField value={startTime} onChange={setStartTime} />
        <p className="text-xs text-slate-500 mt-2">Posts in the same channel with the same look and buttons. Sign-ups start fresh.</p>
        <FormError message={error} />
        <div className="flex flex-wrap items-center gap-3 mt-4">
          <button onClick={go} disabled={busy} className="neon-button">
            {busy ? "Posting…" : "Repost"}
          </button>
          <button onClick={() => onChangeMore(startTime)} disabled={busy} className="text-sm text-slate-400 hover:text-neon-blue">
            Change more first
          </button>
          <button onClick={onCancel} disabled={busy} className="text-sm text-slate-500 hover:text-slate-300 ml-auto">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function EventList({
  events,
  onEdit,
  onDelete,
  onRepost,
  empty,
  dim,
}: {
  events: EventRow[];
  onEdit: (e: EventRow) => void;
  onDelete: (id: string) => void;
  onRepost?: (e: EventRow) => void;
  empty: string;
  dim?: boolean;
}) {
  if (events.length === 0) return <p className="text-sm text-slate-500 py-4 text-center">{empty}</p>;
  return (
    <div className={`space-y-3 ${dim ? "opacity-60" : ""}`}>
      {events.map((event) => {
        const counts = event.signups.reduce<Record<string, number>>((acc, s) => {
          const icon = signupIcon(event, s);
          acc[icon] = (acc[icon] ?? 0) + 1;
          return acc;
        }, {});
        return (
          <div key={event.id} className="rounded-lg p-3 bg-base-950 border-l-2 border-neon-blue">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">⚔️ {event.title}</p>
                <p className="text-xs text-slate-500 mt-1">{new Date(event.startTime).toLocaleString()}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onRepost && (
                  <button onClick={() => onRepost(event)} className="text-neon-blue hover:text-white text-xs font-medium">
                    Repost
                  </button>
                )}
                <button onClick={() => onEdit(event)} className="text-slate-500 hover:text-neon-blue text-xs">
                  Edit
                </button>
                <button onClick={() => onDelete(event.id)} className="text-slate-500 hover:text-rose-400 text-xs">
                  Remove
                </button>
              </div>
            </div>
            <div className="flex gap-3 mt-2 text-xs text-slate-400">
              {Object.entries(counts).map(([icon, count]) => (
                <span key={icon}>
                  {icon.startsWith("<") ? "•" : icon} {count}
                </span>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CalendarView({ events, onBack, onSelect }: { events: EventRow[]; onBack: () => void; onSelect: (e: EventRow) => void }) {
  const [cursor, setCursor] = useState(() => new Date());
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstDay = new Date(year, month, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = [...Array(startWeekday).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);

  const eventsByDay = new Map<number, EventRow[]>();
  for (const e of events) {
    const d = new Date(e.startTime);
    if (d.getFullYear() === year && d.getMonth() === month) {
      const list = eventsByDay.get(d.getDate()) ?? [];
      list.push(e);
      eventsByDay.set(d.getDate(), list);
    }
  }

  const today = new Date();
  const isCurrentMonth = today.getFullYear() === year && today.getMonth() === month;

  return (
    <div>
      <PanelHeader
        title={`${cursor.toLocaleString(undefined, { month: "long" })} ${year}`}
        onBack={onBack}
      />
      <NeonCard>
        <div className="flex justify-between items-center mb-4">
          <button
            onClick={() => setCursor(new Date(year, month - 1, 1))}
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-white/10 bg-base-950 text-slate-400 hover:text-neon-blue hover:border-neon-blue/40 transition-colors"
          >
            ←
          </button>
          <button
            onClick={() => setCursor(new Date())}
            className="text-xs text-slate-500 hover:text-neon-blue uppercase tracking-wide"
          >
            Today
          </button>
          <button
            onClick={() => setCursor(new Date(year, month + 1, 1))}
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-white/10 bg-base-950 text-slate-400 hover:text-neon-blue hover:border-neon-blue/40 transition-colors"
          >
            →
          </button>
        </div>
        <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] uppercase tracking-wide text-slate-500 mb-2">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
            <div key={d}>{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1.5">
          {cells.map((day, i) => {
            const isToday = isCurrentMonth && day === today.getDate();
            const hasEvents = day !== null && (eventsByDay.get(day)?.length ?? 0) > 0;
            return (
              <div
                key={i}
                className={[
                  "min-h-16 rounded-lg p-1.5 transition-colors",
                  day === null ? "bg-transparent" : "bg-base-950 border",
                  isToday ? "border-neon-blue shadow-glow-blue" : hasEvents ? "border-neon-blue/30" : "border-white/5",
                ].join(" ")}
              >
                {day && (
                  <>
                    <p className={`text-[10px] ${isToday ? "text-neon-blue font-bold" : "text-slate-500"}`}>{day}</p>
                    {(eventsByDay.get(day) ?? []).map((e) => (
                      <button
                        key={e.id}
                        onClick={() => onSelect(e)}
                        className="block w-full text-left text-[10px] bg-neon-gradient text-base-950 font-medium rounded px-1.5 py-0.5 mt-1 truncate shadow-glow-blue hover:shadow-glow-blue-lg transition-shadow"
                      >
                        {e.title}
                      </button>
                    ))}
                  </>
                )}
              </div>
            );
          })}
        </div>
      </NeonCard>
    </div>
  );
}

function AttendanceView({ events, onBack }: { events: EventRow[]; onBack: () => void }) {
  const past = [...events]
    .filter((e) => new Date(e.startTime).getTime() < Date.now())
    .sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime())
    .slice(0, 20);

  const userIds = Array.from(new Set(past.flatMap((e) => e.signups.map((s) => s.userId))));

  return (
    <div>
      <PanelHeader title="Attendance" onBack={onBack} />
      <NeonCard>
        {past.length === 0 || userIds.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">No attendance data yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="text-xs w-full">
              <thead>
                <tr>
                  <th className="text-left text-slate-500 font-medium p-2 sticky left-0 bg-base-900">Member</th>
                  {past.map((e) => (
                    <th key={e.id} className="text-slate-500 font-medium p-2 whitespace-nowrap">
                      {e.title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {userIds.map((userId) => (
                  <tr key={userId} className="border-t border-white/5">
                    <td className="p-2 sticky left-0 bg-base-900 text-slate-300"><DiscordUser userId={userId} size="xs" /></td>
                    {past.map((e) => {
                      const signup = e.signups.find((s) => s.userId === userId);
                      return (
                        <td key={e.id} className="p-2 text-center">
                          {signup ? (signupIcon(e, signup).startsWith("<") ? "•" : signupIcon(e, signup)) : "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </NeonCard>
    </div>
  );
}

const EMPTY_TEMPLATE: EventTemplateInput = {
  name: "",
  title: "",
  description: "",
  reminderMinutesBefore: 15,
  embedEnabled: true,
  embedColor: "#00E5FF",
  buttons: [],
  enabledRoles: [...ALL_ROLES],
  embedExtra: {},
};

function TemplatesView({
  guildId,
  templates,
  onRefresh,
  onBack,
  onUseTemplate,
  onUseSavedEmbed,
}: {
  guildId: string;
  templates: EventTemplateRow[];
  onRefresh: () => void;
  onBack: () => void;
  onUseTemplate: (t: EventTemplateRow) => void;
  onUseSavedEmbed: (e: SavedEmbedRow) => void;
}) {
  const confirm = useConfirm();
  const [form, setForm] = useState<EventTemplateInput>(EMPTY_TEMPLATE);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedEmbeds, setSavedEmbeds] = useState<SavedEmbedRow[]>([]);

  useEffect(() => {
    api.getSavedEmbeds(guildId).then(setSavedEmbeds);
  }, [guildId]);

  async function save() {
    if (!form.name || !form.title) {
      setError("Enter a template name and an event title before saving.");
      return;
    }
    setError(null);
    await api.saveEventTemplate(guildId, form);
    setForm(EMPTY_TEMPLATE);
    setEditing(false);
    onRefresh();
  }

  async function remove(id: string) {
    if (!(await confirm("Delete this event template?"))) return;
    await api.deleteEventTemplate(guildId, id);
    onRefresh();
  }

  async function removeEmbed(id: string) {
    if (!(await confirm("Delete this saved embed?"))) return;
    await api.deleteSavedEmbed(guildId, id);
    setSavedEmbeds((prev) => prev.filter((e) => e.id !== id));
  }

  return (
    <div>
      <PanelHeader title="Custom Templates" onBack={onBack} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <div className="space-y-4">
          <NeonCard>
            <div className="flex items-center justify-between mb-3">
              <p className="font-medium">Event Templates</p>
              <button
                onClick={() => {
                  setError(null);
                  setEditing(true);
                }}
                className="neon-button-sm"
              >
                + New Template
              </button>
            </div>
            {templates.length === 0 && <p className="text-sm text-slate-500">No templates yet.</p>}
            <div className="divide-y divide-white/5">
              {templates.map((t) => (
                <div key={t.id} className="flex items-center justify-between py-2.5 text-sm">
                  <button onClick={() => onUseTemplate(t)} className="text-slate-300 hover:text-neon-blue text-left">
                    {t.name}
                  </button>
                  <button onClick={() => remove(t.id)} className="text-slate-500 hover:text-rose-400 text-xs">
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </NeonCard>

          <NeonCard>
            <p className="font-medium mb-3">Saved Embeds</p>
            {savedEmbeds.length === 0 && (
              <p className="text-sm text-slate-500">
                No saved embeds yet — save one from the Create Embed tab.
              </p>
            )}
            <div className="divide-y divide-white/5">
              {savedEmbeds.map((e) => (
                <div key={e.id} className="flex items-center justify-between py-2.5 text-sm">
                  <button onClick={() => onUseSavedEmbed(e)} className="text-slate-300 hover:text-neon-blue text-left">
                    {e.name}
                  </button>
                  <button onClick={() => removeEmbed(e.id)} className="text-slate-500 hover:text-rose-400 text-xs">
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </NeonCard>
        </div>

        {editing && (
          <NeonCard>
            <p className="font-medium mb-3">New Template</p>
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
              Template Name
              <Required />
            </label>
            <input
              className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
              Event Title
              <Required />
            </label>
            <input
              className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Description</label>
            <DiscordEnhance kind="description">
            <textarea
              className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4 min-h-16"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
            </DiscordEnhance>
            <EmbedExtraFields
              guildId={guildId}
              value={form.embedExtra ?? {}}
              onChange={(v) => setForm({ ...form, embedExtra: v })}
            />
            <button onClick={save} className="neon-button">
              Save Template
            </button>
            <FormError message={error} />
          </NeonCard>
        )}
      </div>
    </div>
  );
}

function SettingsView({ guildId, onBack }: { guildId: string; onBack: () => void }) {
  const [settings, setSettings] = useState<EventSettingsRow | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    api.getEventSettings(guildId).then(setSettings);
  }, [guildId]);

  async function persist(next: EventSettingsRow) {
    setSettings(next);
    await api.setEventSettings(guildId, next);
    setSavedFlash(true);
    setTimeout(() => setSavedFlash(false), 1200);
  }

  if (!settings) return <p className="text-slate-400">Loading…</p>;

  return (
    <div>
      <PanelHeader title="Server Settings" onBack={onBack} />
      <NeonCard>
        <div className="flex items-center justify-between mb-4">
          <p className="font-medium">Event Defaults</p>
          {savedFlash && <span className="text-xs text-emerald-400">Saved ✓</span>}
        </div>

        <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Default Channel</label>
        <ChannelSelect
          guildId={guildId}
          value={settings.defaultChannelId}
          onChange={(channelId) => persist({ ...settings, defaultChannelId: channelId })}
          placeholder="No default — always choose manually"
        />

        <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Default Reminder (min before)</label>
        <input
          type="number"
          className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4"
          value={settings.defaultReminder}
          onChange={(e) => persist({ ...settings, defaultReminder: Number(e.target.value) })}
        />

        <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Reminder Mention Role</label>
        <RoleSelect
          guildId={guildId}
          value={settings.mentionRoleId}
          onChange={(roleId) => persist({ ...settings, mentionRoleId: roleId })}
          placeholder="No role mention — only attendees are pinged"
        />
      </NeonCard>
    </div>
  );
}

function CreateEmbedView({
  guildId,
  onBack,
  initial,
}: {
  guildId: string;
  onBack: () => void;
  initial?: SavedEmbedRow;
}) {
  const prompt = usePrompt();
  const [channelId, setChannelId] = useState<string | null>(null);
  const [content, setContent] = useState(initial?.content ?? "");
  const [embedEnabled, setEmbedEnabled] = useState(initial?.embedEnabled ?? true);
  const [embedTitle, setEmbedTitle] = useState(initial?.embedTitle ?? "");
  const [embedDescription, setEmbedDescription] = useState(initial?.embedDescription ?? "");
  const [embedColor, setEmbedColor] = useState(initial?.embedColor ?? "#00E5FF");
  const [buttons, setButtons] = useState<Array<{ label: string; url: string }>>(initial?.buttons ?? []);
  const [embedExtra, setEmbedExtra] = useState<EmbedExtra>(initial?.embedExtra ?? {});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedEmbeds, setSavedEmbeds] = useState<SavedEmbedRow[]>([]);

  useEffect(() => {
    api.getSavedEmbeds(guildId).then(setSavedEmbeds);
  }, [guildId]);

  function applySaved(e: SavedEmbedRow) {
    setContent(e.content ?? "");
    setEmbedEnabled(e.embedEnabled);
    setEmbedTitle(e.embedTitle ?? "");
    setEmbedDescription(e.embedDescription ?? "");
    setEmbedColor(e.embedColor ?? "#00E5FF");
    setButtons(e.buttons);
    setEmbedExtra(e.embedExtra ?? {});
  }

  async function saveAsPreset() {
    const name = await prompt("Name this embed to save it for reuse:");
    if (!name) return;
    const input: SavedEmbedInput = { name, content, embedEnabled, embedTitle, embedDescription, embedColor, buttons, embedExtra };
    const saved = await api.saveSavedEmbed(guildId, input);
    setSavedEmbeds((prev) => [...prev.filter((e) => e.name !== saved.name), saved].sort((a, b) => a.name.localeCompare(b.name)));
  }

  async function send() {
    if (!channelId) {
      setError("Select a channel before sending.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      await api.sendMessage(guildId, { channelId, content, embedEnabled, embedTitle, embedDescription, embedColor, buttons, embedExtra });
      setSent(true);
      setTimeout(() => setSent(false), 2000);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to send");
    }
    setSending(false);
  }

  return (
    <div>
      <PanelHeader title="Create Embed" onBack={onBack} />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        <NeonCard>
          {savedEmbeds.length > 0 && (
            <div className="mb-4">
              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Load Saved Embed</label>
              <select
                className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                defaultValue=""
                onChange={(e) => {
                  const found = savedEmbeds.find((s) => s.id === e.target.value);
                  if (found) applySaved(found);
                }}
              >
                <option value="">Select a saved embed…</option>
                {savedEmbeds.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
            Channel
            <Required />
          </label>
          <ChannelSelect guildId={guildId} value={channelId} onChange={setChannelId} placeholder="Select a channel…" />

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
            {embedEnabled ? "Fallback / Embed Description" : "Message"}
          </label>
          <DiscordEnhance kind="message" placeholders>
          <textarea
            className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4 min-h-20"
            value={content}
            onChange={(e) => setContent(e.target.value)}
          />
          </DiscordEnhance>

          <div className="flex items-center justify-between mb-4 pb-4 border-b border-white/5">
            <span className="text-sm text-slate-300">Use an embed</span>
            <ToggleSwitch enabled={embedEnabled} onChange={setEmbedEnabled} />
          </div>

          {embedEnabled && (
            <div className="mb-4 space-y-3">
              <div>
                <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Embed Title</label>
                <input
                  className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                  value={embedTitle}
                  onChange={(e) => setEmbedTitle(e.target.value)}
                  placeholder="Optional"
                />
              </div>
              <div>
                <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Embed Description</label>
                <DiscordEnhance kind="description" placeholders>
                <textarea
                  className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm min-h-16"
                  value={embedDescription}
                  onChange={(e) => setEmbedDescription(e.target.value)}
                  placeholder="Defaults to the message above if left blank"
                />
                </DiscordEnhance>
              </div>
              <div>
                <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Embed Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    className="h-9 w-12 rounded-lg border border-white/10 bg-base-950 cursor-pointer"
                    value={embedColor}
                    onChange={(e) => setEmbedColor(e.target.value)}
                  />
                  <input
                    className="flex-1 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm font-mono"
                    value={embedColor}
                    onChange={(e) => setEmbedColor(e.target.value)}
                  />
                </div>
              </div>

              <EmbedExtraFields guildId={guildId} value={embedExtra} onChange={setEmbedExtra} />
            </div>
          )}

          <div className="mb-4">
            <ButtonsEditor guildId={guildId} buttons={buttons} onChange={setButtons} />
          </div>

          <div className="flex items-center gap-3">
            <button onClick={send} disabled={sending || !channelId} className="neon-button disabled:opacity-50">
              {sending ? "Sending…" : sent ? "Sent ✓" : "Post Now"}
            </button>
            <button onClick={saveAsPreset} className="text-xs text-neon-blue hover:text-neon-purple">
              Save as preset
            </button>
          </div>
          <FormError message={error} />
        </NeonCard>

        <NeonCard>
          <p className="text-xs uppercase tracking-wide text-slate-500 mb-3">Preview</p>
          <StickyPreview
            content={content}
            embedEnabled={embedEnabled}
            embedTitle={embedTitle}
            embedDescription={embedDescription}
            embedColor={embedColor}
            buttons={buttons}
            embedExtra={embedExtra}
          />
        </NeonCard>
      </div>
    </div>
  );
}

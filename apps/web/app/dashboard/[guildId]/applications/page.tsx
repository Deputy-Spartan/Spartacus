"use client";

import { useEffect, useState } from "react";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { EmojiPicker } from "../../../../components/ui/EmojiPicker";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";
import { Required } from "../../../../components/ui/Required";
import { FormError } from "../../../../components/ui/FormError";
import { ModuleMessage, designFrom } from "../../../../components/embedCreator/ModuleMessage";
import { ReplyMessage, ReplyEmbedsProvider } from "../../../../components/embedCreator/ReplyMessage";
import { useMemberNames } from "../../../../lib/useMemberNames";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage } from "../../../../components/ui/DiscordPreview";
import {
  APP_FLOW_DEFAULTS,
  CLAN_ACCEPT_KEYS,
  CLAN_APPLICATION,
  CLAN_FLOW,
  CLAN_QUESTIONS,
  CLAN_REVIEWER_KEYS,
  CLAN_MAX_ROLES,
  CLAN_ROLES,
  appDefaultIntro,
  clanRoleBareName,
  cleanClanRoles,
  appOptionsMax,
  cleanAppFlow,
  cleanAppQuestions,
  isChoiceKind,
  type AppButtonStyle,
  type AppFlow,
  type AppQuestion,
  type AppQuestionKind,
  type ClanRoleDef,
  type ClanRoleGroup,
} from "@spartacus/shared";
import {
  api,
  type ApplicationCounts,
  type ApplicationDmPreview,
  type ApplicationJoinLinkRow,
  type ApplicationProgress,
  type ApplicationPanelLayout,
  type ApplicationPanelRow,
  type ApplicationRow,
  type ApplicationSettingsRow,
  type ApplicationStatus,
  type ApplicationTypeRow,
  type DiscordChannelOption,
  type DiscordRoleOption,
} from "../../../../lib/api";

type Tab = "panels" | "types" | "submissions" | "settings";

const TABS: Array<{ key: Tab; label: string; icon: string }> = [
  { key: "panels", label: "Panels", icon: "📋" },
  { key: "types", label: "Application Types", icon: "📁" },
  { key: "submissions", label: "Submissions", icon: "📥" },
  { key: "settings", label: "Settings", icon: "⚙️" },
];

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <NeonCard className="!p-4">
      <p className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">{label}</p>
      <p className="text-2xl font-bold text-neon-blue">{value}</p>
    </NeonCard>
  );
}

function EmptyState({ icon, title, desc, action }: { icon: string; title: string; desc: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center text-center py-14 px-6">
      <div className="w-12 h-12 rounded-lg bg-base-800 border border-white/5 flex items-center justify-center text-xl mb-4">{icon}</div>
      <p className="font-semibold mb-1.5">{title}</p>
      <p className="text-sm text-slate-500 max-w-md mb-5">{desc}</p>
      {action}
    </div>
  );
}

function RoleChipPicker({ guildId, value, onChange }: { guildId: string; value: string[]; onChange: (ids: string[]) => void }) {
  const [pick, setPick] = useState<string | null>(null);
  const [roles, setRoles] = useState<DiscordRoleOption[]>([]);

  useEffect(() => {
    api.getDiscordRoles(guildId).then(setRoles);
  }, [guildId]);

  useEffect(() => {
    if (pick && !value.includes(pick)) {
      onChange([...value, pick]);
      setPick(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pick]);

  return (
    <div className="mb-4">
      <div className="flex flex-wrap gap-2 mb-2">
        {value.map((id) => (
          <span key={id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-base-800 border border-white/10 text-slate-300">
            @{roles.find((r) => r.id === id)?.name ?? id}
            <button type="button" onClick={() => onChange(value.filter((v) => v !== id))} className="text-slate-500 hover:text-neon-blue">
              ×
            </button>
          </span>
        ))}
        {value.length === 0 && <span className="text-xs text-slate-500">None selected.</span>}
      </div>
      <RoleSelect guildId={guildId} value={null} onChange={setPick} />
    </div>
  );
}

export default function ApplicationsPage({ params }: { params: { guildId: string } }) {
  const [tab, setTab] = useState<Tab>("panels");

  return (
    <div>
      <ModuleHeader
        guildId={params.guildId}
        moduleKey="APPLICATIONS"
        title="Applications"
        description="Members apply via a button/dropdown panel, then answer questions one at a time in their DMs — submissions post to your review channel with Accept/Deny buttons."
      />

      <div className="flex gap-1 mb-5 border-b border-white/5 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={[
              "px-4 py-2 text-sm border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5",
              tab === t.key ? "border-neon-blue text-neon-blue" : "border-transparent text-slate-500 hover:text-slate-300",
            ].join(" ")}
          >
            <span>{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {tab === "panels" && <PanelsTab guildId={params.guildId} onGoToTypes={() => setTab("types")} />}
      {tab === "types" && <TypesTab guildId={params.guildId} />}
      {tab === "submissions" && <SubmissionsTab guildId={params.guildId} />}
      {tab === "settings" && <SettingsTab guildId={params.guildId} />}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Panels
// ---------------------------------------------------------------------------

function PanelsTab({ guildId, onGoToTypes }: { guildId: string; onGoToTypes: () => void }) {
  const confirm = useConfirm();
  const [panels, setPanels] = useState<ApplicationPanelRow[]>([]);
  const [types, setTypes] = useState<ApplicationTypeRow[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState("Staff Applications");
  const [channelId, setChannelId] = useState<string | null>(null);
  const [description, setDescription] = useState("");
  const [layout, setLayout] = useState<ApplicationPanelLayout>("BUTTONS");
  const [typeIds, setTypeIds] = useState<string[]>([]);
  const [savedEmbedId, setSavedEmbedId] = useState<string | null>(null);
  // Names this panel's own embed; a new panel gets a temporary one until it's saved.
  const [formKey, setFormKey] = useState("new");
  const [channelOptions, setChannelOptions] = useState<DiscordChannelOption[]>([]);
  const [error, setError] = useState<string | null>(null);

  function refresh() {
    api.getApplicationPanels(guildId).then(setPanels);
    api.getApplicationTypes(guildId).then(setTypes);
    api.getDiscordChannels(guildId).then((r) => setChannelOptions([...r.textChannels, ...r.voiceChannels]));
  }
  useEffect(refresh, [guildId]);

  function channelLabel(id: string): string {
    const c = channelOptions.find((c) => c.id === id);
    if (!c) return `#${id}`;
    return c.categoryName ? `${c.categoryName} / #${c.name}` : `#${c.name}`;
  }

  function resetForm() {
    setShowForm(false);
    setEditingId(null);
    setName("Staff Applications");
    setChannelId(null);
    setDescription("");
    setLayout("BUTTONS");
    setTypeIds([]);
    setSavedEmbedId(null);
  }

  function openCreate() {
    resetForm();
    setFormKey(`new-${Date.now().toString(36)}`);
    setError(null);
    setShowForm(true);
  }

  function openEdit(panel: ApplicationPanelRow) {
    setFormKey(panel.id);
    setEditingId(panel.id);
    setName(panel.name);
    setChannelId(panel.channelId);
    setDescription(panel.description ?? "");
    setLayout(panel.layout);
    setTypeIds(panel.typeIds);
    setSavedEmbedId(panel.savedEmbedId);
    setError(null);
    setShowForm(true);
  }

  // Save Changes, or Save & Repost (posts it again right now, at the bottom of
  // the channel). Changing the channel moves it: the old message is deleted
  // and it's posted in the new channel.
  async function savePanel(andRepost = false) {
    if (!channelId || typeIds.length === 0) {
      setError("Select a channel and at least one application type before posting.");
      return;
    }
    setError(null);
    if (editingId) {
      const id = editingId;
      const row = await api.updateApplicationPanel(guildId, id, { name, channelId, description, layout, typeIds, savedEmbedId });
      if (andRepost) {
        resetForm();
        await repost(row, true);
        return;
      }
    } else {
      await api.addApplicationPanel(guildId, { name, channelId, description, layout, typeIds, savedEmbedId });
    }
    resetForm();
    refresh();
  }

  // Both switches change the posted panel in place (no repost): closed
  // applications turn into grey "Closed" buttons.
  async function togglePause(panel: ApplicationPanelRow) {
    setPanels((rows) => rows.map((r) => (r.id === panel.id ? { ...r, paused: !panel.paused } : r)));
    await api.updateApplicationPanel(guildId, panel.id, { paused: !panel.paused });
    refresh();
  }

  async function toggleType(panel: ApplicationPanelRow, typeId: string) {
    const closed = panel.closedTypeIds ?? [];
    const next = closed.includes(typeId) ? closed.filter((id) => id !== typeId) : [...closed, typeId];
    setPanels((rows) => rows.map((r) => (r.id === panel.id ? { ...r, closedTypeIds: next } : r)));
    await api.updateApplicationPanel(guildId, panel.id, { closedTypeIds: next });
    refresh();
  }

  // Post / Repost: the old message is removed and a fresh one posted now.
  const [posting, setPosting] = useState<string | null>(null);
  const [postNote, setPostNote] = useState<Record<string, { ok: boolean; text: string }>>({});
  async function repost(panel: ApplicationPanelRow, asked = false) {
    if (!asked && panel.messageId && !(await confirm(`Repost "${panel.name}"? The old message in ${channelLabel(panel.channelId)} is deleted and a fresh one is posted at the bottom of the channel.`))) return;
    setPosting(panel.id);
    try {
      const r = await api.repostApplicationPanel(guildId, panel.id);
      setPostNote((n) => ({ ...n, [panel.id]: { ok: true, text: r.message } }));
    } catch (e) {
      setPostNote((n) => ({ ...n, [panel.id]: { ok: false, text: e instanceof Error ? e.message : "Couldn't post it." } }));
    } finally {
      setPosting(null);
      refresh();
    }
  }

  async function remove(panel: ApplicationPanelRow) {
    if (!(await confirm(`Delete the "${panel.name}" panel? Its posted message will stop working.`))) return;
    await api.deleteApplicationPanel(guildId, panel.id);
    refresh();
  }

  const active = panels.filter((p) => !p.paused).length;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <p className="text-sm text-slate-400 max-w-2xl">
          Deploy application panels to your server — button grids or a dropdown. Members click to open the matching application form.
        </p>
        {types.length === 0 ? (
          <span className="text-xs text-amber-400 border border-amber-400/30 bg-amber-400/10 rounded-lg px-3 py-2 shrink-0">
            ⚠ Create an application type first
          </span>
        ) : (
          <button onClick={openCreate} className="neon-button-sm shrink-0">
            + New panel
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard label="Panels" value={panels.length} />
        <StatCard label="Active" value={active} />
        <StatCard label="Paused" value={panels.length - active} />
      </div>

      {showForm && (
        <NeonCard>
          <p className="font-medium mb-3">{editingId ? "Edit Panel" : "Create Panel"}</p>
          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Panel Name</label>
          <input className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4" value={name} onChange={(e) => setName(e.target.value)} />

          <ModuleMessage
            key={formKey}
            guildId={guildId}
            title="Panel message"
            description="The embed on the panel. The apply buttons or dropdown are added under it."
            ownerKey={`applicationPanel:${formKey}`}
            savedEmbedId={savedEmbedId}
            onSavedEmbedChange={setSavedEmbedId}
            seed={() => designFrom({ title: name || "Applications", description: description || "Click below to apply.", color: "#4C8DFF" })}
            moduleButtons={
              layout === "DROPDOWN"
                ? ["Select an application type… ▾"]
                : types.filter((t) => typeIds.includes(t.id)).map((t) => `${t.emoji ? `${t.emoji} ` : ""}${t.name}`)
            }
            embedsOnly
          />

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
            Post In Channel
            {!editingId && <Required />}
          </label>
          <ChannelSelect guildId={guildId} value={channelId} onChange={setChannelId} />
          {editingId && (
            <p className="text-xs text-slate-500 -mt-2 mb-4">Pick another channel to move it: the old message is deleted and it&apos;s posted there.</p>
          )}

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Layout</label>
          <select
            className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4"
            value={layout}
            onChange={(e) => setLayout(e.target.value as ApplicationPanelLayout)}
          >
            <option value="BUTTONS">Button grid</option>
            <option value="DROPDOWN">Dropdown</option>
          </select>

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
            Application Types Offered
            <Required />
          </label>
          <div className="flex flex-wrap gap-2 mb-4">
            {types.map((t) => {
              const on = typeIds.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTypeIds(on ? typeIds.filter((id) => id !== t.id) : [...typeIds, t.id])}
                  className={`px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                    on ? "bg-base-800 border-neon-blue/40 text-neon-blue" : "bg-base-950 border-white/10 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {t.emoji ? `${t.emoji} ` : ""}
                  {t.name}
                </button>
              );
            })}
          </div>

          <div className="flex gap-2">
            <button onClick={() => savePanel()} disabled={!channelId || typeIds.length === 0} className="neon-button disabled:opacity-50">
              {editingId ? "Save Changes" : "Post Panel"}
            </button>
            {editingId && (
              <button
                onClick={() => savePanel(true)}
                disabled={!channelId || typeIds.length === 0}
                title="Saves, deletes the old message and posts it fresh at the bottom of the channel"
                className="px-4 py-2 text-sm rounded-lg border border-neon-blue/40 text-neon-blue hover:bg-neon-blue/10 disabled:opacity-50"
              >
                🔁 Save &amp; Repost
              </button>
            )}
            <button onClick={resetForm} className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200">
              Cancel
            </button>
          </div>
          <FormError message={error} />
        </NeonCard>
      )}

      <NeonCard>
        {panels.length === 0 ? (
          <EmptyState
            icon="📋"
            title="No application panels yet"
            desc="A panel is the Discord message members click to apply. Wire up your application types first, then design a panel."
            action={
              types.length === 0 ? (
                <button onClick={onGoToTypes} className="neon-button">
                  Create your first application type
                </button>
              ) : (
                <button onClick={openCreate} className="neon-button">
                  Create your first panel
                </button>
              )
            }
          />
        ) : (
          <div className="divide-y divide-white/5">
            {panels.map((p) => {
              const closed = p.closedTypeIds ?? [];
              return (
                <div key={p.id} className="py-3 text-sm">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {p.name} {p.paused && <span className="text-xs text-amber-400 ml-1">(all closed)</span>}
                      </p>
                      <p className="text-xs text-slate-500">
                        {channelLabel(p.channelId)} · {p.layout === "DROPDOWN" ? "Dropdown" : "Button grid"} · {p.typeIds.length} type(s) ·{" "}
                        {p.messageId ? <span className="text-emerald-400">Posted</span> : <span className="text-amber-400">Not posted yet</span>}
                      </p>
                      {postNote[p.id] && <p className={`text-xs mt-1 ${postNote[p.id].ok ? "text-emerald-400" : "text-rose-400"}`}>{postNote[p.id].text}</p>}
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        onClick={() => repost(p)}
                        disabled={posting === p.id || p.paused}
                        title={p.paused ? 'Turn on "Taking applications" first' : undefined}
                        className="neon-button-sm disabled:opacity-50"
                      >
                        {posting === p.id ? "Posting…" : p.messageId ? "Repost" : "Post now"}
                      </button>
                      <button onClick={() => openEdit(p)} className="text-xs text-slate-500 hover:text-neon-blue">
                        Edit
                      </button>
                      <button onClick={() => remove(p)} className="text-slate-500 hover:text-rose-400 text-xs">
                        Remove
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 bg-base-950 border border-white/5 rounded-lg px-3 divide-y divide-white/5">
                    <label className="flex items-center justify-between gap-3 py-2.5 cursor-pointer">
                      <span>
                        <span className="block font-medium">Taking applications</span>
                        <span className="block text-xs text-slate-500">Off closes every application on this panel</span>
                      </span>
                      <ToggleSwitch enabled={!p.paused} onChange={() => togglePause(p)} label={`Taking applications on ${p.name}`} />
                    </label>
                    {p.typeIds.map((id) => {
                      const t = types.find((x) => x.id === id);
                      if (!t) return null;
                      const open = !closed.includes(id);
                      return (
                        <label key={id} className={`flex items-center justify-between gap-3 py-2.5 cursor-pointer ${p.paused ? "opacity-50" : ""}`}>
                          <span className="min-w-0">
                            <span className="block truncate">
                              {t.emoji ? `${t.emoji} ` : ""}
                              {t.name}
                            </span>
                            <span className="block text-xs text-slate-500">
                              {!t.enabled ? "Type is turned off in Application Types" : open ? "Open" : "Closed: shows as a grey button"}
                            </span>
                          </span>
                          <ToggleSwitch
                            enabled={open && t.enabled}
                            disabled={p.paused || !t.enabled}
                            onChange={() => toggleType(p, id)}
                            label={`${t.name} open`}
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </NeonCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Application Types
// ---------------------------------------------------------------------------

const APP_TOKENS = [{ token: "{type}", description: "The application type's name" }];
const INTRO_TOKENS = [
  ...APP_TOKENS,
  { token: "{count}", description: "How many questions there are" },
  { token: "{start}", description: "The Start button's text" },
];

const KIND_INFO: Record<AppQuestionKind, { name: string; tip: string; icon: string }> = {
  short: { name: "Short answer", tip: "They type one line", icon: "✏️" },
  long: { name: "Long answer", tip: "They type a paragraph", icon: "📝" },
  buttons: { name: "Buttons", tip: "They tap one button", icon: "🔘" },
  menu: { name: "Drop-down", tip: "They pick from a menu", icon: "☰" },
};
const BUTTON_COLORS: Array<{ style: AppButtonStyle; name: string; bg: string }> = [
  { style: "primary", name: "Blue", bg: "#5865f2" },
  { style: "secondary", name: "Gray", bg: "#4e5058" },
  { style: "success", name: "Green", bg: "#248046" },
  { style: "danger", name: "Red", bg: "#da373c" },
];
const SWATCHES = ["#4C8DFF", "#5865F2", "#3BA55D", "#E8742C", "#F0B232", "#ED4245", "#9B59B6", "#949BA4"];

const chipClass = (on: boolean) =>
  `px-3 py-2 rounded-lg text-sm border transition-colors text-left ${
    on ? "bg-base-800 border-neon-blue/40 text-neon-blue" : "bg-base-950 border-white/10 text-slate-400 hover:text-slate-200"
  }`;

function ColorRow({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 mb-4">
      {SWATCHES.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Color ${c}`}
          aria-pressed={value.toUpperCase() === c}
          onClick={() => onChange(c)}
          className={`w-8 h-8 rounded-full border-2 ${value.toUpperCase() === c ? "border-white" : "border-transparent"}`}
          style={{ background: c }}
        />
      ))}
      <input type="color" aria-label="Pick any color" value={value} onChange={(e) => onChange(e.target.value.toUpperCase())} className="w-10 h-8 bg-transparent cursor-pointer" />
    </div>
  );
}

function SwitchRow({ label, hint, enabled, onChange }: { label: string; hint?: string; enabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center justify-between gap-3 py-2 cursor-pointer">
      <span>
        <span className="block text-sm">{label}</span>
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
      <ToggleSwitch enabled={enabled} onChange={onChange} label={label} />
    </label>
  );
}

function blankQuestion(kind: AppQuestionKind): AppQuestion {
  return { label: "", kind, required: true, hint: "", options: isChoiceKind(kind) ? ["Yes", "No"] : [], btnStyle: "primary", multi: false };
}

function questionProblem(q: AppQuestion): string | null {
  if (!q.label.trim()) return "Type the question.";
  if (isChoiceKind(q.kind) && q.options.filter((o) => o.trim()).length < 2) return "Add at least 2 choices.";
  return null;
}

function QuestionsEditor({ questions, onChange }: { questions: AppQuestion[]; onChange: (next: AppQuestion[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);

  function patch(i: number, change: Partial<AppQuestion>) {
    onChange(questions.map((q, j) => (j === i ? { ...q, ...change } : q)));
  }
  function move(i: number, d: number) {
    const next = [...questions];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    onChange(next);
    if (open === i) setOpen(i + d);
  }
  function setKind(i: number, kind: AppQuestionKind) {
    const q = questions[i];
    let options = q.options;
    if (isChoiceKind(kind) && options.length < 2) options = ["Yes", "No"];
    options = options.slice(0, appOptionsMax(kind) || options.length);
    patch(i, { kind, options, multi: kind === "menu" ? q.multi : false });
  }

  return (
    <div className="mb-4">
      <div className="space-y-2 mb-3">
        {questions.map((q, i) => {
          const info = KIND_INFO[q.kind];
          const isOpen = open === i;
          const problem = questionProblem(q);
          const max = appOptionsMax(q.kind);
          return (
            <div key={i} className={`bg-base-950 border rounded-lg p-3 ${isOpen ? "border-neon-blue/40" : problem ? "border-amber-400/40" : "border-white/10"}`}>
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => setOpen(isOpen ? null : i)} className="flex-1 min-w-0 flex items-center gap-3 text-left">
                  <span className="w-7 h-7 shrink-0 rounded-md bg-base-800 flex items-center justify-center text-xs font-semibold">{i + 1}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium truncate">{q.label || "Untitled question"}</span>
                    <span className="block text-xs text-slate-500">
                      {info.icon} {info.name}
                      {isChoiceKind(q.kind) ? ` · ${q.options.length} choices` : ""}
                      {q.multi ? " · pick many" : ""}
                      {q.required ? "" : " · can skip"}
                      {problem && !isOpen ? <span className="text-amber-400"> · {problem}</span> : null}
                    </span>
                  </span>
                </button>
                <div className="flex gap-1 shrink-0">
                  <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="w-8 h-8 rounded-md border border-white/10 text-slate-500 hover:text-slate-200 disabled:opacity-30">↑</button>
                  <button type="button" aria-label="Move down" disabled={i === questions.length - 1} onClick={() => move(i, 1)} className="w-8 h-8 rounded-md border border-white/10 text-slate-500 hover:text-slate-200 disabled:opacity-30">↓</button>
                  <button
                    type="button"
                    aria-label="Delete question"
                    onClick={() => {
                      onChange(questions.filter((_, j) => j !== i));
                      setOpen(null);
                    }}
                    className="w-8 h-8 rounded-md border border-white/10 text-slate-500 hover:text-rose-400"
                  >
                    ×
                  </button>
                </div>
              </div>

              {isOpen && (
                <div className="mt-3 pt-3 border-t border-white/5">
                  <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Question</label>
                  <input
                    autoFocus
                    className="w-full bg-base-900 border border-white/10 rounded-lg p-2.5 text-sm mb-4"
                    maxLength={256}
                    placeholder="Type the question"
                    value={q.label}
                    onChange={(e) => patch(i, { label: e.target.value })}
                  />

                  <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">How they answer</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-4">
                    {(Object.keys(KIND_INFO) as AppQuestionKind[]).map((k) => (
                      <button key={k} type="button" aria-pressed={q.kind === k} onClick={() => setKind(i, k)} className={chipClass(q.kind === k)}>
                        <span className="block font-medium">
                          {KIND_INFO[k].icon} {KIND_INFO[k].name}
                        </span>
                        <span className="block text-xs text-slate-500">{KIND_INFO[k].tip}</span>
                      </button>
                    ))}
                  </div>

                  {isChoiceKind(q.kind) && (
                    <>
                      <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
                        {q.kind === "buttons" ? "Buttons" : "Menu choices"} (up to {max})
                      </label>
                      <div className="space-y-1.5 mb-2">
                        {q.options.map((o, j) => (
                          <div key={j} className="flex gap-2">
                            <input
                              className="flex-1 bg-base-900 border border-white/10 rounded-lg p-2 text-sm"
                              maxLength={q.kind === "buttons" ? 80 : 100}
                              placeholder={`Choice ${j + 1}`}
                              value={o}
                              onChange={(e) => patch(i, { options: q.options.map((x, k) => (k === j ? e.target.value : x)) })}
                            />
                            <button
                              type="button"
                              aria-label="Remove choice"
                              onClick={() => patch(i, { options: q.options.filter((_, k) => k !== j) })}
                              className="w-9 rounded-lg border border-white/10 text-slate-500 hover:text-rose-400"
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                      {q.options.length < max && (
                        <button type="button" onClick={() => patch(i, { options: [...q.options, ""] })} className="text-xs text-neon-blue hover:underline mb-4">
                          + Add choice
                        </button>
                      )}

                      {q.kind === "buttons" && (
                        <>
                          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2 mt-2">Button color</label>
                          <div className="flex flex-wrap gap-2 mb-4">
                            {BUTTON_COLORS.map((b) => (
                              <button
                                key={b.style}
                                type="button"
                                aria-pressed={q.btnStyle === b.style}
                                onClick={() => patch(i, { btnStyle: b.style })}
                                className={`px-3 py-1.5 rounded-md text-xs font-medium text-white border-2 ${q.btnStyle === b.style ? "border-white" : "border-transparent"}`}
                                style={{ background: b.bg }}
                              >
                                {b.name}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                      {q.kind === "menu" && (
                        <div className="mb-4 mt-2">
                          <SwitchRow label="Let them pick more than one" hint="They can pick several, then close the menu" enabled={q.multi} onChange={(v) => patch(i, { multi: v })} />
                        </div>
                      )}
                    </>
                  )}

                  <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Small help line (optional)</label>
                  <input
                    className="w-full bg-base-900 border border-white/10 rounded-lg p-2.5 text-sm mb-4"
                    maxLength={200}
                    placeholder="Shown under the question"
                    value={q.hint}
                    onChange={(e) => patch(i, { hint: e.target.value })}
                  />

                  <SwitchRow label="Must answer" hint={q.required ? "They can't skip this one" : "A Skip button is added"} enabled={q.required} onChange={(v) => patch(i, { required: v })} />
                  {problem && <p className="text-xs text-amber-400 mt-3">{problem}</p>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-xs text-slate-500 mb-2">Add a question</p>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {(Object.keys(KIND_INFO) as AppQuestionKind[]).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              onChange([...questions, blankQuestion(k)]);
              setOpen(questions.length);
            }}
            className="px-3 py-2.5 rounded-lg text-sm border border-dashed border-white/15 hover:border-neon-blue/50 text-left"
          >
            <span className="block font-medium">
              {KIND_INFO[k].icon} {KIND_INFO[k].name}
            </span>
            <span className="block text-xs text-slate-500">{KIND_INFO[k].tip}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

const EMPTY_TYPE: Partial<ApplicationTypeRow> = {
  name: "",
  emoji: "",
  description: "",
  reviewChannelId: null,
  staffRoleIds: [],
  questions: [],
  introMessage: "",
  submittedMessage: "",
  acceptMessage: "🎉 Your application for {type} was accepted!",
  denyMessage: "Your application for {type} was not accepted this time.",
  customResponses: [],
  enabled: true,
  flow: { ...APP_FLOW_DEFAULTS },
  acceptRoleIds: [],
  removeRoleIds: [],
};

// Old saves have no answer kind or look settings yet; read them as the
// defaults so the editor always has every field.
function editableType(t: ApplicationTypeRow): Partial<ApplicationTypeRow> {
  return {
    ...t,
    questions: cleanAppQuestions(t.questions),
    flow: cleanAppFlow(t.flow),
    acceptRoleIds: t.acceptRoleIds ?? [],
    removeRoleIds: t.removeRoleIds ?? [],
  };
}

const GROUP_LABELS: Array<{ key: ClanRoleGroup; label: string }> = [
  { key: "leadership", label: "Leadership" },
  { key: "officer", label: "Officer" },
  { key: "rank", label: "Rank" },
  { key: "specialty", label: "Job (stacks with a rank)" },
];

interface ClanRoleDraft extends ClanRoleDef {
  accept: boolean;
  review: boolean;
}

const hexOf = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

function defaultClanDrafts(): ClanRoleDraft[] {
  return CLAN_ROLES.map((r) => ({ ...r, accept: CLAN_ACCEPT_KEYS.includes(r.key), review: CLAN_REVIEWER_KEYS.includes(r.key) }));
}

// The role list is remembered in this browser per server until it's made, so
// edits survive leaving the page.
function loadClanDrafts(guildId: string): ClanRoleDraft[] {
  try {
    const raw = localStorage.getItem(`clanRoles:${guildId}`);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (Array.isArray(parsed) && parsed.length) {
      const flags = new Map(parsed.map((p: { key?: string; accept?: boolean; review?: boolean }) => [p.key, p]));
      return cleanClanRoles(parsed).map((r) => ({ ...r, accept: flags.get(r.key)?.accept === true, review: flags.get(r.key)?.review === true }));
    }
  } catch {
    // fall back to the defaults
  }
  return defaultClanDrafts();
}

// One tap: makes the clan's roles (reusing any already there) and opens a
// finished recruit application. Every role can be renamed, recoloured,
// regrouped, reordered, added or removed first, and each can be the role
// given on accept or one that gets pinged for new applications.
function ClanStarter({ guildId, onReady }: { guildId: string; onReady: (type: Partial<ApplicationTypeRow>) => void }) {
  const confirm = useConfirm();
  const [editingRoles, setEditingRoles] = useState(false);
  const [open, setOpen] = useState(false);
  const [showQuestions, setShowQuestions] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [roles, setRoles] = useState<ClanRoleDraft[]>(defaultClanDrafts);

  useEffect(() => setRoles(loadClanDrafts(guildId)), [guildId]);

  function update(next: ClanRoleDraft[]) {
    setRoles(next);
    try {
      localStorage.setItem(`clanRoles:${guildId}`, JSON.stringify(next));
    } catch {
      // not remembered, still works
    }
  }
  const patch = (i: number, change: Partial<ClanRoleDraft>) => update(roles.map((r, j) => (j === i ? { ...r, ...change } : r)));
  function move(i: number, d: number) {
    const j = i + d;
    if (j < 0 || j >= roles.length) return;
    const next = [...roles];
    [next[i], next[j]] = [next[j], next[i]];
    update(next);
  }
  function add() {
    if (roles.length >= CLAN_MAX_ROLES) return;
    update([...roles, { key: `c${Date.now().toString(36)}`, name: "New role", color: 0x99aab5, hoist: false, group: "specialty", job: "", accept: false, review: false }]);
  }
  async function resetRoles() {
    if (!(await confirm("Put the role list back to the default ROB RUN clan roles? Your changes to the list are lost."))) return;
    update(defaultClanDrafts());
  }

  const names = roles.map((r) => clanRoleBareName(r.name));
  const listProblem =
    roles.length === 0
      ? "Add at least one role."
      : names.some((n) => !n)
        ? "Every role needs a name with letters or numbers."
        : new Set(names).size !== names.length
          ? "Two roles have the same name."
          : null;

  async function run() {
    if (listProblem) {
      setProblem(listProblem);
      setEditingRoles(true);
      return;
    }
    if (!(await confirm(`Make these ${roles.length} clan roles in Discord and open the clan application? Roles you already have with the same names are reused, not doubled.`))) return;
    setBusy(true);
    setProblem(null);
    setNote(null);
    try {
      const { ids, made, failed } = await api.makeClanRoles(
        guildId,
        roles.map(({ key, name, color, hoist, group, job }) => ({ key, name: name.trim(), color, hoist, group, job }))
      );
      const pick = (want: (r: ClanRoleDraft) => boolean) => roles.filter(want).map((r) => ids[r.key]).filter((id): id is string => Boolean(id));
      onReady({
        ...EMPTY_TYPE,
        ...CLAN_APPLICATION,
        questions: CLAN_QUESTIONS.map((q) => ({ ...q, options: [...q.options] })),
        flow: { ...CLAN_FLOW },
        staffRoleIds: pick((r) => r.review),
        acceptRoleIds: pick((r) => r.accept),
        removeRoleIds: [],
      });
      setEditingRoles(false);
      setNote(
        `${made.length ? `Made ${made.length} new role${made.length === 1 ? "" : "s"}.` : "All clan roles were already there."}` +
          (failed.length ? ` Couldn't make: ${failed.join(", ")}.` : "") +
          " The clan application is open below. Change anything you like, pick a Review Channel and tap Save."
      );
    } catch (e) {
      setProblem(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const acceptNames = roles.filter((r) => r.accept).map((r) => r.name);
  const reviewNames = roles.filter((r) => r.review).map((r) => r.name);

  return (
    <NeonCard>
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="max-w-2xl">
          <p className="font-medium">🏴 ROB RUN clan starter</p>
          <p className="text-sm text-slate-400 mt-1">
            Makes your clan&apos;s {roles.length} ranks and jobs as Discord roles, then fills in a {CLAN_QUESTIONS.length}-question recruit application you can change before saving.
            Accepted players get {acceptNames.length ? acceptNames.join(", ") : "no role"}, and {reviewNames.length ? reviewNames.join(", ") : "nobody"} get pinged for new applications.
          </p>
          <div className="flex gap-4 flex-wrap">
            <button type="button" onClick={() => { setEditingRoles(!editingRoles); setOpen(false); }} className="text-xs text-neon-blue mt-2">
              {editingRoles ? "Done editing roles" : "Edit the roles"}
            </button>
            {!editingRoles && (
              <button type="button" onClick={() => setOpen(!open)} className="text-xs text-neon-blue mt-2">
                {open ? "Hide the roles" : "See the roles"}
              </button>
            )}
            <button type="button" onClick={() => setShowQuestions(!showQuestions)} className="text-xs text-neon-blue mt-2">
              {showQuestions ? "Hide the questions" : "See the questions"}
            </button>
          </div>
        </div>
        <button type="button" onClick={run} disabled={busy} className="neon-button-sm shrink-0">
          {busy ? "Setting up…" : "Set up clan"}
        </button>
      </div>

      {showQuestions && (
        <div className="mt-4">
          <p className="text-xs text-slate-500 mb-2">
            These fill in when you tap Set up clan. The application then opens below, where you can change, add or remove any of them before saving.
          </p>
          <ol className="space-y-1.5">
            {CLAN_QUESTIONS.map((q, i) => (
              <li key={i} className="flex gap-3 items-start text-sm bg-base-950 border border-white/10 rounded-lg px-3 py-2">
                <span className="text-slate-500 w-5 shrink-0">{i + 1}</span>
                <span className="flex-1 min-w-0">
                  {q.label}
                  {q.options.length > 0 && <span className="block text-xs text-slate-500 mt-0.5">{q.options.join(" · ")}</span>}
                </span>
                <span className="text-xs text-slate-500 shrink-0">
                  {q.kind === "short" ? "Typed" : q.kind === "long" ? "Typed (long)" : q.kind === "buttons" ? "Buttons" : q.multi ? "Drop-down, pick many" : "Drop-down"}
                  {!q.required && " · optional"}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {open && !editingRoles && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
          {GROUP_LABELS.map((g) => (
            <div key={g.key}>
              <p className="text-xs uppercase tracking-wide text-slate-500 mb-2">{g.label}</p>
              <ul className="space-y-1.5">
                {roles.filter((r) => r.group === g.key).map((r) => (
                  <li key={r.key} className="text-sm">
                    <span className="font-medium" style={{ color: hexOf(r.color) }}>{r.name}</span>
                    {r.job && <span className="text-slate-500"> · {r.job}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {editingRoles && (
        <div className="mt-4 space-y-2">
          <p className="text-xs text-slate-500">Top of the list ends up highest in Discord. &quot;On accept&quot; roles are given to accepted players; &quot;Pinged&quot; roles are told about new applications.</p>
          {roles.map((r, i) => (
            <div key={r.key} className="border border-white/10 rounded-lg p-3 bg-base-950 space-y-2">
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label={`Color for ${r.name}`}
                  value={hexOf(r.color)}
                  onChange={(e) => patch(i, { color: parseInt(e.target.value.slice(1), 16) })}
                  className="h-10 w-10 shrink-0 rounded border border-white/10 bg-transparent p-0.5 cursor-pointer"
                />
                <input
                  aria-label="Role name"
                  value={r.name}
                  maxLength={100}
                  onChange={(e) => patch(i, { name: e.target.value })}
                  className="flex-1 min-w-0 bg-base-900 border border-white/10 rounded-lg p-2 text-sm font-medium"
                  style={{ color: hexOf(r.color) }}
                />
                <button type="button" onClick={() => move(i, -1)} disabled={i === 0} className="px-2 py-1 text-slate-400 hover:text-white disabled:opacity-30" aria-label="Move up">↑</button>
                <button type="button" onClick={() => move(i, 1)} disabled={i === roles.length - 1} className="px-2 py-1 text-slate-400 hover:text-white disabled:opacity-30" aria-label="Move down">↓</button>
                <button type="button" onClick={() => update(roles.filter((_, j) => j !== i))} className="px-2 py-1 text-slate-500 hover:text-red-400" aria-label={`Remove ${r.name}`}>✕</button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-2">
                <select
                  aria-label="Group"
                  value={r.group}
                  onChange={(e) => patch(i, { group: e.target.value as ClanRoleGroup })}
                  className="bg-base-900 border border-white/10 rounded-lg p-2 text-sm"
                >
                  {GROUP_LABELS.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
                </select>
                <input
                  aria-label="What they do"
                  placeholder="What they do (just for you)"
                  value={r.job}
                  maxLength={120}
                  onChange={(e) => patch(i, { job: e.target.value })}
                  className="bg-base-900 border border-white/10 rounded-lg p-2 text-sm"
                />
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-400">
                <label className="flex items-center gap-2"><ToggleSwitch size="sm" enabled={r.hoist} onChange={(hoist) => patch(i, { hoist })} label={`Show ${r.name} separately`} />Own group in member list</label>
                <label className="flex items-center gap-2"><ToggleSwitch size="sm" enabled={r.accept} onChange={(accept) => patch(i, { accept })} label={`Give ${r.name} on accept`} />On accept</label>
                <label className="flex items-center gap-2"><ToggleSwitch size="sm" enabled={r.review} onChange={(review) => patch(i, { review })} label={`Ping ${r.name} for applications`} />Pinged</label>
              </div>
            </div>
          ))}
          <div className="flex gap-3 flex-wrap pt-1">
            <button type="button" onClick={add} disabled={roles.length >= CLAN_MAX_ROLES} className="neon-button-sm">+ Add role</button>
            <button type="button" onClick={resetRoles} className="text-xs text-slate-400 hover:text-white">Reset to default roles</button>
          </div>
          {listProblem && <p className="text-sm text-amber-400">{listProblem}</p>}
        </div>
      )}

      {note && <p className="text-sm text-emerald-400 mt-3">{note}</p>}
      {problem && <p className="text-sm text-red-400 mt-3">{problem}</p>}
      <p className="text-xs text-slate-600 mt-3">
        Roles are made with no permissions and land below Spartacus&apos;s own role, so it can hand them out. Give leaders their permissions in Discord&apos;s Server Settings.
      </p>
    </NeonCard>
  );
}

// Starts an application in one person's DMs, so they can apply without
// finding a panel (or before they've joined the server).
const BUTTON_STYLE_NAME: Record<number, string> = { 1: "primary", 2: "secondary", 3: "success", 4: "danger" };

// The DM exactly as Spartacus sent it. Nobody but the person can open their
// DMs, so this copy is how staff see what went out.
function DmPreviewCard({ preview, to, onClose }: { preview: ApplicationDmPreview; to: string; onClose: () => void }) {
  return (
    <div className="mt-3 rounded-xl border border-white/10 bg-base-950 p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <p className="text-xs text-slate-400">
          What <b className="text-slate-200">{to}</b> got in their DMs:
        </p>
        <button type="button" onClick={onClose} className="text-xs text-slate-500 hover:text-neon-blue">
          Hide
        </button>
      </div>
      <DiscordMessage content={preview.content || null} time="Just now">
        {preview.embeds.map((e, i) => (
          <DiscordEmbed key={i} color={e.color} author={e.author} title={e.title} description={e.description} footer={e.footer} />
        ))}
        {preview.buttons.length > 0 && (
          <DiscordButtonRow>
            {preview.buttons.map((b, i) => (
              <DiscordButton key={i} label={b.label} style={BUTTON_STYLE_NAME[b.style] ?? "secondary"} />
            ))}
          </DiscordButtonRow>
        )}
      </DiscordMessage>
    </div>
  );
}

const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.floor(m / 60)}h ago`;
  return `${Math.floor(m / 1440)}d ago`;
};

// Who has an application open in their DMs right now, and how far along
// they are. Refreshes on its own every 15 seconds.
function InProgress({ guildId, bump }: { guildId: string; bump: number }) {
  const confirm = useConfirm();
  const [data, setData] = useState<ApplicationProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      api
        .getApplicationProgress(guildId)
        .then((d) => live && (setData(d), setError(null)))
        .catch((e: Error) => live && setError(e.message));
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 15_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [guildId, bump]);

  async function cancel(row: ApplicationProgress["open"][number]) {
    if (!(await confirm(`Cancel ${row.name}'s ${row.type} application? Spartacus tells them it was cancelled.`))) return;
    await api.cancelApplicationDraft(guildId, row.id).catch(() => null);
    setData((d) => (d ? { ...d, open: d.open.filter((x) => x.id !== row.id) } : d));
  }

  const STATUS: Record<ApplicationStatus, [string, string]> = {
    PENDING: ["Finished · waiting for review", "text-amber-300"],
    ACCEPTED: ["Accepted", "text-emerald-400"],
    DENIED: ["Denied", "text-rose-400"],
  };

  return (
    <NeonCard>
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">⏳ In progress</p>
        <span className="text-[11px] text-slate-500">Updates every 15 seconds</span>
      </div>
      <p className="text-xs text-slate-500 mt-1 mb-3">Everyone with an application open in their DMs, and how far along they are.</p>
      {error && <p className="text-sm text-rose-400">{error}</p>}
      {!data ? (
        <p className="text-sm text-slate-500">Loading…</p>
      ) : data.open.length === 0 && data.finished.length === 0 ? (
        <p className="text-sm text-slate-500">Nobody has an application open right now.</p>
      ) : (
        <div className="divide-y divide-white/5">
          {data.open.map((r) => {
            const pct = r.total ? Math.round((r.answered / r.total) * 100) : 0;
            return (
              <div key={r.id} className="py-2.5 flex items-center gap-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium truncate">
                    {r.name} <span className="text-slate-500 font-normal">· {r.type}</span>
                  </p>
                  <div className="flex items-center gap-2 mt-1">
                    <div className="h-1.5 w-32 rounded-full bg-white/10 overflow-hidden">
                      <div className="h-full bg-neon-blue" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-xs text-slate-400">
                      {!r.started ? "Sent, not started yet" : `On question ${Math.min(r.answered + 1, r.total)} of ${r.total}`}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {r.direct ? "Sent to DMs (dashboard or /apply)" : "From a panel"} · {ago(r.sentAt)}
                  </p>
                </div>
                <button type="button" onClick={() => cancel(r)} className="text-xs text-slate-500 hover:text-rose-400 shrink-0">
                  Cancel
                </button>
              </div>
            );
          })}
          {data.finished.map((a) => (
            <div key={a.id} className="py-2.5 flex items-center gap-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium truncate">
                  {a.name} <span className="text-slate-500 font-normal">· {a.type}</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  <span className={STATUS[a.status][1]}>✓ {STATUS[a.status][0]}</span> · {ago(a.at)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
      {data && data.finished.length > 0 && <p className="text-[11px] text-slate-500 mt-2">Finished ones stay here for 3 days. Their answers are in the Submissions tab and your review channel.</p>}
    </NeonCard>
  );
}

function SendToDms({ guildId, types, onSent }: { guildId: string; types: ApplicationTypeRow[]; onSent?: () => void }) {
  const usable = types.filter((t) => t.enabled && t.questions.length > 0);
  const [typeId, setTypeId] = useState("");
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [preview, setPreview] = useState<{ to: string; dm: ApplicationDmPreview } | null>(null);
  const [help, setHelp] = useState(false);
  const picked = usable.find((t) => t.id === typeId) ?? usable[0];

  async function send() {
    if (!picked || !who.trim() || busy) return;
    setBusy(true);
    setNote(null);
    setPreview(null);
    try {
      const r = await api.sendApplicationDm(guildId, picked.id, who.trim());
      setNote({ ok: true, text: r.message });
      if (r.preview) setPreview({ to: r.message.replace(/^Sent to (.*?)\. .*$/, "$1"), dm: r.preview });
      setWho("");
      onSent?.();
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't send it." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <NeonCard>
      <p className="font-semibold">📨 Send an application to someone&apos;s DMs</p>
      <p className="text-xs text-slate-500 mt-1 mb-3">
        Spartacus DMs them the application and they answer right there. They don&apos;t have to join your server first. When you accept them, they get a one-time invite link and their roles when they join.
        In Discord, <span className="font-mono text-slate-300">/apply</span> does the same: members apply themselves, and staff add <span className="font-mono text-slate-300">user</span> to send it to someone. Flip the <span className="font-mono text-slate-300">/apply</span> switch on each application below to list it there.
      </p>
      {usable.length === 0 ? (
        <p className="text-sm text-slate-400">Make an application type below (and switch it on) first.</p>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto]">
            <select aria-label="Application" value={picked?.id ?? ""} onChange={(e) => setTypeId(e.target.value)} className="bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm min-w-0">
              {usable.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.emoji ? `${t.emoji} ` : ""}
                  {t.name}
                </option>
              ))}
            </select>
            <input
              aria-label="User ID or username"
              placeholder="Their user ID, or username if they're in your server"
              value={who}
              onChange={(e) => setWho(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && send()}
              className="bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm min-w-0"
            />
            <button onClick={send} disabled={busy || !who.trim()} className="neon-button-sm disabled:opacity-50">
              {busy ? "Sending…" : "Send to DMs"}
            </button>
          </div>
          {note && <p className={`text-sm mt-2 ${note.ok ? "text-emerald-400" : "text-rose-400"}`}>{note.ok ? "✅ " : "⚠️ "}{note.text}</p>}
          {preview && <DmPreviewCard preview={preview.dm} to={preview.to} onClose={() => setPreview(null)} />}
          <button type="button" onClick={() => setHelp(!help)} className="text-xs text-slate-500 hover:text-neon-blue mt-2">
            {help ? "Hide" : "How do I get someone's user ID?"}
          </button>
          {help && (
            <ul className="text-xs text-slate-400 mt-2 space-y-1 list-disc pl-5">
              <li>In Discord: Settings › Advanced › turn on <b>Developer Mode</b>.</li>
              <li>Right-click (or long-press) their name anywhere and tap <b>Copy User ID</b>.</li>
              <li>
                Discord only lets bots DM people who share a server with the bot and allow DMs. If the send fails, send them your server invite instead.
              </li>
            </ul>
          )}
        </>
      )}
    </NeonCard>
  );
}

// 🔗 Join links: a Discord invite for one application (say, the FUBAR clan).
// Whoever joins with it gets the link's roles right away and that
// application in their DMs. Your normal server invite stays as it is.
function JoinLinks({ guildId, types }: { guildId: string; types: ApplicationTypeRow[] }) {
  const confirm = useConfirm();
  const usable = types.filter((t) => t.enabled && t.questions.length > 0);
  const [links, setLinks] = useState<ApplicationJoinLinkRow[]>([]);
  const [channels, setChannels] = useState<DiscordChannelOption[]>([]);
  const [typeId, setTypeId] = useState("");
  const [label, setLabel] = useState("");
  const [channelId, setChannelId] = useState<string | null>(null);
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [sendApp, setSendApp] = useState(true);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [copied, setCopied] = useState("");
  const picked = usable.find((t) => t.id === typeId) ?? usable[0];

  useEffect(() => {
    api.getApplicationJoinLinks(guildId).then(setLinks).catch(() => null);
    api.getDiscordChannels(guildId).then((r) => setChannels(r.textChannels)).catch(() => null);
  }, [guildId]);

  const channelName = (id: string) => {
    const c = channels.find((x) => x.id === id);
    return c ? `#${c.name}` : "a channel";
  };
  const typeName = (id: string) => {
    const t = types.find((x) => x.id === id);
    return t ? `${t.emoji ? `${t.emoji} ` : ""}${t.name}` : "a deleted application";
  };

  async function make() {
    if (!picked || !channelId || busy) return;
    setBusy(true);
    setNote(null);
    try {
      const row = await api.addApplicationJoinLink(guildId, { typeId: picked.id, channelId, label: label.trim(), roleIds, sendApp });
      setLinks((l) => [...l, row]);
      setNote({ ok: true, text: `Made it: ${row.url}` });
      setLabel("");
      setRoleIds([]);
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't make the link." });
    } finally {
      setBusy(false);
    }
  }
  async function patch(link: ApplicationJoinLinkRow, change: Partial<Pick<ApplicationJoinLinkRow, "label" | "roleIds" | "sendApp">>) {
    setLinks((l) => l.map((x) => (x.id === link.id ? { ...x, ...change } : x)));
    await api.updateApplicationJoinLink(guildId, link.id, change).catch(() => null);
  }
  async function remove(link: ApplicationJoinLinkRow) {
    if (!(await confirm(`Delete the "${link.label}" join link? ${link.url} stops working.`))) return;
    await api.deleteApplicationJoinLink(guildId, link.id).catch(() => null);
    setLinks((l) => l.filter((x) => x.id !== link.id));
  }
  const copy = (url: string) =>
    navigator.clipboard
      .writeText(url)
      .then(() => {
        setCopied(url);
        setTimeout(() => setCopied(""), 1500);
      })
      .catch(() => null);

  return (
    <NeonCard>
      <p className="font-semibold">🔗 Join links</p>
      <p className="text-xs text-slate-500 mt-1 mb-3">
        A Discord invite for one application, like one link per clan. Whoever joins with it gets the roles you pick right away (so they only see that clan&apos;s channels) and that application in their DMs. Your normal server invite isn&apos;t changed.
      </p>
      {usable.length === 0 ? (
        <p className="text-sm text-slate-400">Make an application type below (and switch it on) first.</p>
      ) : (
        <div className="rounded-lg border border-white/10 p-3 space-y-3">
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs text-slate-500">Application</span>
              <select value={picked?.id ?? ""} onChange={(e) => setTypeId(e.target.value)} className="mt-1 w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm">
                {usable.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.emoji ? `${t.emoji} ` : ""}
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-slate-500">Name (only you see it)</span>
              <input value={label} maxLength={60} placeholder={picked ? `${picked.name} link` : ""} onChange={(e) => setLabel(e.target.value)} className="mt-1 w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm" />
            </label>
          </div>
          <div>
            <span className="text-xs text-slate-500 block mb-1">Channel it opens</span>
            <ChannelSelect guildId={guildId} value={channelId} onChange={setChannelId} />
          </div>
          <div>
            <span className="text-xs text-slate-500 block mb-1">Roles they get when they join (optional)</span>
            <RoleChipPicker guildId={guildId} value={roleIds} onChange={setRoleIds} />
          </div>
          <SwitchRow label="Send the application to their DMs" hint="It starts as soon as they join, no button to find." enabled={sendApp} onChange={setSendApp} />
          <button onClick={make} disabled={busy || !channelId} className="neon-button-sm disabled:opacity-50">
            {busy ? "Making…" : "Make join link"}
          </button>
          {note && <p className={`text-sm ${note.ok ? "text-emerald-400" : "text-rose-400"}`}>{note.ok ? "✅ " : "⚠️ "}{note.text}</p>}
        </div>
      )}

      {links.length > 0 && (
        <div className="mt-3 divide-y divide-white/5">
          {links.map((l) => (
            <div key={l.id} className="py-3 text-sm space-y-2">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <p className="font-medium">{l.label}</p>
                  <p className="text-xs text-slate-500">
                    {typeName(l.typeId)} · opens {channelName(l.channelId)} · {l.uses} joined
                  </p>
                </div>
                <button onClick={() => remove(l)} className="text-xs text-slate-500 hover:text-rose-400">
                  Delete
                </button>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input readOnly value={l.url} onFocus={(e) => e.target.select()} aria-label={`${l.label} link`} className="w-full min-w-0 bg-base-950 border border-white/10 rounded-lg p-2 text-xs font-mono" />
                <button onClick={() => copy(l.url)} className="neon-button-sm shrink-0">
                  {copied === l.url ? "Copied ✓" : "Copy link"}
                </button>
              </div>
              <div>
                <span className="text-xs text-slate-500 block mb-1">Roles they get when they join</span>
                <RoleChipPicker guildId={guildId} value={l.roleIds} onChange={(ids) => patch(l, { roleIds: ids })} />
              </div>
              <SwitchRow label="Send the application to their DMs" enabled={l.sendApp} onChange={(v) => patch(l, { sendApp: v })} />
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-slate-500 mt-3">
        Spartacus needs the <b>Manage Server</b> permission to tell which link someone used, and its role must sit above the roles it gives.
      </p>
    </NeonCard>
  );
}

function TypesTab({ guildId }: { guildId: string }) {
  const confirm = useConfirm();
  const [types, setTypes] = useState<ApplicationTypeRow[]>([]);
  const [panels, setPanels] = useState<ApplicationPanelRow[]>([]);
  const [editing, setEditing] = useState<Partial<ApplicationTypeRow> | null>(null);
  const [progressBump, setProgressBump] = useState(0);
  const [responseLabelDraft, setResponseLabelDraft] = useState("");
  const [responseMessageDraft, setResponseMessageDraft] = useState("");
  const [error, setError] = useState<string | null>(null);

  function refresh() {
    api.getApplicationTypes(guildId).then(setTypes);
    api.getApplicationPanels(guildId).then(setPanels);
  }
  useEffect(refresh, [guildId]);

  const inUse = new Set(panels.flatMap((p) => p.typeIds));

  const flow: AppFlow = cleanAppFlow(editing?.flow);
  function setFlow(change: Partial<AppFlow>) {
    if (!editing) return;
    setEditing({ ...editing, flow: { ...flow, ...change } });
  }

  function addCustomResponse() {
    if (!editing || !responseLabelDraft.trim() || !responseMessageDraft.trim()) return;
    if ((editing.customResponses ?? []).length >= 3) return;
    setEditing({
      ...editing,
      customResponses: [...(editing.customResponses ?? []), { label: responseLabelDraft.trim(), message: responseMessageDraft.trim() }],
    });
    setResponseLabelDraft("");
    setResponseMessageDraft("");
  }

  function removeCustomResponse(index: number) {
    if (!editing) return;
    setEditing({ ...editing, customResponses: (editing.customResponses ?? []).filter((_, i) => i !== index) });
  }

  async function save() {
    if (!editing?.name || (editing.questions?.length ?? 0) === 0) {
      setError("Enter a name and add at least one question before saving.");
      return;
    }
    const bad = (editing.questions ?? []).findIndex((q) => questionProblem(q));
    if (bad >= 0) {
      setError(`Question ${bad + 1}: ${questionProblem(editing.questions![bad])}`);
      return;
    }
    setError(null);
    if (editing.id) await api.updateApplicationType(guildId, editing.id, editing);
    else await api.addApplicationType(guildId, editing);
    setEditing(null);
    refresh();
  }

  async function remove(t: ApplicationTypeRow) {
    if (!(await confirm(`Delete the "${t.name}" application type? Any panel offering it will drop it as an option.`))) return;
    await api.deleteApplicationType(guildId, t.id);
    refresh();
  }

  async function toggleSlash(t: ApplicationTypeRow) {
    await api.updateApplicationType(guildId, t.id, { slashCommand: !t.slashCommand });
    refresh();
  }

  async function toggleEnabled(t: ApplicationTypeRow) {
    await api.updateApplicationType(guildId, t.id, { enabled: !t.enabled });
    refresh();
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <p className="text-sm text-slate-400 max-w-2xl">
          Application types define the questions asked, who reviews it, and the accept/deny messages sent back to the applicant.
        </p>
        <button onClick={() => { setError(null); setEditing({ ...EMPTY_TYPE, flow: { ...APP_FLOW_DEFAULTS } }); }} className="neon-button-sm shrink-0">
          + New type
        </button>
      </div>

      <ClanStarter
        guildId={guildId}
        onReady={(type) => {
          setError(null);
          setEditing(type);
          // The filled-in application opens further down; take them to it.
          setTimeout(() => document.getElementById("type-editor")?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
        }}
      />

      <SendToDms guildId={guildId} types={types} onSent={() => setProgressBump((n) => n + 1)} />
      <JoinLinks guildId={guildId} types={types} />
      <InProgress guildId={guildId} bump={progressBump} />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard label="Types" value={types.length} />
        <StatCard label="Enabled" value={types.filter((t) => t.enabled).length} />
        <StatCard label="Disabled" value={types.filter((t) => !t.enabled).length} />
        <StatCard label="In use on panels" value={types.filter((t) => inUse.has(t.id)).length} />
      </div>

      {editing && (
        <div id="type-editor" className="scroll-mt-20">
        <NeonCard>
          <p className="font-medium mb-3">{editing.id ? "Edit Type" : "New Type"}</p>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 mb-4">
            <div>
              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
                Name
                <Required />
              </label>
              <input
                className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                value={editing.name ?? ""}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
              />
            </div>
            <div>
              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Emoji</label>
              <div className="w-44">
                <EmojiPicker guildId={guildId} popover value={editing.emoji ?? ""} onChange={(emoji) => setEditing({ ...editing, emoji })} placeholder="📝" />
              </div>
            </div>
          </div>

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Description</label>
          <input
            className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4"
            value={editing.description ?? ""}
            onChange={(e) => setEditing({ ...editing, description: e.target.value })}
          />

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Review Channel</label>
          <ChannelSelect guildId={guildId} value={editing.reviewChannelId ?? null} onChange={(id) => setEditing({ ...editing, reviewChannelId: id })} />

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Staff Roles Pinged</label>
          <RoleChipPicker guildId={guildId} value={editing.staffRoleIds ?? []} onChange={(ids) => setEditing({ ...editing, staffRoleIds: ids })} />

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
            Questions (unlimited)
            <Required />
          </label>
          <p className="text-xs text-slate-600 mb-2">
            Each question is DM&apos;d as its own embed, one at a time. Tap a question to change how it&apos;s answered: typed, buttons or a drop-down menu.
          </p>
          <QuestionsEditor questions={editing.questions ?? []} onChange={(questions) => setEditing({ ...editing, questions })} />

          <div className="border border-white/10 rounded-lg p-4 mb-4">
            <p className="font-medium text-sm mb-1">Question look</p>
            <p className="text-xs text-slate-500 mb-3">How every question embed looks in their DMs.</p>
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Color</label>
            <ColorRow value={flow.questionColor} onChange={(questionColor) => setFlow({ questionColor })} />
            <SwitchRow label="Show “Question 2 of 5”" hint="Small line at the top of each question" enabled={flow.showNumber} onChange={(showNumber) => setFlow({ showNumber })} />
            <SwitchRow label="Show progress bar" hint="▰▰▱▱▱ at the bottom of each question" enabled={flow.showBar} onChange={(showBar) => setFlow({ showBar })} />
            <SwitchRow label="Cancel button" hint="Lets them stop the application any time" enabled={flow.cancelButton} onChange={(cancelButton) => setFlow({ cancelButton })} />
          </div>

          <div className="border border-white/10 rounded-lg p-4 mb-4">
            <p className="font-medium text-sm mb-1">Opening message</p>
            <p className="text-xs text-slate-500 mb-3">Sent on its own when they tap Apply. The first question is always its own message.</p>
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Then</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
              <button type="button" aria-pressed={flow.introMode === "button"} onClick={() => setFlow({ introMode: "button" })} className={chipClass(flow.introMode === "button")}>
                <span className="block font-medium">Wait for a Start button</span>
                <span className="block text-xs text-slate-500">Questions begin when they tap it</span>
              </button>
              <button type="button" aria-pressed={flow.introMode === "auto"} onClick={() => setFlow({ introMode: "auto" })} className={chipClass(flow.introMode === "auto")}>
                <span className="block font-medium">Send question 1 right after</span>
                <span className="block text-xs text-slate-500">As its own separate message</span>
              </button>
            </div>
            {flow.introMode === "button" && (
              <>
                <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Start button text</label>
                <input
                  className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4"
                  maxLength={80}
                  value={flow.startLabel}
                  onChange={(e) => setFlow({ startLabel: e.target.value })}
                />
              </>
            )}
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Title</label>
            <input
              className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-4"
              maxLength={256}
              value={flow.introTitle}
              onChange={(e) => setFlow({ introTitle: e.target.value })}
              placeholder="📋 {type}"
            />
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Color</label>
            <ColorRow value={flow.introColor} onChange={(introColor) => setFlow({ introColor })} />
          </div>

          <ReplyEmbedsProvider guildId={guildId} module="application" typeId={editing.id}>
          <ReplyMessage replyKey="introMessage" title="Opening Message (DM)" text={editing.introMessage} fallback={appDefaultIntro(flow)} color={flow.introColor} tokens={INTRO_TOKENS} tokenValues={{ "{type}": editing.name || "Staff", "{count}": String(editing.questions?.length ?? 0), "{start}": flow.startLabel }}>
          <textarea
            className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-1"
            rows={4}
            value={editing.introMessage ?? ""}
            onChange={(e) => setEditing({ ...editing, introMessage: e.target.value })}
            placeholder={appDefaultIntro(flow)}
          />
          <p className="text-xs text-slate-600 mb-1">
            Shown inside the embed above with its title and color. Use {"{count}"} for how many questions and {"{start}"} for the button text. Leave blank to use the default wording.
          </p>
          </ReplyMessage>
          <div className="mb-4" />

          <ReplyMessage replyKey="submittedMessage" title="Submitted Confirmation (DM)" text={editing.submittedMessage} fallback={"✅ Thanks — your application has been submitted for review!"} color="#4C8DFF" tokens={APP_TOKENS} tokenValues={{ "{type}": editing.name || "Staff" }}>
          <textarea
            className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm mb-1"
            rows={2}
            value={editing.submittedMessage ?? ""}
            onChange={(e) => setEditing({ ...editing, submittedMessage: e.target.value })}
            placeholder="✅ Thanks — your application has been submitted for review!"
          />
          <p className="text-xs text-slate-600 mb-1">Sent right after the last question is answered.</p>
          </ReplyMessage>
          <div className="mb-4" />

          <div className="border border-white/10 rounded-lg p-4 mb-4">
            <p className="font-medium text-sm mb-1">When accepted</p>
            <p className="text-xs text-slate-500 mb-3">
              Done the moment staff tap Accept. The bot&apos;s role must be above these roles in Server Settings › Roles.
            </p>
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Give these roles</label>
            <RoleChipPicker guildId={guildId} value={editing.acceptRoleIds ?? []} onChange={(ids) => setEditing({ ...editing, acceptRoleIds: ids })} />
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Take away these roles</label>
            <RoleChipPicker guildId={guildId} value={editing.removeRoleIds ?? []} onChange={(ids) => setEditing({ ...editing, removeRoleIds: ids })} />
          </div>

          <ReplyMessage replyKey="acceptMessage" title="Accept Message (DM)" text={editing.acceptMessage} fallback={"🎉 Your application for {type} was accepted!"} color="#22C55E" tokens={APP_TOKENS} tokenValues={{ "{type}": editing.name || "Staff" }}>
          <textarea
            className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
            rows={2}
            value={editing.acceptMessage ?? ""}
            onChange={(e) => setEditing({ ...editing, acceptMessage: e.target.value })}
          />
          </ReplyMessage>
          <div className="mb-4" />

          <ReplyMessage replyKey="denyMessage" title="Deny Message (DM)" text={editing.denyMessage} fallback={"Your application for {type} was not accepted this time."} color="#EF4444" tokens={APP_TOKENS} tokenValues={{ "{type}": editing.name || "Staff" }}>
          <textarea
            className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
            rows={2}
            value={editing.denyMessage ?? ""}
            onChange={(e) => setEditing({ ...editing, denyMessage: e.target.value })}
          />
          </ReplyMessage>
          <p className="text-xs text-slate-600 mt-1 mb-4">Use {"{type}"} to reference the application type's name.</p>
          </ReplyEmbedsProvider>

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Custom Response Buttons (up to 3)</label>
          <p className="text-xs text-slate-600 mb-2">
            Extra buttons on the review message next to Accept/Deny — clicking one DMs the applicant your message here without changing their status
            (Accept/Deny still work afterward).
          </p>
          <div className="space-y-1.5 mb-2">
            {(editing.customResponses ?? []).map((r, i) => (
              <div key={i} className="flex items-center justify-between bg-base-950 border border-white/10 rounded-lg px-3 py-2 text-sm gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{r.label}</p>
                  <p className="text-xs text-slate-500 truncate">{r.message}</p>
                </div>
                <button onClick={() => removeCustomResponse(i)} className="text-slate-500 hover:text-rose-400 shrink-0">
                  ×
                </button>
              </div>
            ))}
            {(editing.customResponses ?? []).length === 0 && <span className="text-xs text-slate-500">No custom buttons added yet.</span>}
          </div>
          {(editing.customResponses ?? []).length < 3 && (
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_2fr_auto] gap-2 mb-4">
              <input
                className="bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                placeholder="Button label (e.g. Waitlisted)"
                value={responseLabelDraft}
                onChange={(e) => setResponseLabelDraft(e.target.value)}
              />
              <input
                className="bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                placeholder="Message to DM the applicant"
                value={responseMessageDraft}
                onChange={(e) => setResponseMessageDraft(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addCustomResponse()}
              />
              <button
                onClick={addCustomResponse}
                disabled={!responseLabelDraft.trim() || !responseMessageDraft.trim()}
                className="neon-button-sm disabled:opacity-50"
              >
                Add
              </button>
            </div>
          )}

          <div className="flex gap-2">
            <button onClick={save} disabled={!editing.name || (editing.questions?.length ?? 0) === 0} className="neon-button disabled:opacity-50">
              Save Type
            </button>
            <button onClick={() => { setError(null); setEditing(null); }} className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200">
              Cancel
            </button>
          </div>
          <FormError message={error} />
        </NeonCard>
        </div>
      )}

      <NeonCard>
        {types.length === 0 ? (
          <EmptyState
            icon="📁"
            title="No application types yet"
            desc="Create a type for each kind of application (Staff, Partner, Builder, etc.). Each type becomes a selectable option on every panel that references it."
            action={
              <button onClick={() => { setError(null); setEditing({ ...EMPTY_TYPE, flow: { ...APP_FLOW_DEFAULTS } }); }} className="neon-button">
                Create your first application type
              </button>
            }
          />
        ) : (
          <div className="divide-y divide-white/5">
            {types.map((t) => (
              <div key={t.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <p className="font-medium">
                    {t.emoji ? `${t.emoji} ` : ""}
                    {t.name}
                    {inUse.has(t.id) && <span className="text-xs text-slate-500 ml-2">· in use</span>}
                  </p>
                  <p className="text-xs text-slate-500">
                    {t.questions.length} question(s) · {t.staffRoleIds.length} staff role(s)
                    {t.slashCommand && <span className="text-neon-blue"> · in /apply</span>}
                  </p>
                </div>
                <div className="flex items-center gap-3 flex-wrap justify-end">
                  <span title="Shows up in the /apply command's list while typing" className="flex items-center gap-1.5 text-xs text-slate-400">
                    /apply
                    <ToggleSwitch enabled={!!t.slashCommand} onChange={() => toggleSlash(t)} label={`Show ${t.name} in /apply`} />
                  </span>
                  <ToggleSwitch enabled={t.enabled} onChange={() => toggleEnabled(t)} label="Enabled" />
                  <button onClick={() => { setError(null); setEditing(editableType(t)); }} className="text-xs text-slate-500 hover:text-neon-blue">
                    Edit
                  </button>
                  <button onClick={() => remove(t)} className="text-slate-500 hover:text-rose-400 text-xs">
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </NeonCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------

function SubmissionsTab({ guildId }: { guildId: string }) {
  const [view, setView] = useState<ApplicationStatus | "ALL">("PENDING");
  const [counts, setCounts] = useState<ApplicationCounts | null>(null);
  const [rows, setRows] = useState<ApplicationRow[]>([]);
  const [types, setTypes] = useState<ApplicationTypeRow[]>([]);
  const { displayName, user } = useMemberNames(guildId, rows.map((r) => r.userId));

  function refresh() {
    api.getApplicationCounts(guildId).then(setCounts);
    api.getApplications(guildId, view === "ALL" ? undefined : view).then(setRows);
    api.getApplicationTypes(guildId).then(setTypes);
  }
  useEffect(refresh, [guildId, view]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-400">Browse submissions. Accept/Deny happens via the buttons on the review message posted in Discord.</p>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <StatCard label="Pending" value={counts?.pending ?? 0} />
        <StatCard label="Accepted" value={counts?.accepted ?? 0} />
        <StatCard label="Denied" value={counts?.denied ?? 0} />
      </div>

      <div className="flex gap-2 flex-wrap">
        {(["PENDING", "ACCEPTED", "DENIED", "ALL"] as const).map((v) => (
          <button
            key={v}
            onClick={() => setView(v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors capitalize ${
              view === v ? "bg-base-800 border-neon-blue/40 text-neon-blue" : "bg-base-950 border-white/10 text-slate-400 hover:text-slate-200"
            }`}
          >
            {v.toLowerCase()}
          </button>
        ))}
      </div>

      <NeonCard>
        {rows.length === 0 ? (
          <EmptyState icon="📥" title={`No ${view === "ALL" ? "" : view.toLowerCase()} submissions`} desc="Submissions land here as soon as a member applies." />
        ) : (
          <div className="divide-y divide-white/5">
            {rows.map((r) => {
              const type = types.find((t) => t.id === r.typeId);
              return (
                <div key={r.id} className="py-3 text-sm">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-medium">
                      {user(r.userId)} {type ? `· ${type.emoji ?? ""} ${type.name}` : ""}
                    </span>
                    <span className="text-xs text-slate-500">{r.status.toLowerCase()}</span>
                  </div>
                  <p className="text-xs text-slate-500">{new Date(r.createdAt).toLocaleString()}</p>
                </div>
              );
            })}
          </div>
        )}
      </NeonCard>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

function SettingsTab({ guildId }: { guildId: string }) {
  const [settings, setSettings] = useState<ApplicationSettingsRow | null>(null);

  useEffect(() => {
    api.getApplicationSettings(guildId).then(setSettings);
  }, [guildId]);

  async function persist(next: ApplicationSettingsRow) {
    setSettings(next);
    await api.setApplicationSettings(guildId, next);
  }

  if (!settings) return <p className="text-slate-400">Loading…</p>;

  return (
    <div className="space-y-4 max-w-2xl">
      <p className="text-sm text-slate-400">Guild-wide application settings. Per-type overrides (review channel, staff roles, questions, …) live on each type.</p>

      <NeonCard>
        <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Default Log Channel</label>
        <p className="text-xs text-slate-500 mb-2">Used as a fallback review channel for any type that doesn't set its own.</p>
        <ChannelSelect guildId={guildId} value={settings.logChannelId} onChange={(id) => persist({ ...settings, logChannelId: id })} />
      </NeonCard>

      <NeonCard>
        <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Default Support Roles</label>
        <p className="text-xs text-slate-500 mb-2">Pinged on every submission in addition to each type's own staff roles.</p>
        <RoleChipPicker guildId={guildId} value={settings.supportRoleIds} onChange={(ids) => persist({ ...settings, supportRoleIds: ids })} />
      </NeonCard>
    </div>
  );
}

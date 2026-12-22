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
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage, DiscordSelect } from "../../../../components/ui/DiscordPreview";
import { ChoiceCard, StepIntro, Stepper, WizardNav, type WizardStep } from "../../../../components/applications/Wizard";
import { ForumPicker, ReviewPostPreview, ReviewQuestionsEditor } from "../../../../components/reviews/ReviewParts";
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
  appFillTokens,
  appHowToAnswer,
  appProgressBar,
  appWordCount,
  appWordTag,
  clanRoleBareName,
  cleanClanRoles,
  appOptionsMax,
  cleanAppFlow,
  cleanAppQuestions,
  cleanAppReview,
  cleanAppDecide,
  appReasonWords,
  isChoiceKind,
  type AppReviewSetup,
  type AppDecide,
  type AppButtonStyle,
  type AppFlow,
  type AppQuestion,
  type AppQuestionKind,
  type AppWordCountStyle,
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
  type TrialCallRow,
} from "../../../../lib/api";

type Tab = "panels" | "types" | "submissions" | "trial" | "settings";

const TABS: Array<{ key: Tab; label: string; icon: string }> = [
  { key: "types", label: "Applications", icon: "📝" },
  { key: "panels", label: "Panels", icon: "📌" },
  { key: "submissions", label: "Submissions", icon: "📥" },
  { key: "trial", label: "Trial Mods", icon: "📋" },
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
  const [tab, setTab] = useState<Tab>("types");

  return (
    <div>
      <ModuleHeader
        guildId={params.guildId}
        moduleKey="APPLICATIONS"
        title="Applications"
        description="Members tap Apply on a panel or use /apply, then answer one question at a time in their DMs. Staff get the answers with Accept and Deny buttons."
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
      {tab === "types" && <TypesTab guildId={params.guildId} onGoToPanels={() => setTab("panels")} />}
      {tab === "submissions" && <SubmissionsTab guildId={params.guildId} />}
      {tab === "trial" && <TrialReport guildId={params.guildId} />}
      {tab === "settings" && <SettingsTab guildId={params.guildId} />}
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
  return { label: "", kind, required: true, hint: "", options: isChoiceKind(kind) ? ["Yes", "No"] : [], btnStyle: "primary", multi: false, minWords: 0 };
}

function questionProblem(q: AppQuestion): string | null {
  if (!q.label.trim()) return "Type the question.";
  if (isChoiceKind(q.kind) && q.options.filter((o) => o.trim()).length < 2) return "Add at least 2 choices.";
  return null;
}

function QuestionsEditor({
  questions,
  onChange,
  onOpenChange,
  enforceMin = true,
}: {
  questions: AppQuestion[];
  /** Off: answers under the minimum still go through. */
  enforceMin?: boolean;
  onChange: (next: AppQuestion[]) => void;
  /** Tells the live preview which question is open. */
  onOpenChange?: (i: number | null) => void;
}) {
  const [open, setOpenState] = useState<number | null>(null);
  const setOpen = (i: number | null) => {
    setOpenState(i);
    onOpenChange?.(i);
  };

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
    patch(i, { kind, options, multi: kind === "menu" ? q.multi : false, minWords: isChoiceKind(kind) ? 0 : q.minWords });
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
                      {!isChoiceKind(q.kind) && q.minWords ? <span className="text-neon-blue"> · {q.minWords}+ words</span> : null}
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

                  {!isChoiceKind(q.kind) && (
                    <div className="flex items-center justify-between gap-3 py-2">
                      <span>
                        <span className="block text-sm">Minimum words</span>
                        <span className="block text-xs text-slate-500">
                          {q.minWords
                            ? enforceMin
                              ? `Answers under ${q.minWords} words are sent back and they're asked to write more.`
                              : `Shorter answers still go through. Staff see the count next to it.`
                            : "0 = off. Stops one-word answers like \"yes\"."}
                        </span>
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={500}
                        aria-label="Minimum words"
                        value={q.minWords ?? 0}
                        onChange={(e) => patch(i, { minWords: Math.max(0, Math.min(500, Math.floor(Number(e.target.value) || 0))) })}
                        className="w-20 shrink-0 bg-base-900 border border-white/10 rounded-lg p-2 text-sm text-center"
                      />
                    </div>
                  )}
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

// ---- Templates: a starting point for someone who has never made one ----

function tq(label: string, kind: AppQuestionKind, hint: string, extra: Partial<AppQuestion> = {}): AppQuestion {
  return { label, kind, required: true, hint, options: [], btnStyle: "primary", multi: false, minWords: 0, ...extra };
}

const MOD_TEMPLATE: Partial<ApplicationTypeRow> = {
  name: "Moderator",
  emoji: "🛡️",
  description: "Help keep chat, voice and tickets fun and fair.",
  questions: [
    tq("How old are you?", "buttons", "Pick one. Mods need to be 16 or older.", { options: ["16–17", "18–24", "25–34", "35+"] }),
    tq("What's your time zone, and when are you usually on?", "short", "Give your time zone and the days and times you're usually around. Example: CST, weeknights 7–11pm and most of Saturday."),
    tq("Why do you want to be a moderator here?", "long", "At least 50 words. Tell us what you like about this server and what you'd bring to the team. \"I want to help\" alone isn't enough.", { minWords: 50 }),
    tq("Have you moderated before? Tell us about it.", "long", "At least 30 words. Where, what you did, and one thing you learned. No experience? That's fine: tell us what would make you good at it.", { minWords: 30 }),
    tq("Two members start arguing in #general. It gets personal, and others are joining in. What do you do, step by step?", "long", "At least 60 words. Go step by step: what you'd say, who you'd talk to, and when you'd use a timeout.", { minWords: 60 }),
    tq("A good friend of yours breaks a rule. What do you do?", "long", "At least 40 words. Say what you'd do and whether it would be different from someone you don't know. Be honest.", { minWords: 40 }),
    tq("Someone says another member is bothering them, but has no screenshots. What do you do?", "long", "At least 50 words. Walk us through how you'd find out what happened, keep the person safe, and decide what happens next.", { minWords: 50 }),
    tq("Tell us about a time you got something wrong.", "long", "At least 40 words. It can be from a game, school, work or Discord. We want to see how you handle it, not a perfect story.", { minWords: 40 }),
    tq("What's one thing you'd change or add to make this server better?", "long", "At least 20 words. One idea and why it would help. It can be small.", { minWords: 20 }),
    tq("Do you understand new mods start as a Trial Mod for 2 weeks?", "buttons", "Disagreements are talked about in staff chat, never in public channels.", { options: ["Yes, I understand", "I have a question first"] }),
  ],
  submittedMessage: "✅ Thanks! Your {type} application is in. Staff will look at it within 5 days.",
  acceptMessage: "🎉 You're in! You start as a Trial Mod for 2 weeks. Check the staff channels for what's next.",
  denyMessage: "Thanks for applying for {type}. Not this time, but you can apply again in 30 days.",
  customResponses: [{ label: "🎙️ Invite to voice chat", message: "Thanks for applying! Can you hop in a voice chat with staff this week? Reply here with a time that works." }],
};

const CREATOR_TEMPLATE: Partial<ApplicationTypeRow> = {
  name: "Content Creator",
  emoji: "🎥",
  description: "Get the creator role and your streams shared.",
  questions: [
    tq("Link your channel", "short", "Kick, Twitch, YouTube or TikTok link."),
    tq("Where do you mostly post?", "buttons", "Pick the main one.", { options: ["Kick", "Twitch", "YouTube", "TikTok"] }),
    tq("When do you stream or post?", "short", "Days and times. Example: Mon/Wed/Fri 7pm CST."),
    tq("What kind of content do you make?", "long", "At least 25 words. Games, style, and who watches.", { minWords: 25 }),
  ],
  submittedMessage: "✅ Thanks! Your {type} application is in. We'll check out your channel and get back to you.",
  acceptMessage: "🎉 Welcome aboard! You now have the creator role.",
  denyMessage: "Thanks for applying for {type}. Not this time, but feel free to apply again later.",
};

const TEMPLATES: Array<{ key: string; icon: string; title: string; desc: string }> = [
  { key: "blank", icon: "📝", title: "Blank", desc: "Start from nothing. You write every question." },
  { key: "mod", icon: "🛡️", title: "Staff or moderator", desc: "10 questions that make people think, with word minimums." },
  { key: "clan", icon: "🏴", title: "ROB RUN clan", desc: "Makes the clan roles, then fills in a recruit application." },
  { key: "creator", icon: "🎥", title: "Creator or partner", desc: "Channel link, schedule and content questions." },
];

function templateType(key: string): Partial<ApplicationTypeRow> {
  const base: Partial<ApplicationTypeRow> = { ...EMPTY_TYPE, flow: { ...APP_FLOW_DEFAULTS } };
  const t = key === "mod" ? MOD_TEMPLATE : key === "creator" ? CREATOR_TEMPLATE : null;
  if (!t) return base;
  return { ...base, ...t, questions: (t.questions ?? []).map((q) => ({ ...q, options: [...q.options] })), customResponses: [...(t.customResponses ?? [])] };
}

const TYPE_STEPS: WizardStep[] = [
  { key: "start", label: "Start", title: "Pick a starting point", intro: "A template fills in the questions, messages and roles for you. You can change every part of it in the next steps.", tip: "Never made one before? Pick the template closest to what you need. It's quicker to change a few questions than to write them all." },
  { key: "name", label: "Name", title: "Name your application", intro: "This is what members see on the apply button and in /apply.", tip: "Keep the name short, like \"Moderator\" or \"Clan member\". The description is one line that says who should apply." },
  { key: "questions", label: "Questions", title: "Add your questions", intro: "Spartacus sends these in the member's DMs, one at a time. Tap a question to open it and change it.", tip: "Ask 5–10 questions. Use buttons for quick facts (age, yes/no) and long answers for \"why\" and \"what would you do\". Set Minimum words so people can't just answer \"yes\"." },
  { key: "review", label: "Where it goes", title: "Where finished applications go", intro: "When someone finishes, Spartacus posts their answers in this channel with Accept and Deny buttons.", tip: "Pick a channel only staff can see. Ping the role that should check it, so nobody misses one." },
  { key: "decide", label: "Who decides", title: "Who can accept and deny", intro: "Pick who has the final say, and who makes a call that a higher role has to check first. Nothing happens to the applicant until a trial call is checked.", tip: "Put Trial Mods under Needs a check. Their calls show on the Trial Mods tab, so you can see how they judge before giving them more access." },
  { key: "accept", label: "If accepted", title: "What happens when staff accept", intro: "Spartacus does this the moment someone presses Accept. Nothing to do by hand.", tip: "Give a starter role (like Trial Mod) instead of the full one, so new people can prove themselves first." },
  { key: "messages", label: "Messages", title: "The DMs members get", intro: "What Spartacus says when they start, when they finish, and when they're accepted or denied. Leave any box empty to use the default.", tip: "Tell people when they'll hear back. It stops \"did you get my application?\" messages." },
  { key: "look", label: "Look", title: "How the questions look", intro: "The colour and extras on every question in their DMs. The preview changes right away.", tip: "Leave the progress bar on. People finish more often when they can see how many are left." },
  { key: "rate", label: "Review", title: "Ask for a review afterwards", intro: "After staff press Accept or Deny, Spartacus can DM the applicant asking how applying went: stars first, then your questions. Each review becomes its own post in a forum.", tip: "Ask everyone, accepted and denied. Denied people often tell you the most about what was unclear." },
  { key: "finish", label: "Turn on", title: "Check and turn it on", intro: "Here's everything you set up. Fix anything with a ⚠️, then save.", tip: "Put it on a panel so members have a button to tap. Turn off /apply if it's invite-only." },
];

const roleNames = (roles: DiscordRoleOption[], ids?: string[]) => (ids ?? []).map((id) => `@${roles.find((r) => r.id === id)?.name ?? "deleted role"}`);
const channelName = (channels: DiscordChannelOption[], id?: string | null) => (id ? `#${channels.find((c) => c.id === id)?.name ?? "deleted channel"}` : null);

// One application as a card: the same card is the live preview while making it.
function TypeCard({
  t,
  roles,
  channels,
  panelNames,
  live,
  onToggleEnabled,
  onToggleSlash,
  onEdit,
  onCopy,
  onDelete,
}: {
  t: Partial<ApplicationTypeRow>;
  roles: DiscordRoleOption[];
  channels: DiscordChannelOption[];
  panelNames: string[];
  live?: boolean;
  onToggleEnabled: (v: boolean) => void;
  onToggleSlash: (v: boolean) => void;
  onEdit?: () => void;
  onCopy?: () => void;
  onDelete?: () => void;
}) {
  const n = t.questions?.length ?? 0;
  const enabled = t.enabled !== false;
  const mins = (t.questions ?? []).filter((q) => q.minWords).length;
  const pings = roleNames(roles, t.staffRoleIds);
  const gives = roleNames(roles, t.acceptRoleIds);
  return (
    <div className={`flex flex-col gap-3 rounded-xl border bg-base-900/60 p-4 ${live ? "border-neon-blue/50 shadow-[0_0_0_3px_rgba(76,141,255,0.10)]" : "border-white/10"}`}>
      <div className="flex items-center gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-base-800 text-xl">{t.emoji || "📝"}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{t.name || <span className="text-slate-500">Your application</span>}</p>
          <p className="text-xs text-slate-500">
            {n} question{n === 1 ? "" : "s"}
            {mins ? ` · ${mins} with a word minimum` : ""}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${enabled ? "bg-emerald-400/15 text-emerald-400" : "bg-white/5 text-slate-500"}`}>{enabled ? "Open" : "Closed"}</span>
      </div>
      {t.description && <p className="-mt-1 text-xs text-slate-400">{t.description}</p>}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
        <dt className="text-slate-500">Goes to</dt>
        <dd className="truncate">{channelName(channels, t.reviewChannelId) ?? <span className="text-slate-400">Default log channel</span>}</dd>
        <dt className="text-slate-500">Pings</dt>
        <dd className="truncate">{pings.length ? pings.join(", ") : <span className="text-slate-400">Nobody</span>}</dd>
        <dt className="text-slate-500">If accepted</dt>
        <dd className="truncate">{gives.length ? `Gives ${gives.join(", ")}` : <span className="text-slate-400">No role</span>}</dd>
        <dt className="text-slate-500">Panels</dt>
        <dd className="truncate">{panelNames.length ? panelNames.join(", ") : <span className="text-slate-400">Not on a panel</span>}</dd>
      </dl>
      <div className="divide-y divide-white/5 rounded-lg border border-white/5 bg-base-950 px-3">
        <label className="flex items-center justify-between gap-3 py-2 text-sm cursor-pointer">
          Taking applications
          <ToggleSwitch enabled={enabled} onChange={onToggleEnabled} label={`Taking applications for ${t.name || "this application"}`} />
        </label>
        <label className="flex items-center justify-between gap-3 py-2 text-sm cursor-pointer">
          Shows in /apply
          <ToggleSwitch enabled={!!t.slashCommand} onChange={onToggleSlash} label={`Show ${t.name || "this application"} in /apply`} />
        </label>
      </div>
      {!live && (
        <div className="flex flex-wrap items-center gap-2 border-t border-white/5 pt-3">
          <button type="button" onClick={onEdit} className="neon-button-sm">
            Edit
          </button>
          <button type="button" onClick={onCopy} className="px-3 py-1.5 text-xs rounded-lg border border-white/10 text-slate-300 hover:text-white">
            Copy
          </button>
          <button type="button" onClick={onDelete} className="ml-auto px-3 py-1.5 text-xs rounded-lg text-slate-500 hover:text-rose-400">
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

const SAMPLE_ANSWERS = ["18–24", "CST, weeknights 7–11pm", "I've been here since the start and I'm always in voice helping new people…"];

// The Discord side of the live preview, for whichever step is open.
function TypeDiscordPreview({
  t,
  stepKey,
  openQ,
  roles,
  panels,
  types,
  panelIds,
}: {
  t: Partial<ApplicationTypeRow>;
  stepKey: string;
  openQ: number | null;
  roles: DiscordRoleOption[];
  panels: ApplicationPanelRow[];
  types: ApplicationTypeRow[];
  panelIds: string[];
}) {
  const [tryText, setTryText] = useState("");
  const flow = cleanAppFlow(t.flow);
  const qs = t.questions ?? [];
  const name = t.name || "Your application";
  const emoji = t.emoji && !t.emoji.includes("<") ? `${t.emoji} ` : "";
  const label = (s: string) => <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">{s}</p>;

  if (stepKey === "start") {
    return (
      <div>
        {label("How it works")}
        <ol className="space-y-2">
          {[
            ["📌", "They tap Apply", "on a panel, or type /apply"],
            ["💬", "They answer in DMs", "one question at a time"],
            ["📨", "Staff get a post", "with Accept and Deny buttons"],
            ["🎉", "Accept gives the role", "and DMs them the good news"],
          ].map(([e, a, b], i) => (
            <li key={i} className="flex items-center gap-3 rounded-lg border border-white/10 bg-base-950 p-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-base-800 text-xl">{e}</span>
              <span>
                <span className="block text-sm font-semibold">
                  {i + 1}. {a}
                </span>
                <span className="block text-xs text-slate-500">{b}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    );
  }

  if (stepKey === "name" || stepKey === "finish") {
    const shown = panels.filter((p) => panelIds.includes(p.id)).slice(0, 2);
    const others = (p: ApplicationPanelRow) => p.typeIds.filter((id) => id !== t.id).map((id) => types.find((x) => x.id === id)).filter((x): x is ApplicationTypeRow => !!x);
    return (
      <div className="space-y-3">
        {(shown.length ? shown : [null]).map((p, i) => (
          <div key={p?.id ?? i}>
            {label(p ? `In Discord · the ${p.name} panel` : "In Discord · your apply button")}
            <DiscordMessage time="Today at 7:42 PM">
              {p?.layout === "DROPDOWN" ? (
                <DiscordSelect
                  placeholder="Select an application type…"
                  open
                  options={[...others(p), t].map((x) => ({ label: x.name || name, emoji: x.emoji, description: x.description }))}
                />
              ) : (
                <DiscordButtonRow>
                  {p && others(p).map((x) => <DiscordButton key={x.id} label={x.name} emoji={x.emoji} style="primary" />)}
                  <span className="rounded-lg ring-2 ring-neon-blue ring-offset-2 ring-offset-[#313338]">
                    <DiscordButton label={t.enabled === false ? `${name} · Closed` : name} emoji={t.emoji} style={t.enabled === false ? "secondary" : "primary"} disabled={t.enabled === false} />
                  </span>
                </DiscordButtonRow>
              )}
            </DiscordMessage>
          </div>
        ))}
        <p className="text-xs text-slate-500">{panelIds.length ? "The ringed button is the one you're making." : "Pick a panel on the last step to put this button on it."}</p>
      </div>
    );
  }

  if (stepKey === "review" || stepKey === "accept") {
    const pings = [...roleNames(roles, t.staffRoleIds)];
    const gives = roleNames(roles, t.acceptRoleIds);
    const takes = roleNames(roles, t.removeRoleIds);
    return (
      <div>
        {label("In Discord · your review channel")}
        <DiscordMessage time="Today at 7:42 PM" content={pings.length ? pings.join(" ") : null}>
          <DiscordEmbed
            color="#4C8DFF"
            author="shadowfox"
            title={`New Application — ${name}`}
            fields={(qs.length ? qs : [tq("Their answers show here", "short", "")]).slice(0, 3).map((q, i) => {
              const value = q.options[1] ?? q.options[0] ?? SAMPLE_ANSWERS[i] ?? "…";
              const tag = flow.wordCountStaff && qs.length && !isChoiceKind(q.kind) ? `  · ${appWordTag(appWordCount(value), q.minWords ?? 0, flow.wordCountStyle)}` : "";
              return { name: `${i + 1}. ${q.label || "Untitled question"}${tag}`, value };
            })}
            footer={`Applicant ID: 000000000000000000${flow.wordCountStaff && qs.some((q) => !isChoiceKind(q.kind)) ? " · typed words in all" : ""}`}
          />
          <DiscordButtonRow>
            <span className={stepKey === "accept" ? "rounded-lg ring-2 ring-white ring-offset-2 ring-offset-[#313338]" : ""}>
              <DiscordButton label="Accept" style="success" />
            </span>
            <DiscordButton label="Deny" style="danger" />
            {(t.customResponses ?? []).slice(0, 3).map((r, i) => (
              <DiscordButton key={i} label={r.label} style="secondary" />
            ))}
          </DiscordButtonRow>
        </DiscordMessage>
        {stepKey === "accept" && (
          <p className="mt-2 text-xs text-slate-400">
            Accept → they get <b className="text-slate-200">{gives.length ? gives.join(", ") : "no role"}</b>
            {takes.length ? (
              <>
                {" "}
                and lose <b className="text-slate-200">{takes.join(", ")}</b>
              </>
            ) : null}
            , then the Accepted DM.
          </p>
        )}
      </div>
    );
  }

  if (stepKey === "messages") {
    const vals = { type: name, count: qs.length, start: flow.startLabel };
    return (
      <div>
        {label("In Discord · their DMs, when they tap Apply")}
        <DiscordMessage time="Today at 7:42 PM">
          <DiscordEmbed color={flow.introColor} title={appFillTokens(flow.introTitle, vals)} description={appFillTokens(t.introMessage || appDefaultIntro(flow), vals)} />
          {flow.introMode === "button" && (
            <DiscordButtonRow>
              <DiscordButton label={flow.startLabel} emoji="▶️" style="success" />
              {flow.cancelButton && <DiscordButton label="Not now" style="secondary" />}
            </DiscordButtonRow>
          )}
        </DiscordMessage>
      </div>
    );
  }

  // Questions and Look: the open question, as it arrives in their DMs.
  if (!qs.length) {
    return (
      <div>
        {label("In Discord · their DMs")}
        <div className="rounded-lg bg-[#313338] p-8 text-center text-sm text-[#949ba4]">Add a question to see how it looks.</div>
      </div>
    );
  }
  const i = Math.min(Math.max(openQ ?? 0, 0), qs.length - 1);
  const q = qs[i];
  const words = appWordCount(tryText);
  const min = isChoiceKind(q.kind) ? 0 : q.minWords ?? 0;
  // Once the test answer would be taken, show the stamp it gets in their DMs.
  const stamp = flow.wordCountDm && !isChoiceKind(q.kind) && tryText.trim() !== "" && (!min || words >= min || !flow.enforceMinWords);
  return (
    <div>
      {label(`In Discord · question ${i + 1} of ${qs.length}`)}
      <DiscordMessage time="Today at 7:42 PM">
        <DiscordEmbed
          color={flow.questionColor}
          author={flow.showNumber ? `${emoji}${name} · Question ${i + 1} of ${qs.length}` : null}
          title={q.label || "Untitled question"}
          description={(q.hint ? `${q.hint}\n\n` : "") + `*${appHowToAnswer(q, flow)}*` + (q.required ? "" : "\n*Optional, you can skip this one.*")}
          footer={[
            flow.showBar ? `${appProgressBar(i, qs.length)}  ${i + 1}/${qs.length}` : "",
            stamp ? `✍️ ${appWordTag(words, min, flow.wordCountStyle)}` : "",
          ]
            .filter(Boolean)
            .join("  ·  ") || null}
        />
        {q.kind === "buttons" && (
          <DiscordButtonRow>
            {q.options.map((o, j) => (
              <DiscordButton key={j} label={o || `Choice ${j + 1}`} style={q.btnStyle} />
            ))}
          </DiscordButtonRow>
        )}
        {q.kind === "menu" && <DiscordSelect placeholder={q.multi ? "Pick one or more…" : "Pick an answer…"} options={q.options.map((o) => ({ label: o }))} />}
        {(!q.required || flow.cancelButton) && (
          <DiscordButtonRow>
            {!q.required && <DiscordButton label="Skip" style="secondary" />}
            {flow.cancelButton && <DiscordButton label="Cancel application" style="danger" />}
          </DiscordButtonRow>
        )}
      </DiscordMessage>
      {!isChoiceKind(q.kind) && (
        <div className="mt-3 rounded-lg border border-dashed border-white/15 p-3">
          <label className="mb-1.5 block text-xs font-semibold text-slate-400" htmlFor="try-answer">
            Try answering it like an applicant would
          </label>
          <textarea id="try-answer" rows={3} value={tryText} onChange={(e) => setTryText(e.target.value)} className="w-full rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" placeholder="Type a test answer…" />
          <p className="mt-1 text-xs">
            {!tryText.trim() ? (
              <span className="text-slate-500">{min ? `Needs at least ${min} words.` : "Any answer goes through."}</span>
            ) : min && words < min ? (
              <span className="text-amber-300">
                {words} of {min} words.{" "}
                {flow.enforceMinWords ? "Spartacus would send it back and ask for more." : "It goes through, and staff see it's short."}
              </span>
            ) : (
              <span className="text-emerald-400">✓ {words} words. Spartacus takes this answer.</span>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

function TypeWizard({
  guildId,
  initial,
  panels,
  types,
  roles,
  channels,
  hasDefaultChannel,
  onClose,
  onSaved,
  onGoToPanels,
}: {
  guildId: string;
  initial: Partial<ApplicationTypeRow> | null;
  panels: ApplicationPanelRow[];
  types: ApplicationTypeRow[];
  roles: DiscordRoleOption[];
  channels: DiscordChannelOption[];
  hasDefaultChannel: boolean;
  onClose: () => void;
  onSaved: () => void;
  onGoToPanels: () => void;
}) {
  const isNew = !initial?.id;
  const steps = isNew ? TYPE_STEPS : TYPE_STEPS.slice(1);
  const [t, setT] = useState<Partial<ApplicationTypeRow>>(initial ?? templateType("blank"));
  const [step, setStep] = useState(0);
  const [done, setDone] = useState<Set<number>>(() => new Set(isNew ? [] : steps.map((_, i) => i)));
  const [tpl, setTpl] = useState<string | null>(null);
  const [clanReady, setClanReady] = useState(false);
  const [openQ, setOpenQ] = useState<number | null>(null);
  const [panelIds, setPanelIds] = useState<string[]>(() =>
    initial?.id ? panels.filter((p) => p.typeIds.includes(initial.id!)).map((p) => p.id) : panels.length === 1 ? [panels[0].id] : []
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<ApplicationTypeRow | null>(null);
  const [posting, setPosting] = useState<Record<string, string>>({});
  const [responseLabelDraft, setResponseLabelDraft] = useState("");
  const [responseMessageDraft, setResponseMessageDraft] = useState("");

  const patch = (c: Partial<ApplicationTypeRow>) => setT((x) => ({ ...x, ...c }));
  const flow = cleanAppFlow(t.flow);
  const setFlow = (c: Partial<AppFlow>) => setT((x) => ({ ...x, flow: { ...cleanAppFlow(x.flow), ...c } }));
  const key = steps[step].key;
  const qs = t.questions ?? [];
  const rv = cleanAppReview(t.review);
  const dc = cleanAppDecide(t.decide);
  const setDc = (c: Partial<AppDecide>) => setT((x) => ({ ...x, decide: { ...cleanAppDecide(x.decide), ...c } }));
  const setRv = (c: Partial<AppReviewSetup>) => setT((x) => ({ ...x, review: { ...cleanAppReview(x.review), ...c } }));

  function blockerFor(k: string): string | null {
    if (k === "start") return !tpl ? "Pick a starting point to go on." : tpl === "clan" && !clanReady ? "Press Set up clan below. It makes the clan roles first." : null;
    if (k === "name") return t.name?.trim() ? null : "Give it a name to go on.";
    if (k === "questions") {
      if (!qs.length) return "Add at least one question to go on.";
      const bad = qs.findIndex((q) => questionProblem(q));
      return bad >= 0 ? `Question ${bad + 1}: ${questionProblem(qs[bad])}` : null;
    }
    if (k === "review") return t.reviewChannelId || hasDefaultChannel ? null : "Pick a review channel to go on.";
    if (k === "rate" && rv.on) {
      if (!rv.forumId) return "Pick a forum for the reviews, or turn the review off.";
      const empty = (t.review?.questions ?? []).findIndex((q) => !q.label.trim());
      if (empty >= 0) return `Review question ${empty + 1} is empty. Type it or remove it.`;
    }
    return null;
  }
  const blocker = blockerFor(key);
  const saveBlocker = ["name", "questions", "review", "rate"].map(blockerFor).find((b) => b) ?? null;

  function go(i: number) {
    setDone((d) => new Set(d).add(step));
    setStep(i);
    if (typeof window !== "undefined") document.getElementById("app-wizard")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function pickTemplate(k: string) {
    setTpl(k);
    setClanReady(false);
    if (k !== "clan") setT(templateType(k));
  }

  function addCustomResponse() {
    if (!responseLabelDraft.trim() || !responseMessageDraft.trim() || (t.customResponses ?? []).length >= 3) return;
    patch({ customResponses: [...(t.customResponses ?? []), { label: responseLabelDraft.trim().slice(0, 80), message: responseMessageDraft.trim() }] });
    setResponseLabelDraft("");
    setResponseMessageDraft("");
  }

  async function save() {
    if (saveBlocker) {
      setError(saveBlocker);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const row = t.id ? await api.updateApplicationType(guildId, t.id, t) : await api.addApplicationType(guildId, t);
      // Put it on (or take it off) the panels picked on the last step.
      for (const p of panels) {
        const has = p.typeIds.includes(row.id);
        const want = panelIds.includes(p.id);
        if (has !== want) await api.updateApplicationPanel(guildId, p.id, { typeIds: want ? [...p.typeIds, row.id] : p.typeIds.filter((id) => id !== row.id) });
      }
      onSaved();
      if (isNew) setSaved(row);
      else onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save it.");
    } finally {
      setBusy(false);
    }
  }

  async function postNow(p: ApplicationPanelRow) {
    setPosting((s) => ({ ...s, [p.id]: "Posting…" }));
    try {
      const r = await api.repostApplicationPanel(guildId, p.id);
      setPosting((s) => ({ ...s, [p.id]: `✅ ${r.message}` }));
    } catch (e) {
      setPosting((s) => ({ ...s, [p.id]: `⚠️ ${e instanceof Error ? e.message : "Couldn't post it."}` }));
    }
  }

  const panelNames = panels.filter((p) => panelIds.includes(p.id)).map((p) => p.name);

  if (saved) {
    const onPanels = panels.filter((p) => panelIds.includes(p.id));
    return (
      <NeonCard>
        <div className="py-6 text-center">
          <div className="text-5xl">🎉</div>
          <h3 className="mt-2 text-2xl font-bold">
            {saved.emoji ? `${saved.emoji} ` : ""}
            {saved.name} is ready
          </h3>
          <p className="mt-1 text-sm text-slate-400">
            {saved.enabled ? "It's taking applications." : "It's turned off for now."}{" "}
            {onPanels.length ? `It's on ${onPanels.map((p) => p.name).join(", ")}. The panel updates on its own within a minute, or post it now.` : "It isn't on a panel yet, so members can only use /apply."}
          </p>
          <div className="mx-auto mt-5 max-w-sm text-left">
            <TypeCard t={saved} roles={roles} channels={channels} panelNames={onPanels.map((p) => p.name)} live onToggleEnabled={() => null} onToggleSlash={() => null} />
          </div>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {onPanels.map((p) => (
              <button key={p.id} type="button" onClick={() => postNow(p)} disabled={posting[p.id] === "Posting…"} className="neon-button disabled:opacity-50">
                🔁 Post {p.name} now
              </button>
            ))}
            {!onPanels.length && (
              <button type="button" onClick={onGoToPanels} className="neon-button">
                📌 Make a panel for it
              </button>
            )}
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm rounded-lg border border-white/10 text-slate-300 hover:text-white">
              Back to all applications
            </button>
          </div>
          {Object.entries(posting).map(([id, note]) => (
            <p key={id} className="mt-2 text-sm text-slate-300">
              {panels.find((p) => p.id === id)?.name}: {note}
            </p>
          ))}
        </div>
      </NeonCard>
    );
  }

  return (
    <div id="app-wizard" className="scroll-mt-20">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-400">
          {isNew ? "Making" : "Editing"}:{" "}
          <b className="text-slate-100">
            {t.name ? `${t.emoji ? `${t.emoji} ` : ""}${t.name}` : "New application"}
          </b>
          {!isNew && <span className="ml-2 text-xs text-slate-500">Tap any step to jump to it.</span>}
        </p>
        <button type="button" onClick={onClose} className="px-3 py-1.5 text-sm rounded-lg border border-white/10 text-slate-400 hover:text-white">
          ✕ {isNew ? "Cancel" : "Close"}
        </button>
      </div>

      <Stepper steps={steps} current={step} done={done} free={!isNew} onGo={(i) => go(i)} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0">
          <StepIntro steps={steps} current={step} />

          {key === "start" && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
                {TEMPLATES.map((x) => (
                  <ChoiceCard key={x.key} on={tpl === x.key} icon={x.icon} title={x.title} desc={x.desc} onClick={() => pickTemplate(x.key)} />
                ))}
              </div>
              {tpl === "clan" && (
                <div className="mt-4">
                  <ClanStarter
                    guildId={guildId}
                    onReady={(type) => {
                      setT(type);
                      setClanReady(true);
                      setDone((d) => new Set(d).add(0));
                      setStep(1);
                    }}
                  />
                </div>
              )}
            </>
          )}

          {key === "name" && (
            <NeonCard>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
                <div>
                  <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500" htmlFor="app-name">
                    Name
                    <Required />
                  </label>
                  <input id="app-name" autoFocus maxLength={80} placeholder="Example: Moderator" className="w-full rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" value={t.name ?? ""} onChange={(e) => patch({ name: e.target.value })} />
                </div>
                <div>
                  <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500">Emoji</label>
                  <div className="w-44">
                    <EmojiPicker guildId={guildId} popover value={t.emoji ?? ""} onChange={(emoji) => patch({ emoji })} placeholder="📝" />
                  </div>
                </div>
              </div>
              <label className="mb-2 mt-4 block text-xs uppercase tracking-wide text-slate-500" htmlFor="app-desc">
                One-line description <span className="normal-case text-slate-600">(optional)</span>
              </label>
              <input id="app-desc" maxLength={100} placeholder="Example: Help keep chat fun and fair." className="w-full rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" value={t.description ?? ""} onChange={(e) => patch({ description: e.target.value })} />
              <p className="mt-1 text-xs text-slate-600">Shows under the name in a drop-down panel.</p>
            </NeonCard>
          )}

          {key === "questions" && (
            <NeonCard>
              <p className="mb-3 text-sm">
                <b>
                  {qs.length} question{qs.length === 1 ? "" : "s"}
                </b>{" "}
                <span className="text-slate-500">{qs.length === 0 ? "Pick an answer type below to add your first one." : qs.length < 5 ? "Try to have at least 5." : qs.length > 12 ? "That's a lot. Most people stop after about 10." : "Good amount."}</span>
              </p>
              <div className="mb-3 rounded-lg border border-white/10 bg-base-950 px-3">
                <SwitchRow
                  label="Make them reach the minimum words"
                  hint={
                    flow.enforceMinWords
                      ? "On: a shorter answer is sent back, and they type more before it counts."
                      : "Off: shorter answers still go through. Staff see the word count next to them."
                  }
                  enabled={flow.enforceMinWords}
                  onChange={(enforceMinWords) => setFlow({ enforceMinWords })}
                />
              </div>
              <QuestionsEditor questions={qs} onChange={(questions) => patch({ questions })} onOpenChange={setOpenQ} enforceMin={flow.enforceMinWords} />
            </NeonCard>
          )}

          {key === "review" && (
            <NeonCard>
              <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500">
                Review channel
                {!hasDefaultChannel && <Required />}
              </label>
              <ChannelSelect guildId={guildId} value={t.reviewChannelId ?? null} onChange={(id) => patch({ reviewChannelId: id })} />
              {!t.reviewChannelId && hasDefaultChannel && <p className="-mt-2 mb-4 text-xs text-slate-500">Left empty, it goes to the default log channel from the Settings tab.</p>}
              <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500">
                Ping these roles <span className="normal-case text-slate-600">(optional)</span>
              </label>
              <RoleChipPicker guildId={guildId} value={t.staffRoleIds ?? []} onChange={(ids) => patch({ staffRoleIds: ids })} />
            </NeonCard>
          )}

          {key === "accept" && (
            <div className="space-y-4">
              <NeonCard>
                <p className="mb-3 font-medium">Roles</p>
                <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500">Give these roles</label>
                <RoleChipPicker guildId={guildId} value={t.acceptRoleIds ?? []} onChange={(ids) => patch({ acceptRoleIds: ids })} />
                <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500">
                  Take these away <span className="normal-case text-slate-600">(optional)</span>
                </label>
                <RoleChipPicker guildId={guildId} value={t.removeRoleIds ?? []} onChange={(ids) => patch({ removeRoleIds: ids })} />
                {(t.acceptRoleIds ?? []).length > 0 && (
                  <p className="text-xs text-amber-300">⚠️ Spartacus&apos;s role must be above these roles in Server Settings › Roles, or it can&apos;t give them.</p>
                )}
              </NeonCard>
              <NeonCard>
                <p className="font-medium">
                  Extra buttons for staff <span className="text-xs font-normal text-slate-500">(optional, up to 3)</span>
                </p>
                <p className="mb-3 mt-1 text-xs text-slate-500">Each one sits next to Accept and Deny and DMs the applicant your message, without accepting or denying them.</p>
                <div className="mb-2 space-y-1.5">
                  {(t.customResponses ?? []).map((r, i) => (
                    <div key={i} className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-base-950 px-3 py-2 text-sm">
                      <div className="min-w-0">
                        <p className="font-medium">{r.label}</p>
                        <p className="truncate text-xs text-slate-500">{r.message}</p>
                      </div>
                      <button type="button" aria-label={`Remove ${r.label}`} onClick={() => patch({ customResponses: (t.customResponses ?? []).filter((_, j) => j !== i) })} className="shrink-0 text-slate-500 hover:text-rose-400">
                        ×
                      </button>
                    </div>
                  ))}
                </div>
                {(t.customResponses ?? []).length < 3 && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_2fr_auto]">
                    <input className="rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" placeholder="Button name (e.g. 🎙️ Voice chat)" maxLength={80} value={responseLabelDraft} onChange={(e) => setResponseLabelDraft(e.target.value)} />
                    <input className="rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" placeholder="Message to DM the applicant" value={responseMessageDraft} onChange={(e) => setResponseMessageDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCustomResponse()} />
                    <button type="button" onClick={addCustomResponse} disabled={!responseLabelDraft.trim() || !responseMessageDraft.trim()} className="neon-button-sm disabled:opacity-50">
                      Add
                    </button>
                  </div>
                )}
              </NeonCard>
            </div>
          )}

          {key === "messages" && (
            <div className="space-y-4">
              <NeonCard>
                <p className="font-medium">When they tap Apply</p>
                <p className="mb-3 mt-1 text-xs text-slate-500">The opening message. Then:</p>
                <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <ChoiceCard on={flow.introMode === "button"} icon="▶️" title="Wait for a Start button" desc="Questions begin when they tap it." onClick={() => setFlow({ introMode: "button" })} />
                  <ChoiceCard on={flow.introMode === "auto"} icon="⏩" title="Send question 1 right away" desc="As its own message, straight after." onClick={() => setFlow({ introMode: "auto" })} />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500">Title</label>
                    <input className="mb-4 w-full rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" maxLength={256} value={flow.introTitle} onChange={(e) => setFlow({ introTitle: e.target.value })} placeholder="📋 {type}" />
                  </div>
                  {flow.introMode === "button" && (
                    <div>
                      <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500">Start button text</label>
                      <input className="mb-4 w-full rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" maxLength={80} value={flow.startLabel} onChange={(e) => setFlow({ startLabel: e.target.value })} />
                    </div>
                  )}
                </div>
                <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500">Colour</label>
                <ColorRow value={flow.introColor} onChange={(introColor) => setFlow({ introColor })} />
              </NeonCard>

              <ReplyEmbedsProvider guildId={guildId} module="application" typeId={t.id}>
                <ReplyMessage replyKey="introMessage" title="Opening message (DM)" text={t.introMessage} fallback={appDefaultIntro(flow)} color={flow.introColor} tokens={INTRO_TOKENS} tokenValues={{ "{type}": t.name || "Staff", "{count}": String(qs.length), "{start}": flow.startLabel }}>
                  <textarea className="mb-1 w-full rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" rows={4} value={t.introMessage ?? ""} onChange={(e) => patch({ introMessage: e.target.value })} placeholder={appDefaultIntro(flow)} />
                  <p className="mb-1 text-xs text-slate-600">Use {"{count}"} for how many questions and {"{start}"} for the button text. Empty = the default above.</p>
                </ReplyMessage>
                <div className="mb-4" />
                <ReplyMessage replyKey="submittedMessage" title="After the last question (DM)" text={t.submittedMessage} fallback={"✅ Thanks — your application has been submitted for review!"} color="#4C8DFF" tokens={APP_TOKENS} tokenValues={{ "{type}": t.name || "Staff" }}>
                  <textarea className="mb-1 w-full rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" rows={2} value={t.submittedMessage ?? ""} onChange={(e) => patch({ submittedMessage: e.target.value })} placeholder="✅ Thanks — your application has been submitted for review!" />
                </ReplyMessage>
                <div className="mb-4" />
                <ReplyMessage replyKey="acceptMessage" title="When accepted (DM)" text={t.acceptMessage} fallback={"🎉 Your application for {type} was accepted!"} color="#22C55E" tokens={APP_TOKENS} tokenValues={{ "{type}": t.name || "Staff" }}>
                  <textarea className="w-full rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" rows={2} value={t.acceptMessage ?? ""} onChange={(e) => patch({ acceptMessage: e.target.value })} />
                </ReplyMessage>
                <div className="mb-4" />
                <ReplyMessage replyKey="denyMessage" title="When denied (DM)" text={t.denyMessage} fallback={"Your application for {type} was not accepted this time."} color="#EF4444" tokens={APP_TOKENS} tokenValues={{ "{type}": t.name || "Staff" }}>
                  <textarea className="w-full rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" rows={2} value={t.denyMessage ?? ""} onChange={(e) => patch({ denyMessage: e.target.value })} />
                </ReplyMessage>
                <p className="mt-1 text-xs text-slate-600">Use {"{type}"} for the application&apos;s name.</p>
              </ReplyEmbedsProvider>
            </div>
          )}

          {key === "look" && (
            <NeonCard>
              <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500">Colour</label>
              <ColorRow value={flow.questionColor} onChange={(questionColor) => setFlow({ questionColor })} />
              <SwitchRow label="Show “Question 2 of 5”" hint="Small line at the top of each question" enabled={flow.showNumber} onChange={(showNumber) => setFlow({ showNumber })} />
              <SwitchRow label="Show progress bar" hint="▰▰▱▱▱ at the bottom of each question" enabled={flow.showBar} onChange={(showBar) => setFlow({ showBar })} />
              <SwitchRow label="Cancel button" hint="Lets them stop the application any time" enabled={flow.cancelButton} onChange={(cancelButton) => setFlow({ cancelButton })} />
              <p className="mb-1 mt-5 text-xs uppercase tracking-wide text-slate-500">Word count on typed answers</p>
              <SwitchRow label="Show it on their answer" hint="Stamps ✍️ 62 words on the question in their DMs once they answer" enabled={flow.wordCountDm} onChange={(wordCountDm) => setFlow({ wordCountDm })} />
              <SwitchRow label="Show it to staff" hint="Next to each typed answer on the review post, plus the total" enabled={flow.wordCountStaff} onChange={(wordCountStaff) => setFlow({ wordCountStaff })} />
              {(flow.wordCountDm || flow.wordCountStaff) && (
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      ["short", "62 words", "Just the count"],
                      ["vs", "62 / 50 words", "Count and the minimum"],
                      ["check", "✓ 62 words", "✗ when it's short"],
                    ] as Array<[AppWordCountStyle, string, string]>
                  ).map(([s, l, d]) => (
                    <button key={s} type="button" aria-pressed={flow.wordCountStyle === s} onClick={() => setFlow({ wordCountStyle: s })} className={chipClass(flow.wordCountStyle === s)}>
                      <span className="block font-medium">{l}</span>
                      <span className="block text-xs text-slate-500">{d}</span>
                    </button>
                  ))}
                </div>
              )}
            </NeonCard>
          )}

          {key === "decide" && (
            <div className="space-y-4">
              <NeonCard>
                <p className="font-medium">✅ Final say</p>
                <p className="mb-3 text-xs text-slate-500">Their Accept or Deny goes through right away. They also confirm or overrule trial calls. People who can manage the server always have the final say.</p>
                <RoleChipPicker guildId={guildId} value={dc.finalRoleIds} onChange={(ids) => setDc({ finalRoleIds: ids, trialRoleIds: dc.trialRoleIds.filter((id) => !ids.includes(id)) })} />
              </NeonCard>
              <NeonCard>
                <p className="font-medium">⏳ Needs a check</p>
                <p className="mb-3 text-xs text-slate-500">Their Accept or Deny is only a suggestion. A final-say role has to press Confirm or Overrule before anything happens.</p>
                <RoleChipPicker guildId={guildId} value={dc.trialRoleIds} onChange={(ids) => setDc({ trialRoleIds: ids, finalRoleIds: dc.finalRoleIds.filter((id) => !ids.includes(id)) })} />
                {dc.trialRoleIds.length > 0 && (
                  <>
                    <SwitchRow label="Ping the final-say roles" hint="Posts a ping when a trial call is waiting to be checked" enabled={dc.pingFinal} onChange={(pingFinal) => setDc({ pingFinal })} />
                    <SwitchRow label="Tell the trial mod the outcome" hint="DMs them when their call is confirmed or overruled, with the reason" enabled={dc.tellTrial} onChange={(tellTrial) => setDc({ tellTrial })} />
                    <SwitchRow label="One trial call per application" hint="Off lets every trial mod add their own call before the check" enabled={dc.oneTrial} onChange={(oneTrial) => setDc({ oneTrial })} />
                  </>
                )}
              </NeonCard>
              <NeonCard>
                <p className="font-medium">✍️ Reason for the decision</p>
                <SwitchRow label="Ask why" hint="A pop-up asks for a short reason before the decision goes through" enabled={dc.reasonOn} onChange={(reasonOn) => setDc({ reasonOn })} />
                {dc.reasonOn && (
                  <>
                    <p className="mb-1 mt-4 text-xs uppercase tracking-wide text-slate-500">Ask when they</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {(
                        [
                          ["both", "Accept or deny"],
                          ["accept", "Accept only"],
                          ["deny", "Deny only"],
                        ] as Array<[AppDecide["reasonFor"], string]>
                      ).map(([k, l]) => (
                        <button key={k} type="button" aria-pressed={dc.reasonFor === k} onClick={() => setDc({ reasonFor: k })} className={chipClass(dc.reasonFor === k)}>
                          {l}
                        </button>
                      ))}
                    </div>
                    <p className="mb-1 mt-4 text-xs uppercase tracking-wide text-slate-500">Ask who</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {(
                        [
                          ["all", "Everyone", "Final say and trial roles"],
                          ["trial", "Trial roles only", "Final say decides with one tap"],
                        ] as Array<[AppDecide["reasonWho"], string, string]>
                      ).map(([k, l, d]) => (
                        <button key={k} type="button" aria-pressed={dc.reasonWho === k} onClick={() => setDc({ reasonWho: k })} className={chipClass(dc.reasonWho === k)}>
                          <span className="block font-medium">{l}</span>
                          <span className="block text-xs text-slate-500">{d}</span>
                        </button>
                      ))}
                    </div>
                    <p className="mb-1 mt-4 text-xs uppercase tracking-wide text-slate-500">Minimum words</p>
                    <div className="flex items-center gap-2">
                      <button type="button" className="h-9 w-9 rounded-lg border border-white/10" onClick={() => setDc({ minWords: Math.max(0, dc.minWords - 5) })} aria-label="5 fewer">
                        −
                      </button>
                      <input
                        type="number"
                        min={0}
                        max={200}
                        value={dc.minWords}
                        onChange={(e) => setDc({ minWords: Math.max(0, Math.min(200, Math.round(Number(e.target.value) || 0))) })}
                        className="w-20 rounded-lg border border-white/10 bg-base-950 px-2 py-1.5 text-center text-sm"
                        aria-label="Minimum words"
                      />
                      <button type="button" className="h-9 w-9 rounded-lg border border-white/10" onClick={() => setDc({ minWords: Math.min(200, dc.minWords + 5) })} aria-label="5 more">
                        +
                      </button>
                      <span className="text-xs text-slate-500">{dc.minWords ? `about ${Math.max(1, Math.round(dc.minWords / 12))} sentence${dc.minWords > 12 ? "s" : ""}` : "no minimum"}</span>
                    </div>
                    <SwitchRow label="Enforce the minimum" hint="On: too short is sent back to try again, words kept. Off: it goes through, marked ⚠️ short" enabled={dc.enforce} onChange={(enforce) => setDc({ enforce })} />
                    <p className="mb-1 mt-4 text-xs uppercase tracking-wide text-slate-500">Send the reason to the applicant</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {(
                        [
                          ["never", "Never", "Staff only"],
                          ["deny", "When denied", "So they know what to fix"],
                          ["both", "Always", "Accept and deny"],
                        ] as Array<[AppDecide["toApplicant"], string, string]>
                      ).map(([k, l, d]) => (
                        <button key={k} type="button" aria-pressed={dc.toApplicant === k} onClick={() => setDc({ toApplicant: k })} className={chipClass(dc.toApplicant === k)}>
                          <span className="block font-medium">{l}</span>
                          <span className="block text-xs text-slate-500">{d}</span>
                        </button>
                      ))}
                    </div>
                    <p className="mt-2 text-xs text-slate-500">Trial mods&apos; reasons are never sent to the applicant. Only the final reason is.</p>
                  </>
                )}
              </NeonCard>
            </div>
          )}

          {key === "rate" && (
            <div className="space-y-4">
              <NeonCard>
                <SwitchRow label="Ask for a review after a decision" hint="Spartacus DMs them right after the Accept or Deny message" enabled={rv.on} onChange={(on) => setRv({ on })} />
                {rv.on && (
                  <>
                    <p className="mb-1 mt-4 text-xs uppercase tracking-wide text-slate-500">Who gets asked</p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      {(
                        [
                          ["accepted", "✅ Accepted", "Only people you accept"],
                          ["denied", "❌ Denied", "Only people you deny"],
                          ["both", "Both", "Everyone who gets an answer"],
                        ] as Array<[AppReviewSetup["who"], string, string]>
                      ).map(([w, l, d]) => (
                        <button key={w} type="button" aria-pressed={rv.who === w} onClick={() => setRv({ who: w })} className={chipClass(rv.who === w)}>
                          <span className="block font-medium">{l}</span>
                          <span className="block text-xs text-slate-500">{d}</span>
                        </button>
                      ))}
                    </div>
                    <label className="mb-1 mt-4 block text-xs uppercase tracking-wide text-slate-500">The DM asking for a review</label>
                    <textarea
                      className="w-full rounded-lg border border-white/10 bg-base-950 px-3 py-2 text-sm outline-none focus:border-neon-blue/60"
                      rows={3}
                      maxLength={1500}
                      value={rv.dm}
                      onChange={(e) => setRv({ dm: e.target.value })}
                    />
                    <p className="text-xs text-slate-500">
                      <code>{"{application}"}</code> becomes &quot;{t.name || "the application"}&quot;. The 1–5 star buttons go under it.
                    </p>
                  </>
                )}
              </NeonCard>
              {rv.on && (
                <>
                  <NeonCard>
                    <p className="mb-2 font-medium">Review questions</p>
                    <ReviewQuestionsEditor value={rv.questions} onChange={(questions) => setRv({ questions })} />
                  </NeonCard>
                  <NeonCard>
                    <p className="mb-2 font-medium">Where reviews go</p>
                    <ForumPicker guildId={guildId} value={rv.forumId} onChange={(forumId) => setRv({ forumId })} />
                    <div className="mt-3">
                      <SwitchRow label="Tag Accepted or Denied" hint="Adds a ✅ Accepted or ❌ Denied tag to the post" enabled={rv.tagResult} onChange={(tagResult) => setRv({ tagResult })} />
                      <SwitchRow label="Tag by stars" hint="Adds a ⭐ 4 stars tag, so you can filter the forum" enabled={rv.tagStars} onChange={(tagStars) => setRv({ tagStars })} />
                      <SwitchRow label="Hide who wrote it" hint="Posted as Anonymous. Staff still see the name in the Reviews log" enabled={rv.anon} onChange={(anon) => setRv({ anon })} />
                    </div>
                    <p className="mt-2 text-xs text-slate-500">Each applicant can review once. Reviewing again changes their post. Replies are off on these posts.</p>
                  </NeonCard>
                </>
              )}
            </div>
          )}

          {key === "finish" && (
            <div className="space-y-4">
              <NeonCard>
                {(
                  [
                    ["Name", t.name ? `${t.emoji ? `${t.emoji} ` : ""}${t.name}` : null, "name"],
                    ["Questions", qs.length ? `${qs.length} question${qs.length === 1 ? "" : "s"}${qs.some((q) => q.minWords) ? ` · ${qs.filter((q) => q.minWords).length} with a word minimum` : ""}` : null, "questions"],
                    ["Goes to", channelName(channels, t.reviewChannelId) ?? (hasDefaultChannel ? "Default log channel" : null), "review"],
                    ["Pings", roleNames(roles, t.staffRoleIds).join(", ") || "Nobody (optional)", "review"],
                    ["Who decides", `${dc.finalRoleIds.length ? roleNames(roles, dc.finalRoleIds).join(", ") : "Server managers"}${dc.trialRoleIds.length ? ` · ${roleNames(roles, dc.trialRoleIds).join(", ")} need a check` : ""}${dc.reasonOn ? ` · reason${dc.minWords ? ` (${dc.minWords}+ words)` : ""}` : ""}`, "decide"],
                    ["If accepted", (t.acceptRoleIds ?? []).length ? `Gives ${roleNames(roles, t.acceptRoleIds).join(", ")}` : "No role (optional)", "accept"],
                    ["Messages", [t.introMessage, t.submittedMessage, t.acceptMessage, t.denyMessage].filter(Boolean).length ? "Your own wording" : "Default wording", "messages"],
                    ["Look", `${flow.showBar ? "Progress bar" : "No bar"} · ${flow.cancelButton ? "Cancel button" : "No Cancel button"}`, "look"],
                    ["Review", rv.on ? (rv.forumId ? `Asks ${rv.who === "both" ? "everyone" : rv.who === "accepted" ? "accepted people" : "denied people"} · ${rv.questions.length} question${rv.questions.length === 1 ? "" : "s"}` : null) : "Off (optional)", "rate"],
                  ] as Array<[string, string | null, string]>
                ).map(([l, v, k]) => (
                  <div key={l} className="grid grid-cols-[24px_110px_minmax(0,1fr)_auto] items-center gap-3 border-b border-white/5 py-2 text-sm last:border-0">
                    <span className={v ? "text-emerald-400" : "text-amber-300"}>{v ? "✓" : "⚠️"}</span>
                    <span className="text-slate-500">{l}</span>
                    <span className={`truncate ${v ? "" : "text-amber-300"}`}>{v ?? "Not set yet"}</span>
                    <button type="button" onClick={() => go(steps.findIndex((s) => s.key === k))} className="text-xs text-slate-400 hover:text-neon-blue">
                      Change
                    </button>
                  </div>
                ))}
              </NeonCard>
              <NeonCard>
                <p className="mb-1 font-medium">Turn it on</p>
                <SwitchRow label="Taking applications" hint="Off shows it as a grey Closed button" enabled={t.enabled !== false} onChange={(enabled) => patch({ enabled })} />
                <SwitchRow label="Shows in /apply" hint="Members can start it by typing /apply" enabled={!!t.slashCommand} onChange={(slashCommand) => patch({ slashCommand })} />
                <p className="mb-1 mt-4 text-xs uppercase tracking-wide text-slate-500">Put a button for it on a panel</p>
                {panels.length === 0 ? (
                  <p className="text-sm text-slate-400">You don&apos;t have a panel yet. After saving, you can make one in the Panels tab.</p>
                ) : (
                  panels.map((p) => (
                    <SwitchRow
                      key={p.id}
                      label={`📌 ${p.name}`}
                      hint={`${channelName(channels, p.channelId) ?? ""} · ${p.typeIds.filter((id) => id !== t.id).length} other application(s)`}
                      enabled={panelIds.includes(p.id)}
                      onChange={(on) => setPanelIds((ids) => (on ? [...ids, p.id] : ids.filter((id) => id !== p.id)))}
                    />
                  ))
                )}
              </NeonCard>
            </div>
          )}
          <FormError message={error} />
        </div>

        <aside className="min-w-0 space-y-5 xl:sticky xl:top-4 xl:self-start">
          <div>
            <p className="mb-2 flex justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
              <span>Your card on the dashboard</span>
              <span className="text-emerald-400">● Live</span>
            </p>
            <TypeCard
              t={t}
              roles={roles}
              channels={channels}
              panelNames={panelNames}
              live
              onToggleEnabled={(enabled) => patch({ enabled })}
              onToggleSlash={(slashCommand) => patch({ slashCommand })}
            />
          </div>
          {key === "rate" ? (
            rv.on ? (
              <ReviewPostPreview what={`${t.name || "Your"} application`} emoji={t.emoji || "📝"} questions={rv.questions} anon={rv.anon} tagStars={rv.tagStars} result={rv.tagResult ? (rv.who === "denied" ? "denied" : "accepted") : null} locked />
            ) : (
              <p className="rounded-lg border border-white/10 p-4 text-sm text-slate-400">Turn on the review to see what applicants get.</p>
            )
          ) : (
            <TypeDiscordPreview t={t} stepKey={key} openQ={openQ} roles={roles} panels={panels} types={types} panelIds={panelIds} />
          )}
        </aside>
      </div>

      <WizardNav
        index={step}
        total={steps.length}
        nextLabel={steps[step + 1]?.label}
        blocker={blocker}
        busy={busy}
        finishLabel={isNew ? "✓ Create application" : "✓ Save changes"}
        status={!isNew ? <span>Step {step + 1} of {steps.length} · <span className="text-amber-300">changes aren&apos;t saved until you save</span></span> : undefined}
        onBack={() => setStep((s) => Math.max(0, s - 1))}
        onNext={() => go(step + 1)}
        onFinish={save}
        onSaveNow={!isNew ? save : undefined}
      />
    </div>
  );
}

function TypesTab({ guildId, onGoToPanels }: { guildId: string; onGoToPanels: () => void }) {
  const confirm = useConfirm();
  const [types, setTypes] = useState<ApplicationTypeRow[]>([]);
  const [panels, setPanels] = useState<ApplicationPanelRow[]>([]);
  const [roles, setRoles] = useState<DiscordRoleOption[]>([]);
  const [channels, setChannels] = useState<DiscordChannelOption[]>([]);
  const [hasDefaultChannel, setHasDefaultChannel] = useState(false);
  const [wizard, setWizard] = useState<{ initial: Partial<ApplicationTypeRow> | null; n: number } | null>(null);
  const [share, setShare] = useState(false);

  function refresh() {
    api.getApplicationTypes(guildId).then(setTypes);
    api.getApplicationPanels(guildId).then(setPanels);
  }
  useEffect(() => {
    refresh();
    api.getDiscordRoles(guildId).then(setRoles).catch(() => null);
    api.getDiscordChannels(guildId).then((r) => setChannels([...r.textChannels, ...r.voiceChannels])).catch(() => null);
    api.getApplicationSettings(guildId).then((s) => setHasDefaultChannel(!!s.logChannelId)).catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  const panelsFor = (id: string) => panels.filter((p) => p.typeIds.includes(id)).map((p) => p.name);

  async function setField(t: ApplicationTypeRow, change: Partial<ApplicationTypeRow>) {
    setTypes((rows) => rows.map((r) => (r.id === t.id ? { ...r, ...change } : r)));
    await api.updateApplicationType(guildId, t.id, change).catch(() => null);
    refresh();
  }

  async function copy(t: ApplicationTypeRow) {
    const { id: _id, ...rest } = editableType(t);
    void _id;
    await api.addApplicationType(guildId, { ...rest, name: `${t.name} (copy)`.slice(0, 80), enabled: false, slashCommand: false });
    refresh();
  }

  async function remove(t: ApplicationTypeRow) {
    if (!(await confirm(`Delete the "${t.name}" application? Any panel offering it will drop it.`))) return;
    await api.deleteApplicationType(guildId, t.id);
    refresh();
  }

  if (wizard) {
    return (
      <TypeWizard
        key={wizard.n}
        guildId={guildId}
        initial={wizard.initial}
        panels={panels}
        types={types}
        roles={roles}
        channels={channels}
        hasDefaultChannel={hasDefaultChannel}
        onClose={() => setWizard(null)}
        onSaved={refresh}
        onGoToPanels={onGoToPanels}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <p className="max-w-2xl text-sm text-slate-400">Each application is its own set of questions, review channel and roles. Members apply from a panel or /apply and answer in their DMs.</p>
        <button onClick={() => setWizard({ initial: null, n: Date.now() })} className="neon-button-sm shrink-0">
          + New application
        </button>
      </div>

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,320px),1fr))]">
        {types.map((t) => (
          <TypeCard
            key={t.id}
            t={t}
            roles={roles}
            channels={channels}
            panelNames={panelsFor(t.id)}
            onToggleEnabled={(enabled) => setField(t, { enabled })}
            onToggleSlash={(slashCommand) => setField(t, { slashCommand })}
            onEdit={() => setWizard({ initial: editableType(t), n: Date.now() })}
            onCopy={() => copy(t)}
            onDelete={() => remove(t)}
          />
        ))}
        <button
          type="button"
          onClick={() => setWizard({ initial: null, n: Date.now() })}
          className="flex min-h-[220px] flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-white/15 p-4 text-center hover:border-neon-blue/60"
        >
          <span className="text-4xl leading-none text-neon-blue">+</span>
          <span className="font-semibold">New application</span>
          <span className="text-xs text-slate-500">Step by step, about 8 short steps</span>
        </button>
      </div>

      <NeonCard>
        <button type="button" onClick={() => setShare(!share)} aria-expanded={share} className="flex w-full items-center justify-between gap-3 text-left">
          <span>
            <span className="block font-semibold">📤 Share an application</span>
            <span className="block text-xs text-slate-500">Send one straight to someone&apos;s DMs, or make a join link for it.</span>
          </span>
          <span className="text-slate-500">{share ? "▾" : "▸"}</span>
        </button>
      </NeonCard>
      {share && (
        <>
          <SendToDms guildId={guildId} types={types} />
          <JoinLinks guildId={guildId} types={types} />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Panels
// ---------------------------------------------------------------------------

const PANEL_STEPS: WizardStep[] = [
  { key: "name", label: "Name & channel", title: "Name your panel and pick a channel", intro: "A panel is the post members tap to apply. The name is only for you.", tip: "Use a channel everyone can see, like #applications, where only the bot can post." },
  { key: "apps", label: "Applications", title: "Pick which applications it offers", intro: "Add each application you want a button for. Use ↑ ↓ to change the order.", tip: "One panel can offer several, like Moderator and Content Creator together." },
  { key: "layout", label: "Buttons or menu", title: "How members pick", intro: "Choose a button for each application, or one drop-down menu.", tip: "Buttons are best for up to 5. A drop-down keeps the post small when there are more." },
  { key: "post", label: "The post", title: "Design the post", intro: "The message above the buttons: title, text, colour and picture. The buttons are added under it for you.", tip: "Say who should apply and how long replies take." },
];

// The buttons (or drop-down) exactly as members see them on the post.
function PanelButtonsPreview({ panel, types }: { panel: Pick<ApplicationPanelRow, "layout" | "typeIds" | "paused" | "closedTypeIds">; types: ApplicationTypeRow[] }) {
  const offered = panel.typeIds.map((id) => types.find((t) => t.id === id)).filter((t): t is ApplicationTypeRow => !!t);
  const isOpen = (t: ApplicationTypeRow) => !panel.paused && t.enabled && !(panel.closedTypeIds ?? []).includes(t.id);
  if (!offered.length) return <p className="text-sm text-[#949ba4]">No applications on it yet.</p>;
  if (panel.layout === "DROPDOWN") {
    const open = offered.filter(isOpen);
    return (
      <DiscordSelect
        placeholder={open.length ? "Select an application type…" : "Applications are closed right now"}
        options={(open.length ? open : offered).map((t) => ({ label: t.name, emoji: t.emoji, description: t.description }))}
      />
    );
  }
  return (
    <DiscordButtonRow>
      {offered.map((t) => {
        const open = isOpen(t);
        return <DiscordButton key={t.id} label={open ? t.name : `${t.name} · Closed`} emoji={t.emoji} style={open ? "primary" : "secondary"} disabled={!open} />;
      })}
    </DiscordButtonRow>
  );
}

function PanelCard({
  p,
  types,
  channels,
  live,
  note,
  posting,
  onTogglePause,
  onToggleType,
  onRepost,
  onEdit,
  onDelete,
}: {
  p: Pick<ApplicationPanelRow, "name" | "channelId" | "layout" | "typeIds" | "paused" | "closedTypeIds" | "messageId">;
  types: ApplicationTypeRow[];
  channels: DiscordChannelOption[];
  live?: boolean;
  note?: { ok: boolean; text: string };
  posting?: boolean;
  onTogglePause: () => void;
  onToggleType: (typeId: string) => void;
  onRepost?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const closed = p.closedTypeIds ?? [];
  return (
    <div className={`flex flex-col gap-3 rounded-xl border bg-base-900/60 p-4 ${live ? "border-neon-blue/50 shadow-[0_0_0_3px_rgba(76,141,255,0.10)]" : "border-white/10"}`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{p.name || <span className="text-slate-500">Your panel</span>}</p>
          <p className="text-xs text-slate-500">
            {channelName(channels, p.channelId) ?? "No channel yet"} · {p.layout === "DROPDOWN" ? "Drop-down" : "Buttons"} ·{" "}
            {p.messageId ? <span className="text-emerald-400">Posted ✓</span> : <span className="text-amber-300">Not posted yet</span>}
          </p>
        </div>
        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${p.paused ? "bg-white/5 text-slate-500" : "bg-emerald-400/15 text-emerald-400"}`}>{p.paused ? "All closed" : "Taking applications"}</span>
      </div>
      <div className="rounded-lg bg-[#313338] p-3">
        <p className="mb-2 text-[11px] text-[#949ba4]">The buttons on your post</p>
        <PanelButtonsPreview panel={p} types={types} />
      </div>
      {note && <p className={`text-xs ${note.ok ? "text-emerald-400" : "text-rose-400"}`}>{note.text}</p>}
      <div className="divide-y divide-white/5 rounded-lg border border-white/5 bg-base-950 px-3">
        <label className="flex items-center justify-between gap-3 py-2 text-sm cursor-pointer">
          <span>
            <span className="block">Taking applications</span>
            <span className="block text-xs text-slate-500">Off closes everything on this panel</span>
          </span>
          <ToggleSwitch enabled={!p.paused} onChange={onTogglePause} label={`Taking applications on ${p.name || "this panel"}`} />
        </label>
        {p.typeIds.map((id) => {
          const t = types.find((x) => x.id === id);
          if (!t) return null;
          const open = !closed.includes(id);
          return (
            <label key={id} className={`flex items-center justify-between gap-3 py-2 pl-3 text-sm cursor-pointer ${p.paused ? "opacity-50" : ""}`}>
              <span className="min-w-0">
                <span className="block truncate">
                  {t.emoji ? `${t.emoji} ` : ""}
                  {t.name}
                </span>
                <span className="block text-xs text-slate-500">{!t.enabled ? "Turned off in Applications" : open ? "Open" : "Closed: shows as a grey button"}</span>
              </span>
              <ToggleSwitch enabled={open && t.enabled} disabled={p.paused || !t.enabled} onChange={() => onToggleType(id)} label={`${t.name} open`} />
            </label>
          );
        })}
      </div>
      {!live && (
        <div className="flex flex-wrap items-center gap-2 border-t border-white/5 pt-3">
          <button type="button" onClick={onEdit} className="neon-button-sm">
            Edit
          </button>
          <button
            type="button"
            onClick={onRepost}
            disabled={posting || p.paused}
            title={p.paused ? 'Turn on "Taking applications" first' : undefined}
            className="px-3 py-1.5 text-xs rounded-lg border border-white/10 text-slate-300 hover:text-white disabled:opacity-50"
          >
            {posting ? "Posting…" : p.messageId ? "🔁 Repost" : "📌 Post now"}
          </button>
          <button type="button" onClick={onDelete} className="ml-auto px-3 py-1.5 text-xs rounded-lg text-slate-500 hover:text-rose-400">
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

interface PanelDraft {
  id?: string;
  name: string;
  channelId: string;
  description: string;
  layout: ApplicationPanelLayout;
  typeIds: string[];
  savedEmbedId: string | null;
  paused: boolean;
  closedTypeIds: string[];
  messageId: string | null;
}

function PanelWizard({
  guildId,
  initial,
  types,
  channels,
  onClose,
  onSaved,
}: {
  guildId: string;
  initial: ApplicationPanelRow | null;
  types: ApplicationTypeRow[];
  channels: DiscordChannelOption[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const isNew = !initial;
  const [p, setP] = useState<PanelDraft>(() =>
    initial
      ? { ...initial, description: initial.description ?? "", closedTypeIds: initial.closedTypeIds ?? [] }
      : { name: "", channelId: "", description: "", layout: "BUTTONS", typeIds: types.length === 1 ? [types[0].id] : [], savedEmbedId: null, paused: false, closedTypeIds: [], messageId: null }
  );
  const [formKey] = useState(() => initial?.id ?? `new-${Date.now().toString(36)}`);
  const [step, setStep] = useState(0);
  const [done, setDone] = useState<Set<number>>(() => new Set(isNew ? [] : PANEL_STEPS.map((_, i) => i)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const patch = (c: Partial<PanelDraft>) => setP((x) => ({ ...x, ...c }));
  const key = PANEL_STEPS[step].key;

  function blockerFor(k: string): string | null {
    if (k === "name") return !p.name.trim() ? "Give it a name to go on." : !p.channelId ? "Pick a channel to go on." : null;
    if (k === "apps") return p.typeIds.length ? null : "Add at least one application to go on.";
    return null;
  }
  const blocker = blockerFor(key);
  const saveBlocker = blockerFor("name") ?? blockerFor("apps");

  function go(i: number) {
    setDone((d) => new Set(d).add(step));
    setStep(i);
    document.getElementById("panel-wizard")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  function move(i: number, d: number) {
    const next = [...p.typeIds];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    patch({ typeIds: next });
  }

  // Saves, then posts it now (a fresh message at the bottom of the channel).
  async function finish() {
    if (saveBlocker) {
      setError(saveBlocker);
      return;
    }
    setBusy(true);
    setError(null);
    const body = { name: p.name.trim(), channelId: p.channelId, description: p.description, layout: p.layout, typeIds: p.typeIds, savedEmbedId: p.savedEmbedId };
    try {
      const row = p.id
        ? await api.updateApplicationPanel(guildId, p.id, { ...body, paused: p.paused, closedTypeIds: p.closedTypeIds })
        : await api.addApplicationPanel(guildId, body);
      if (row.paused) {
        setResult({ ok: true, text: "Saved. It isn't taking applications, so it wasn't posted. Turn it on from its card to post it." });
      } else {
        const r = await api.repostApplicationPanel(guildId, row.id).catch((e: Error) => ({ posted: false, message: e.message, failed: true }));
        setResult("failed" in r ? { ok: false, text: `Saved, but couldn't post it: ${r.message}` } : { ok: true, text: r.message === "Posted." || r.message === "Reposted." ? `${r.message} Members can tap it in ${channelName(channels, row.channelId)} now.` : r.message });
      }
      setP((x) => ({ ...x, id: row.id }));
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save it.");
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <NeonCard>
        <div className="py-6 text-center">
          <div className="text-5xl">{result.ok ? "📌" : "⚠️"}</div>
          <h3 className="mt-2 text-2xl font-bold">{isNew ? `${p.name} is made` : `${p.name} is saved`}</h3>
          <p className={`mt-1 text-sm ${result.ok ? "text-slate-400" : "text-rose-400"}`}>{result.text}</p>
          <div className="mx-auto mt-5 max-w-md text-left">
            <PanelCard p={{ ...p, messageId: result.ok ? "posted" : null }} types={types} channels={channels} live onTogglePause={() => null} onToggleType={() => null} />
          </div>
          <button type="button" onClick={onClose} className="neon-button mt-5">
            Back to all panels
          </button>
        </div>
      </NeonCard>
    );
  }

  return (
    <div id="panel-wizard" className="scroll-mt-20">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-400">
          {isNew ? "Making" : "Editing"}: <b className="text-slate-100">{p.name || "New panel"}</b>
          {!isNew && <span className="ml-2 text-xs text-slate-500">Tap any step to jump to it.</span>}
        </p>
        <button type="button" onClick={onClose} className="px-3 py-1.5 text-sm rounded-lg border border-white/10 text-slate-400 hover:text-white">
          ✕ {isNew ? "Cancel" : "Close"}
        </button>
      </div>
      <Stepper steps={PANEL_STEPS} current={step} done={done} free={!isNew} onGo={go} />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0">
          <StepIntro steps={PANEL_STEPS} current={step} />

          {key === "name" && (
            <NeonCard>
              <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500" htmlFor="panel-name">
                Panel name
                <Required />
              </label>
              <input id="panel-name" autoFocus maxLength={80} placeholder="Example: Staff & creators" className="mb-4 w-full rounded-lg border border-white/10 bg-base-950 p-2.5 text-sm" value={p.name} onChange={(e) => patch({ name: e.target.value })} />
              <label className="mb-2 block text-xs uppercase tracking-wide text-slate-500">
                Post it in
                <Required />
              </label>
              <ChannelSelect guildId={guildId} value={p.channelId || null} onChange={(channelId) => patch({ channelId })} />
              {!isNew && <p className="-mt-2 text-xs text-slate-500">Pick another channel to move it: the old message is deleted and it&apos;s posted there.</p>}
            </NeonCard>
          )}

          {key === "apps" && (
            <NeonCard>
              {types.length === 0 ? (
                <p className="text-sm text-slate-400">You don&apos;t have any applications yet. Make one in the Applications tab first.</p>
              ) : (
                <>
                  <div className="space-y-2">
                    {p.typeIds.map((id, i) => {
                      const t = types.find((x) => x.id === id);
                      if (!t) return null;
                      return (
                        <div key={id} className="flex items-center gap-3 rounded-lg border border-white/10 bg-base-950 px-3 py-2">
                          <span className="grid h-6 w-6 shrink-0 place-items-center rounded bg-base-800 text-xs font-bold text-slate-400">{i + 1}</span>
                          <span className="min-w-0 flex-1 truncate text-sm">
                            {t.emoji ? `${t.emoji} ` : ""}
                            {t.name}
                            {!t.enabled && <span className="text-xs text-slate-500"> · turned off</span>}
                          </span>
                          <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="h-8 w-8 rounded-md border border-white/10 text-slate-500 hover:text-slate-200 disabled:opacity-30">
                            ↑
                          </button>
                          <button type="button" aria-label="Move down" disabled={i === p.typeIds.length - 1} onClick={() => move(i, 1)} className="h-8 w-8 rounded-md border border-white/10 text-slate-500 hover:text-slate-200 disabled:opacity-30">
                            ↓
                          </button>
                          <button type="button" onClick={() => patch({ typeIds: p.typeIds.filter((x) => x !== id) })} className="px-2 text-xs text-slate-500 hover:text-rose-400">
                            Remove
                          </button>
                        </div>
                      );
                    })}
                    {p.typeIds.length === 0 && <p className="text-sm text-slate-500">Nothing on it yet. Add one below.</p>}
                  </div>
                  {types.some((t) => !p.typeIds.includes(t.id)) && (
                    <div className="mt-4">
                      <p className="mb-2 text-xs text-slate-500">+ Add</p>
                      <div className="flex flex-wrap gap-2">
                        {types
                          .filter((t) => !p.typeIds.includes(t.id))
                          .map((t) => (
                            <button key={t.id} type="button" onClick={() => patch({ typeIds: [...p.typeIds, t.id] })} className="rounded-lg border border-dashed border-white/15 px-3 py-2 text-sm hover:border-neon-blue/50">
                              {t.emoji ? `${t.emoji} ` : ""}
                              {t.name}
                            </button>
                          ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </NeonCard>
          )}

          {key === "layout" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <ChoiceCard on={p.layout === "BUTTONS"} icon="🔘" title="A button for each" desc="Best for up to 5 applications. Closed ones stay as grey buttons." onClick={() => patch({ layout: "BUTTONS" })} />
              <ChoiceCard on={p.layout === "DROPDOWN"} icon="📋" title="One drop-down" desc="Keeps the post small when there are many." onClick={() => patch({ layout: "DROPDOWN" })} />
            </div>
          )}

          {key === "post" && (
            <NeonCard>
              <ModuleMessage
                key={formKey}
                guildId={guildId}
                title="The post"
                description="The embed on the panel. The apply buttons or drop-down are added under it."
                ownerKey={`applicationPanel:${formKey}`}
                savedEmbedId={p.savedEmbedId}
                onSavedEmbedChange={(savedEmbedId) => patch({ savedEmbedId })}
                seed={() => designFrom({ title: p.name || "Applications", description: p.description || "Tap below to apply.", color: "#4C8DFF" })}
                moduleButtons={
                  p.layout === "DROPDOWN"
                    ? ["Select an application type… ▾"]
                    : p.typeIds.map((id) => types.find((t) => t.id === id)).filter((t): t is ApplicationTypeRow => !!t).map((t) => `${t.emoji ? `${t.emoji} ` : ""}${t.name}`)
                }
                embedsOnly
              />
            </NeonCard>
          )}
          <FormError message={error} />
        </div>

        <aside className="min-w-0 xl:sticky xl:top-4 xl:self-start">
          <p className="mb-2 flex justify-between text-[11px] font-bold uppercase tracking-wide text-slate-500">
            <span>Your card on the dashboard</span>
            <span className="text-emerald-400">● Live</span>
          </p>
          <PanelCard
            p={p}
            types={types}
            channels={channels}
            live
            onTogglePause={() => patch({ paused: !p.paused })}
            onToggleType={(id) => patch({ closedTypeIds: p.closedTypeIds.includes(id) ? p.closedTypeIds.filter((x) => x !== id) : [...p.closedTypeIds, id] })}
          />
        </aside>
      </div>

      <WizardNav
        index={step}
        total={PANEL_STEPS.length}
        nextLabel={PANEL_STEPS[step + 1]?.label}
        blocker={blocker}
        busy={busy}
        finishLabel={isNew ? "📌 Post panel" : "🔁 Save & repost"}
        onBack={() => setStep((s) => Math.max(0, s - 1))}
        onNext={() => go(step + 1)}
        onFinish={finish}
      />
    </div>
  );
}

function PanelsTab({ guildId, onGoToTypes }: { guildId: string; onGoToTypes: () => void }) {
  const confirm = useConfirm();
  const [panels, setPanels] = useState<ApplicationPanelRow[]>([]);
  const [types, setTypes] = useState<ApplicationTypeRow[]>([]);
  const [channels, setChannels] = useState<DiscordChannelOption[]>([]);
  const [wizard, setWizard] = useState<{ initial: ApplicationPanelRow | null; n: number } | null>(null);
  const [posting, setPosting] = useState<string | null>(null);
  const [postNote, setPostNote] = useState<Record<string, { ok: boolean; text: string }>>({});

  function refresh() {
    api.getApplicationPanels(guildId).then(setPanels);
    api.getApplicationTypes(guildId).then(setTypes);
  }
  useEffect(() => {
    refresh();
    api.getDiscordChannels(guildId).then((r) => setChannels([...r.textChannels, ...r.voiceChannels])).catch(() => null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  // Both switches change the posted panel in place (no repost).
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
  async function repost(panel: ApplicationPanelRow) {
    if (panel.messageId && !(await confirm(`Repost "${panel.name}"? The old message in ${channelName(channels, panel.channelId) ?? "its channel"} is deleted and a fresh one is posted at the bottom of the channel.`))) return;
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

  if (wizard) {
    return <PanelWizard key={wizard.n} guildId={guildId} initial={wizard.initial} types={types} channels={channels} onClose={() => setWizard(null)} onSaved={refresh} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <p className="max-w-2xl text-sm text-slate-400">A panel is the post members tap to apply. One panel can offer several applications.</p>
        {types.length === 0 ? (
          <button onClick={onGoToTypes} className="shrink-0 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-300">
            ⚠ Make an application first
          </button>
        ) : (
          <button onClick={() => setWizard({ initial: null, n: Date.now() })} className="neon-button-sm shrink-0">
            + New panel
          </button>
        )}
      </div>

      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,420px),1fr))]">
        {panels.map((p) => (
          <PanelCard
            key={p.id}
            p={p}
            types={types}
            channels={channels}
            note={postNote[p.id]}
            posting={posting === p.id}
            onTogglePause={() => togglePause(p)}
            onToggleType={(id) => toggleType(p, id)}
            onRepost={() => repost(p)}
            onEdit={() => setWizard({ initial: p, n: Date.now() })}
            onDelete={() => remove(p)}
          />
        ))}
        <button
          type="button"
          onClick={() => (types.length ? setWizard({ initial: null, n: Date.now() }) : onGoToTypes())}
          className="flex min-h-[220px] flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-white/15 p-4 text-center hover:border-neon-blue/60"
        >
          <span className="text-4xl leading-none text-neon-blue">+</span>
          <span className="font-semibold">{types.length ? "New panel" : "Make an application first"}</span>
          <span className="text-xs text-slate-500">{types.length ? "Step by step, 4 short steps" : "Panels offer the applications you make"}</span>
        </button>
      </div>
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

      <InProgress guildId={guildId} bump={0} />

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

// ---------------------------------------------------------------------------
// Trial Mods: every trial call, and whether a final-say role agreed.
// ---------------------------------------------------------------------------

function TrialReport({ guildId }: { guildId: string }) {
  const [calls, setCalls] = useState<TrialCallRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    api
      .getApplicationTrialReport(guildId)
      .then((r) => setCalls(r.calls))
      .catch((e: Error) => setError(e.message || "Couldn't load the report."));
  }, [guildId]);

  if (error) return <FormError message={error} />;
  if (!calls) return <p className="text-sm text-slate-500">Loading…</p>;
  if (!calls.length)
    return (
      <EmptyState
        icon="📋"
        title="No trial calls yet"
        desc="Edit an application, open the Who decides step, and put your Trial Mod role under Needs a check. Every call they make shows up here."
      />
    );

  const people = [...new Set(calls.map((c) => c.by))].map((by) => {
    const mine = calls.filter((c) => c.by === by);
    const checked = mine.filter((c) => c.final);
    const agreed = checked.filter((c) => c.final === c.decision).length;
    const avg = Math.round(mine.reduce((n, c) => n + appReasonWords(c.reason || ""), 0) / mine.length);
    return { by, name: mine[0].byName, mine, checked: checked.length, agreed, avg };
  });

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-400">Every call a Trial Mod made in the last 6 months, and whether a final-say role agreed. Use it to decide who&apos;s ready for more access.</p>
      {people.map((p) => {
        const pct = p.checked ? Math.round((p.agreed / p.checked) * 100) : null;
        return (
          <NeonCard key={p.by}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-lg font-semibold">{p.name}</p>
              <span className={`font-bold ${pct === null ? "text-slate-500" : pct >= 75 ? "text-emerald-400" : pct >= 50 ? "text-amber-300" : "text-red-400"}`}>
                {pct === null ? "No checked calls yet" : `${pct}% agreed`}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <StatCard label="Calls made" value={p.mine.length} />
              <StatCard label="Confirmed" value={p.agreed} />
              <StatCard label="Overruled" value={p.checked - p.agreed} />
              <StatCard label="Avg reason" value={`${p.avg} words`} />
            </div>
            <button type="button" onClick={() => setOpen(open === p.by ? null : p.by)} className="mt-3 text-sm text-neon-blue hover:underline">
              {open === p.by ? "Hide their calls" : `Show their ${p.mine.length} call${p.mine.length === 1 ? "" : "s"}`}
            </button>
            {open === p.by && (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs uppercase text-slate-500">
                      <th className="py-1.5 pr-3">Applicant</th>
                      <th className="py-1.5 pr-3">Their call</th>
                      <th className="py-1.5">Checked</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.mine.map((c) => (
                      <tr key={c.applicationId + c.at} className="border-t border-white/5 align-top">
                        <td className="py-2 pr-3">
                          {c.applicant}
                          <span className="block text-xs text-slate-500">{c.type} · {new Date(c.at).toLocaleDateString()}</span>
                        </td>
                        <td className="py-2 pr-3">
                          {c.decision === "accept" ? "✅ Accept" : "❌ Deny"}
                          {c.reason && <span className="block text-xs text-slate-400">“{c.reason}”{c.short ? " ⚠️ short" : ""}</span>}
                        </td>
                        <td className="py-2">
                          {!c.final ? (
                            <span className="text-amber-300">⏳ Waiting</span>
                          ) : (
                            <>
                              <span className={c.final === c.decision ? "text-emerald-400" : "text-red-400"}>{c.final === c.decision ? "✓ Confirmed" : "↩️ Overruled"}</span>
                              {c.finalBy && <span className="text-slate-500"> by {c.finalBy}</span>}
                              {c.finalReason && <span className="block text-xs text-slate-400">“{c.finalReason}”</span>}
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </NeonCard>
        );
      })}
    </div>
  );
}
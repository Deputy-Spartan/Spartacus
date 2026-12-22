// Applications: how each question is answered (typed, buttons or a
// drop-down), how the questions look in DMs, and the opening message. Shared
// by the dashboard (editor), the API (cleaning what's saved) and the bot.

export type AppQuestionKind = "short" | "long" | "buttons" | "menu";
export type AppButtonStyle = "primary" | "secondary" | "success" | "danger";

export interface AppQuestion {
  label: string;
  kind: AppQuestionKind;
  required: boolean;
  hint: string;
  options: string[];
  btnStyle: AppButtonStyle;
  multi: boolean;
  // Typed answers only: fewer words than this are sent back. 0 = off.
  minWords?: number;
  // Older saves only had this; kept so they still read the same.
  style?: "SHORT" | "PARAGRAPH";
}

export interface AppFlow {
  introTitle: string;
  introColor: string;
  introMode: "button" | "auto";
  startLabel: string;
  questionColor: string;
  showNumber: boolean;
  showBar: boolean;
  cancelButton: boolean;
  // On: an answer under a question's minimum words is sent back. Off: it
  // goes through, and staff can see it's short.
  enforceMinWords: boolean;
  // Stamp "62 words" on the answered question in their DMs / on the staff post.
  wordCountDm: boolean;
  wordCountStaff: boolean;
  wordCountStyle: AppWordCountStyle;
}

export type AppWordCountStyle = "short" | "vs" | "check";
export const APP_WORD_COUNT_STYLES: AppWordCountStyle[] = ["short", "vs", "check"];

export const APP_KINDS: AppQuestionKind[] = ["short", "long", "buttons", "menu"];
export const APP_BUTTON_STYLES: AppButtonStyle[] = ["primary", "secondary", "success", "danger"];
// Four rows of five buttons, leaving the last row for Skip and Cancel.
export const APP_MAX_BUTTONS = 20;
export const APP_MAX_MENU = 25;
export const APP_BUTTON_LABEL_MAX = 80;
export const APP_MENU_LABEL_MAX = 100;
export const APP_LABEL_MAX = 256;
export const APP_HINT_MAX = 200;
export const APP_MIN_WORDS_MAX = 500;

export function appWordCount(text: string): number {
  return (text.trim().match(/\S+/g) ?? []).length;
}

export const APP_FLOW_DEFAULTS: AppFlow = {
  introTitle: "📋 {type}",
  introColor: "#4C8DFF",
  introMode: "button",
  startLabel: "Start",
  questionColor: "#4C8DFF",
  showNumber: true,
  showBar: true,
  cancelButton: true,
  enforceMinWords: true,
  wordCountDm: true,
  wordCountStaff: true,
  wordCountStyle: "short",
};

const HEX = /^#[0-9a-f]{6}$/i;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export function appOptionsMax(kind: AppQuestionKind): number {
  return kind === "buttons" ? APP_MAX_BUTTONS : kind === "menu" ? APP_MAX_MENU : 0;
}

export function isChoiceKind(kind: AppQuestionKind): boolean {
  return kind === "buttons" || kind === "menu";
}

// Reads one saved question, old or new. A buttons/menu question with fewer
// than 2 usable choices falls back to a short typed answer.
export function cleanAppQuestion(raw: unknown): AppQuestion | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const label = str(r.label, APP_LABEL_MAX);
  if (!label) return null;
  let kind: AppQuestionKind = APP_KINDS.includes(r.kind as AppQuestionKind)
    ? (r.kind as AppQuestionKind)
    : r.style === "PARAGRAPH"
      ? "long"
      : "short";
  const labelMax = kind === "buttons" ? APP_BUTTON_LABEL_MAX : APP_MENU_LABEL_MAX;
  let options: string[] = [];
  if (isChoiceKind(kind)) {
    const seen = new Set<string>();
    for (const o of Array.isArray(r.options) ? r.options : []) {
      const v = str(o, labelMax);
      if (!v || seen.has(v.toLowerCase())) continue;
      seen.add(v.toLowerCase());
      options.push(v);
    }
    options = options.slice(0, appOptionsMax(kind));
    if (options.length < 2) {
      kind = "short";
      options = [];
    }
  }
  const minWords = isChoiceKind(kind) ? 0 : Math.max(0, Math.min(APP_MIN_WORDS_MAX, Math.floor(Number(r.minWords) || 0)));
  return {
    label,
    kind,
    required: r.required !== false,
    hint: str(r.hint, APP_HINT_MAX),
    options,
    btnStyle: APP_BUTTON_STYLES.includes(r.btnStyle as AppButtonStyle) ? (r.btnStyle as AppButtonStyle) : "primary",
    multi: kind === "menu" && r.multi === true,
    ...(minWords ? { minWords } : {}),
    style: kind === "long" ? "PARAGRAPH" : "SHORT",
  };
}

export function cleanAppQuestions(raw: unknown): AppQuestion[] {
  return (Array.isArray(raw) ? raw : []).map(cleanAppQuestion).filter((q): q is AppQuestion => q !== null);
}

export function cleanAppFlow(raw: unknown): AppFlow {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const d = APP_FLOW_DEFAULTS;
  return {
    introTitle: typeof r.introTitle === "string" ? r.introTitle.slice(0, 256) : d.introTitle,
    introColor: typeof r.introColor === "string" && HEX.test(r.introColor) ? r.introColor : d.introColor,
    introMode: r.introMode === "auto" ? "auto" : "button",
    startLabel: str(r.startLabel, 80) || d.startLabel,
    questionColor: typeof r.questionColor === "string" && HEX.test(r.questionColor) ? r.questionColor : d.questionColor,
    showNumber: typeof r.showNumber === "boolean" ? r.showNumber : d.showNumber,
    showBar: typeof r.showBar === "boolean" ? r.showBar : d.showBar,
    cancelButton: typeof r.cancelButton === "boolean" ? r.cancelButton : d.cancelButton,
    enforceMinWords: typeof r.enforceMinWords === "boolean" ? r.enforceMinWords : d.enforceMinWords,
    wordCountDm: typeof r.wordCountDm === "boolean" ? r.wordCountDm : d.wordCountDm,
    wordCountStaff: typeof r.wordCountStaff === "boolean" ? r.wordCountStaff : d.wordCountStaff,
    wordCountStyle: APP_WORD_COUNT_STYLES.includes(r.wordCountStyle as AppWordCountStyle) ? (r.wordCountStyle as AppWordCountStyle) : d.wordCountStyle,
  };
}

export function cleanRoleIds(raw: unknown): string[] {
  return [...new Set((Array.isArray(raw) ? raw : []).filter((v): v is string => typeof v === "string" && /^\d{5,25}$/.test(v)))].slice(0, 25);
}

// ▰▰▱▱▱ — capped at 20 marks so long applications still fit.
export function appProgressBar(index: number, total: number): string {
  if (total <= 0) return "";
  const width = Math.min(total, 20);
  const filled = Math.max(1, Math.min(width, Math.round(((index + 1) / total) * width)));
  return "▰".repeat(filled) + "▱".repeat(width - filled);
}

// "62 words", "62 / 50 words" or "✓ 62 words" (✗ when under the minimum,
// which only happens when short answers are allowed through).
export function appWordTag(count: number, min: number, style: AppWordCountStyle): string {
  const w = `word${count === 1 ? "" : "s"}`;
  if (style === "vs" && min > 0) return `${count} / ${min} words`;
  if (style === "check" && min > 0) return `${count >= min ? "✓" : "✗"} ${count} ${w}`;
  return `${count} ${w}`;
}

export function appHowToAnswer(q: AppQuestion, flow?: Pick<AppFlow, "enforceMinWords">): string {
  const min = q.minWords
    ? flow?.enforceMinWords === false
      ? `aim for at least ${q.minWords} words`
      : `at least ${q.minWords} words`
    : "";
  switch (q.kind) {
    case "short":
      return min ? `Type your answer below (${min}).` : "Type your answer below.";
    case "long":
      return min ? `Type your answer below (${min}). It can be a few lines.` : "Type your answer below. It can be a few lines.";
    case "buttons":
      return "Tap a button below.";
    case "menu":
      return q.multi ? "Pick one or more from the menu below." : "Pick one from the menu below.";
  }
}

export function appDefaultIntro(flow: AppFlow): string {
  return flow.introMode === "button"
    ? "Thanks for applying!\n\nI'll ask **{count}** question(s), one at a time. Some you type, some you just tap.\n\nTap **{start}** when you're ready."
    : "Thanks for applying!\n\nI'll ask **{count}** question(s), one at a time. Some you type, some you just tap.\n\nYour first question is below.";
}

// ---- The posted panel's buttons / drop-down ----
// Built as raw Discord JSON so the bot (posting) and the API (switching an
// application open or closed in place) make exactly the same thing.

export interface AppPanelTypeInfo {
  id: string;
  name: string;
  emoji: string | null;
  description: string | null;
}

function rawEmoji(emoji: string | null): Record<string, unknown> | undefined {
  const e = (emoji ?? "").trim();
  if (!e) return undefined;
  const custom = /^<(a?):(\w{2,32}):(\d{5,25})>$/.exec(e);
  if (custom) return { id: custom[3], name: custom[2], animated: custom[1] === "a" };
  return /^[\w\s]+$/.test(e) ? undefined : { name: e };
}

export function cleanIdList(raw: unknown): string[] {
  return [...new Set((Array.isArray(raw) ? raw : []).filter((v): v is string => typeof v === "string" && v.length > 0))];
}

// Closed applications stay on the panel as grey, untappable buttons so
// members can see they exist. In a drop-down they're left out; with nothing
// open the menu shows as closed. A paused panel closes everything.
export function appPanelComponents(
  panel: { id: string; layout: string; paused: boolean },
  types: AppPanelTypeInfo[],
  closedTypeIds: string[]
): Array<Record<string, unknown>> {
  const closed = new Set(closedTypeIds);
  const isOpen = (t: AppPanelTypeInfo) => !panel.paused && !closed.has(t.id);
  if (!types.length) return [];

  if (panel.layout === "DROPDOWN") {
    const open = types.filter(isOpen).slice(0, 25);
    const shown = open.length ? open : types.slice(0, 25);
    return [
      {
        type: 1,
        components: [
          {
            type: 3,
            custom_id: `applicationpanel:${panel.id}`,
            placeholder: open.length ? "Select an application type…" : "Applications are closed right now",
            disabled: open.length === 0,
            options: shown.map((t) => ({
              label: t.name.slice(0, 100),
              value: t.id,
              ...(rawEmoji(t.emoji) ? { emoji: rawEmoji(t.emoji) } : {}),
              ...(t.description ? { description: t.description.slice(0, 100) } : {}),
            })),
          },
        ],
      },
    ];
  }

  const rows: Array<Record<string, unknown>> = [];
  const list = types.slice(0, 25);
  for (let r = 0; r < list.length; r += 5) {
    rows.push({
      type: 1,
      components: list.slice(r, r + 5).map((t) => {
        const open = isOpen(t);
        return {
          type: 2,
          custom_id: `applicationpanel:${panel.id}:${t.id}`,
          label: (open ? t.name : `${t.name} · Closed`).slice(0, 80),
          style: open ? 1 : 2,
          disabled: !open,
          ...(rawEmoji(t.emoji) ? { emoji: rawEmoji(t.emoji) } : {}),
        };
      }),
    });
  }
  return rows;
}

export function appFillTokens(text: string, values: { type: string; count: number; start: string }): string {
  return text.replace(/\{type\}/g, values.type).replace(/\{count\}/g, String(values.count)).replace(/\{start\}/g, values.start);
}

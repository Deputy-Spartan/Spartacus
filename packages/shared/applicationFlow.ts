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
}

export const APP_KINDS: AppQuestionKind[] = ["short", "long", "buttons", "menu"];
export const APP_BUTTON_STYLES: AppButtonStyle[] = ["primary", "secondary", "success", "danger"];
// Four rows of five buttons, leaving the last row for Skip and Cancel.
export const APP_MAX_BUTTONS = 20;
export const APP_MAX_MENU = 25;
export const APP_BUTTON_LABEL_MAX = 80;
export const APP_MENU_LABEL_MAX = 100;
export const APP_LABEL_MAX = 256;
export const APP_HINT_MAX = 200;

export const APP_FLOW_DEFAULTS: AppFlow = {
  introTitle: "📋 {type}",
  introColor: "#4C8DFF",
  introMode: "button",
  startLabel: "Start",
  questionColor: "#4C8DFF",
  showNumber: true,
  showBar: true,
  cancelButton: true,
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
  return {
    label,
    kind,
    required: r.required !== false,
    hint: str(r.hint, APP_HINT_MAX),
    options,
    btnStyle: APP_BUTTON_STYLES.includes(r.btnStyle as AppButtonStyle) ? (r.btnStyle as AppButtonStyle) : "primary",
    multi: kind === "menu" && r.multi === true,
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

export function appHowToAnswer(q: AppQuestion): string {
  switch (q.kind) {
    case "short":
      return "Type your answer below.";
    case "long":
      return "Type your answer below. It can be a few lines.";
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

export function appFillTokens(text: string, values: { type: string; count: number; start: string }): string {
  return text.replace(/\{type\}/g, values.type).replace(/\{count\}/g, String(values.count)).replace(/\{start\}/g, values.start);
}

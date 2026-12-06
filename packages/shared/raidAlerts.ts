// Alert Buttons (was Raid Alerts): one Discord panel with rows of buttons.
// Each row (Raid, Sale Run, Farm Run...) has its own buttons, color, role to
// ping, alerts channel and alert wording. "tap" = one button per choice
// (fastest). "ask" = one button per row that opens a short form.

export const ALERT_ROWS_MAX = 5; // Discord fits 5 rows of buttons in one message
export const ALERT_ROW_BUTTONS_MAX = 5; // and 5 buttons in a row
export const ALERT_ROW_ANSWERS_MAX = 4; // quick answers (plus Undo) fit one row
export const ALERT_PRESETS_MAX = 20; // saved starting points per server
export const RAID_ALERT_COOLDOWNS = [0, 30, 60, 300, 600, 1800] as const;
export const RAID_ALERT_COLORS = ["red", "green", "blue", "grey"] as const;
export type RaidAlertColor = (typeof RAID_ALERT_COLORS)[number];
export const RAID_ALERT_COUNTS = ["1-2", "3-5", "6+"] as const;
export const RAID_ALERT_UNDO_SECONDS = 15;

export interface AlertButtonRow {
  name: string; // "Raid"
  emoji: string; // shown on each button, "" for none
  color: RaidAlertColor;
  buttons: string[]; // 1 to 5
  roleId: string | null; // who gets pinged
  alertChannelId: string | null; // where the alert is posted
  title: string; // alert title, {button} = the button tapped
  spotLabel: string; // field name for the button tapped, like "Base"
  question: string; // like "Raiders", "" = don't ask
  answers: string[]; // quick answers offered after a tap
  joinLabel: string; // "On my way"
  doneLabel: string; // "Raid over"
  onMyWay: boolean;
  undo: boolean;
  cooldownSeconds: number;
}

export interface RaidAlertSettings {
  name: string; // the panel's name on the dashboard, like "Raids" or "Trading"
  style: "tap" | "ask";
  panelChannelId: string | null;
  panelTitle: string;
  panelText: string;
  embedColor: string; // #rrggbb
  savedEmbedId: string | null;
  pressRoleId: string | null; // null = everyone can press
  rows: AlertButtonRow[];
  presets: AlertButtonRow[]; // the server's own "Add a row" choices
}

type Preset = Omit<AlertButtonRow, "roleId" | "alertChannelId" | "onMyWay" | "undo">;
const preset = (name: string, emoji: string, color: RaidAlertColor, buttons: string[], title: string, spotLabel: string, question: string, answers: string[], joinLabel: string, doneLabel: string, cooldownSeconds: number): Preset => ({ name, emoji, color, buttons, title, spotLabel, question, answers, joinLabel, doneLabel, cooldownSeconds });

// The 10 starting points every server begins with. Each server can edit,
// delete and add its own (saved in settings.presets).
export const ALERT_ROW_PRESETS: Preset[] = [
  preset("Raid", "🚨", "red", ["Main Base", "North Outpost", "Farm Base"], "Raid on {button}!", "Base", "Raiders", [...RAID_ALERT_COUNTS], "On my way", "Raid over", 60),
  preset("Sale Run", "💰", "green", ["Outpost", "Bandit Camp", "Fishing Village"], "Sale run to {button}", "Going to", "Room for", ["1", "2", "3+"], "I'm in", "Run done", 300),
  preset("Farm Run", "🌾", "green", ["Sulfur", "Metal", "Wood"], "Farm run: {button}", "Farming", "How long", ["30 min", "1 hour", "2+ hours"], "I'm in", "Done farming", 0),
  preset("PvP Call", "⚔️", "red", ["Roam", "Counter", "Defend"], "{button} now!", "Call", "Enemies", [...RAID_ALERT_COUNTS], "On my way", "Fight over", 60),
  preset("Boss / Event", "🎯", "blue", ["Heli", "Bradley", "Cargo"], "{button} is up", "Event", "Spots left", ["1", "2", "3+"], "Count me in", "Event over", 300),
  preset("Need Help", "🆘", "blue", ["Help me", "Need a ride", "Need gear"], "{button}", "Asking for", "", [], "Coming", "Sorted", 60),
  preset("Supply Drop", "📦", "grey", ["Drop near base", "Drop far"], "Supply drop: {button}", "Drop", "", [], "Going", "Got it", 0),
  preset("Base Build", "🔨", "grey", ["Need farm", "Upkeep low", "Building now"], "Base: {button}", "Job", "", [], "Helping", "Done", 600),
  preset("Game Night", "🎮", "blue", ["Starting now", "In 15 min"], "Game night {button}", "When", "", [], "I'll be there", "Ended", 1800),
  preset("Custom", "🔔", "grey", ["Button 1"], "{button}", "Picked", "", [], "On my way", "Done", 0),
];

export function rowFromPreset(p: Preset): AlertButtonRow {
  return { ...p, buttons: [...p.buttons], answers: [...p.answers], roleId: null, alertChannelId: null, onMyWay: true, undo: true };
}

export const ALERT_PANELS_MAX = 10;

export const RAID_ALERT_DEFAULTS: RaidAlertSettings = {
  name: "Alert Buttons",
  style: "tap",
  panelChannelId: null,
  panelTitle: "🚨 Need the clan?",
  panelText: "Tap a button to alert the clan. Only use it for real calls.",
  embedColor: "#da373c",
  savedEmbedId: null,
  pressRoleId: null,
  rows: [rowFromPreset(ALERT_ROW_PRESETS[0])],
  presets: ALERT_ROW_PRESETS.map(rowFromPreset),
};

export const defaultAlertPresets = () => ALERT_ROW_PRESETS.map(rowFromPreset);

const snowflake = (v: unknown) => (typeof v === "string" && /^\d{15,25}$/.test(v) ? v : null);
const text = (v: unknown, max: number, fallback: string) => {
  if (typeof v !== "string") return fallback;
  const t = v.replace(/\s+/g, " ").trim().slice(0, max);
  return t || fallback;
};
const optText = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
// One emoji only: a bad emoji makes Discord refuse the whole message.
const EMOJI = /^\p{Extended_Pictographic}(️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*$/u;
export const cleanAlertEmoji = (v: unknown) => (typeof v === "string" && v.length <= 16 && EMOJI.test(v.trim()) ? v.trim() : "");

function cleanList(v: unknown, max: number, len: number): string[] {
  const out: string[] = [];
  for (const b of Array.isArray(v) ? v : []) {
    const t = optText(b, len);
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

export function cleanAlertRow(v: unknown): AlertButtonRow {
  const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const D = ALERT_ROW_PRESETS[0];
  const buttons = cleanList(b.buttons, ALERT_ROW_BUTTONS_MAX, 40);
  return {
    name: text(b.name, 40, "Alerts"),
    emoji: b.emoji === "" ? "" : cleanAlertEmoji(b.emoji),
    color: (RAID_ALERT_COLORS as readonly string[]).includes(b.color as string) ? (b.color as RaidAlertColor) : D.color,
    buttons: buttons.length ? buttons : ["Button 1"],
    roleId: snowflake(b.roleId),
    alertChannelId: snowflake(b.alertChannelId),
    title: text(b.title, 200, "{button}"),
    spotLabel: text(b.spotLabel, 40, "Picked"),
    question: optText(b.question, 40),
    answers: cleanList(b.answers, ALERT_ROW_ANSWERS_MAX, 20),
    joinLabel: text(b.joinLabel, 40, "On my way"),
    doneLabel: text(b.doneLabel, 40, "Done"),
    onMyWay: typeof b.onMyWay === "boolean" ? b.onMyWay : true,
    undo: typeof b.undo === "boolean" ? b.undo : true,
    cooldownSeconds: (RAID_ALERT_COOLDOWNS as readonly number[]).includes(b.cooldownSeconds as number) ? (b.cooldownSeconds as number) : 0,
  };
}

export function cleanAlertRows(v: unknown): AlertButtonRow[] {
  const rows = (Array.isArray(v) ? v : []).slice(0, ALERT_ROWS_MAX).map(cleanAlertRow);
  return rows.length ? rows : RAID_ALERT_DEFAULTS.rows.map((r) => ({ ...r, buttons: [...r.buttons], answers: [...r.answers] }));
}

// The rows saved for a server. Servers set up before rows existed have one
// raid row in the old columns (bases, roleId, ...): those become row 1 (split
// into rows of 5 when there were more than 5 bases).
export function alertRowsFromConfig(cfg: Record<string, unknown> | null | undefined): AlertButtonRow[] {
  if (!cfg) return cleanAlertRows([]);
  if (Array.isArray(cfg.groups) && cfg.groups.length) return cleanAlertRows(cfg.groups);
  const bases = cleanList(cfg.bases, 10, 40);
  const list = bases.length ? bases : [...ALERT_ROW_PRESETS[0].buttons];
  const rows: AlertButtonRow[] = [];
  for (let i = 0; i < list.length; i += ALERT_ROW_BUTTONS_MAX) {
    rows.push(cleanAlertRow({ ...ALERT_ROW_PRESETS[0], buttons: list.slice(i, i + ALERT_ROW_BUTTONS_MAX), color: cfg.buttonColor, roleId: cfg.roleId, alertChannelId: cfg.alertChannelId, cooldownSeconds: cfg.cooldownSeconds, undo: cfg.undo, onMyWay: cfg.onMyWay }));
  }
  return rows;
}

// Old panels (posted before rows) number their buttons 0-9 straight through.
export const legacyAlertIndex = (n: number): [number, number] => [Math.floor(n / ALERT_ROW_BUTTONS_MAX), n % ALERT_ROW_BUTTONS_MAX];

export function cleanRaidAlerts(b: Record<string, unknown>): RaidAlertSettings {
  const D = RAID_ALERT_DEFAULTS;
  return {
    name: text(b.name, 60, D.name),
    style: b.style === "ask" ? "ask" : "tap",
    panelChannelId: snowflake(b.panelChannelId),
    panelTitle: text(b.panelTitle, 256, D.panelTitle),
    panelText: typeof b.panelText === "string" ? b.panelText.trim().slice(0, 2000) || D.panelText : D.panelText,
    embedColor: typeof b.embedColor === "string" && /^#[0-9a-fA-F]{6}$/.test(b.embedColor) ? b.embedColor.toLowerCase() : D.embedColor,
    savedEmbedId: typeof b.savedEmbedId === "string" && b.savedEmbedId.length <= 40 && b.savedEmbedId ? b.savedEmbedId : null,
    pressRoleId: snowflake(b.pressRoleId),
    rows: Array.isArray(b.rows) ? cleanAlertRows(b.rows) : alertRowsFromConfig(b),
    // Never saved = the 10 defaults. An empty list means they deleted them all.
    presets: Array.isArray(b.presets) ? b.presets.slice(0, ALERT_PRESETS_MAX).map(cleanAlertRow) : defaultAlertPresets(),
  };
}

// What's still missing before the panel can work, in plain words.
export function alertRowsMissing(rows: AlertButtonRow[]): string[] {
  const out: string[] = [];
  for (const r of rows) {
    if (!r.roleId) out.push(`Pick the role to ping for ${r.name}`);
    if (!r.alertChannelId) out.push(`Pick the alerts channel for ${r.name}`);
  }
  return out;
}

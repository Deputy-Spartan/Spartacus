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

export const ALERT_LOCATIONS_MAX = 20; // per button: 4 rows of 5 buttons in the "which one?" reply
export const ALERT_EMBED_FIELDS_MAX = 10;
// Tags the alert message can use. The bot fills them in when it posts.
export const ALERT_TAGS: Array<[string, string]> = [
  ["{button}", "The button tapped"],
  ["{location}", "The real location (the button name if it has none)"],
  ["{answer}", "Their quick answer"],
  ["{reporter}", "Who tapped"],
  ["{coming}", "Everyone on their way"],
  ["{count}", "How many are coming"],
  ["{note}", "Their note (Ask first style)"],
  ["{emoji}", "The row's emoji"],
  ["{row}", "The row's name"],
  ["{done}", "The finish button text"],
];

export interface AlertEmbedField {
  name: string;
  value: string;
  inline: boolean; // side by side
  on: boolean; // false = hidden but kept
}

// The alert message a row posts. Tags like {location} are filled in.
export interface AlertEmbed {
  title: string;
  description: string;
  color: string; // #rrggbb, "" = the row's button color
  footer: string;
  timestamp: boolean;
  ping: boolean; // mention the row's role above the embed
  fields: AlertEmbedField[];
  doneTitle: string; // after the finish button
  doneDescription: string;
  doneKeepFields: boolean;
}

export interface AlertButtonRow {
  name: string; // "Raid"
  emoji: string; // shown on each button, "" for none
  color: RaidAlertColor;
  buttons: string[]; // 1 to 5
  locations: string[][]; // real places for each button (same order); 2+ = they pick one
  askLocation: boolean; // also let them type a place that isn't on the list
  embed: AlertEmbed;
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
  snooze: boolean; // a 😴 Snooze pings button under the panel
  rows: AlertButtonRow[];
  presets: AlertButtonRow[]; // the server's own "Add a row" choices
}

type Preset = Omit<AlertButtonRow, "roleId" | "alertChannelId" | "onMyWay" | "undo" | "locations" | "askLocation" | "embed">;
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
  const row = { ...p, buttons: [...p.buttons], answers: [...p.answers], roleId: null, alertChannelId: null, onMyWay: true, undo: true, locations: p.buttons.map(() => []), askLocation: false };
  return { ...row, embed: defaultAlertEmbed(row) };
}

// The alert message rows had before it could be changed: same title, fields and look.
export function defaultAlertEmbed(r: { emoji: string; title: string; spotLabel: string; question: string; joinLabel: string }): AlertEmbed {
  return {
    title: `{emoji} ${r.title}`,
    description: "> {note}",
    color: "",
    footer: "",
    timestamp: true,
    ping: true,
    fields: [
      { name: r.spotLabel || "Location", value: "{location}", inline: true, on: true },
      { name: r.question || "Answer", value: "{answer}", inline: true, on: true },
      { name: "Reported by", value: "{reporter}", inline: true, on: true },
      { name: r.joinLabel || "On my way", value: "{coming}", inline: false, on: true },
    ],
    doneTitle: "✅ {done}",
    doneDescription: "> {note}",
    doneKeepFields: true,
  };
}

export interface AlertTagValues {
  button: string;
  location: string;
  answer: string; // "" = not asked, so fields using it are hidden
  reporter: string;
  coming: string; // "" = no join button
  count: string;
  note: string;
}

export interface RenderedAlertEmbed {
  title: string;
  description: string;
  color: string; // #rrggbb
  footer: string;
  timestamp: boolean;
  fields: Array<{ name: string; value: string; inline: boolean }>;
}

const ROW_HEX: Record<RaidAlertColor, string> = { red: "#da373c", green: "#248046", blue: "#5865f2", grey: "#4e5058" };

// Fills in the tags, one line at a time. A line whose tags are all empty
// (like "> {note}" with no note) is left out.
export function fillAlertTags(text: string, values: Record<string, string>): string {
  return text
    .split("\n")
    .map((line) => {
      let tags = 0;
      let filled = 0;
      const out = line.replace(/\{([a-z]+)\}/g, (m, k: string) => {
        if (!(k in values)) return m;
        tags++;
        if (values[k]) filled++;
        return values[k];
      });
      return tags && !filled ? null : out;
    })
    .filter((l): l is string => l !== null)
    .join("\n")
    .trim();
}

// The alert message for a row, ready for Discord or the dashboard preview.
export function renderAlertEmbed(r: AlertButtonRow, v: AlertTagValues, over: boolean): RenderedAlertEmbed {
  const e = r.embed;
  const values: Record<string, string> = { ...v, emoji: r.emoji, row: r.name, done: r.doneLabel };
  const fields =
    over && !e.doneKeepFields
      ? []
      : e.fields
          .filter((f) => f.on)
          .map((f) => ({ name: fillAlertTags(f.name, values).slice(0, 256), value: fillAlertTags(f.value, values).slice(0, 1024), inline: f.inline }))
          .filter((f) => f.value);
  const title = fillAlertTags(over ? e.doneTitle : e.title, values).slice(0, 256);
  const description = fillAlertTags(over ? e.doneDescription : e.description, values).slice(0, 4000);
  return {
    title: title || (fields.length || description ? "" : `${r.emoji} ${v.button}`.trim()),
    description,
    color: over ? ROW_HEX.grey : e.color || ROW_HEX[r.color],
    footer: fillAlertTags(e.footer, values).slice(0, 2000),
    timestamp: e.timestamp,
    fields: fields.map((f) => ({ ...f, name: f.name || "​" })),
  };
}

// The places to pick from for one button ([] = just the button name).
export const alertLocations = (r: AlertButtonRow, b: number): string[] => r.locations[b] ?? [];
// True when tapping the button asks which place first (panels posted before the grouped layout).
export const alertAsksWhere = (r: AlertButtonRow, b: number) => alertLocations(r, b).length > 1 || r.askLocation;

// ---- The grouped panel (one tap per place) ----
// A row whose buttons have several places is shown grouped: each button becomes a
// heading ("T1 Sale Center") with one button per place under it, so a single tap
// sends the alert for that place. Discord needs its newer message layout for the
// headings, which allows 40 parts in one message.
export const ALERT_PANEL_PARTS_MAX = 40;
export const alertRowGrouped = (r: AlertButtonRow) => r.askLocation || r.locations.some((l) => l.length > 1);
export const alertPanelGrouped = (rows: AlertButtonRow[], style: "tap" | "ask") => style === "tap" && rows.some(alertRowGrouped);

// Splits a list into even lines of at most 5 (6 becomes 3 + 3, not 5 + 1).
export function splitEven<T>(list: T[], max = 5): T[][] {
  const lines = Math.max(1, Math.ceil(list.length / max));
  const per = Math.ceil(list.length / lines) || 1;
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += per) out.push(list.slice(i, i + per));
  return out;
}

export interface AlertPanelButton {
  label: string;
  b: number; // the button
  place: number | null; // which of its places, null = the button itself
  other?: boolean; // "Other": type a place
}
export interface AlertPanelGroup {
  heading: string | null; // null = a plain row of buttons
  places: number; // how many places the heading has
  lines: AlertPanelButton[][];
}
export interface AlertPanelSection {
  g: number;
  groups: AlertPanelGroup[];
}

export function alertPanelPlan(rows: AlertButtonRow[]): AlertPanelSection[] {
  return rows.map((r, g) => {
    if (!alertRowGrouped(r)) return { g, groups: [{ heading: null, places: 0, lines: [r.buttons.map((label, b) => ({ label, b, place: null }))] }] };
    return {
      g,
      groups: r.buttons.map((name, b) => {
        const places = alertLocations(r, b);
        const lines = splitEven<AlertPanelButton>(places.length ? places.map((p, n) => ({ label: p, b, place: n })) : [{ label: name, b, place: null }]);
        if (r.askLocation) {
          const other = { label: "Other", b, place: null, other: true };
          const last = lines[lines.length - 1];
          if (last.length < 5) last.push(other);
          else lines.push([other]);
        }
        return { heading: name, places: places.length, lines };
      }),
    };
  });
}

// How many parts the grouped panel uses (the bot builds it the same way):
// the box and its text, then per row a line + its name when there are several
// rows, then per group a line + heading, and each line of buttons with its buttons.
export function alertPanelParts(rows: AlertButtonRow[]): number {
  let n = 2;
  for (const s of alertPanelPlan(rows)) {
    if (rows.length > 1) n += 2;
    for (const grp of s.groups) {
      n += grp.heading ? 2 : rows.length > 1 ? 0 : 1;
      for (const line of grp.lines) n += 1 + line.length;
    }
  }
  return n;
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
  snooze: true,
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

// Keeps a text with its line breaks (for the alert's text), trimmed and cut short.
const longText = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");
const hexColor = (v: unknown) => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : "");

export function cleanAlertEmbed(v: unknown, fallback: AlertEmbed): AlertEmbed {
  if (!v || typeof v !== "object") return fallback;
  const e = v as Record<string, unknown>;
  const bool = (x: unknown, d: boolean) => (typeof x === "boolean" ? x : d);
  const fields = (Array.isArray(e.fields) ? e.fields : [])
    .slice(0, ALERT_EMBED_FIELDS_MAX)
    .map((f) => (f && typeof f === "object" ? (f as Record<string, unknown>) : {}))
    .map((f) => ({ name: optText(f.name, 256), value: longText(f.value, 1024), inline: bool(f.inline, true), on: bool(f.on, true) }))
    .filter((f) => f.name || f.value);
  return {
    title: optText(e.title, 256),
    description: longText(e.description, 4000),
    color: hexColor(e.color),
    footer: optText(e.footer, 200),
    timestamp: bool(e.timestamp, true),
    ping: bool(e.ping, true),
    fields,
    doneTitle: optText(e.doneTitle, 256),
    doneDescription: longText(e.doneDescription, 4000),
    doneKeepFields: bool(e.doneKeepFields, true),
  };
}

export function cleanAlertRow(v: unknown): AlertButtonRow {
  const b = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const D = ALERT_ROW_PRESETS[0];
  // Buttons and their places stay side by side, so clean them together.
  const rawLocs = Array.isArray(b.locations) ? b.locations : [];
  const buttons: string[] = [];
  const locations: string[][] = [];
  (Array.isArray(b.buttons) ? b.buttons : []).forEach((x, n) => {
    const t = optText(x, 40);
    if (!t || buttons.length >= ALERT_ROW_BUTTONS_MAX || buttons.some((y) => y.toLowerCase() === t.toLowerCase())) return;
    buttons.push(t);
    locations.push(cleanList(rawLocs[n], ALERT_LOCATIONS_MAX, 100));
  });
  if (!buttons.length) (buttons.push("Button 1"), locations.push([]));
  const title = text(b.title, 200, "{button}");
  const spotLabel = text(b.spotLabel, 40, "Picked");
  const question = optText(b.question, 40);
  const joinLabel = text(b.joinLabel, 40, "On my way");
  const emoji = b.emoji === "" ? "" : cleanAlertEmoji(b.emoji);
  return {
    name: text(b.name, 40, "Alerts"),
    emoji,
    color: (RAID_ALERT_COLORS as readonly string[]).includes(b.color as string) ? (b.color as RaidAlertColor) : D.color,
    buttons,
    locations,
    askLocation: b.askLocation === true,
    embed: cleanAlertEmbed(b.embed, defaultAlertEmbed({ emoji, title, spotLabel, question, joinLabel })),
    roleId: snowflake(b.roleId),
    alertChannelId: snowflake(b.alertChannelId),
    title,
    spotLabel,
    question,
    answers: cleanList(b.answers, ALERT_ROW_ANSWERS_MAX, 20),
    joinLabel,
    doneLabel: text(b.doneLabel, 40, "Done"),
    onMyWay: typeof b.onMyWay === "boolean" ? b.onMyWay : true,
    undo: typeof b.undo === "boolean" ? b.undo : true,
    cooldownSeconds: (RAID_ALERT_COOLDOWNS as readonly number[]).includes(b.cooldownSeconds as number) ? (b.cooldownSeconds as number) : 0,
  };
}

export function cleanAlertRows(v: unknown): AlertButtonRow[] {
  const rows = (Array.isArray(v) ? v : []).slice(0, ALERT_ROWS_MAX).map(cleanAlertRow);
  return rows.length ? rows : RAID_ALERT_DEFAULTS.rows.map((r) => cleanAlertRow(r));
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
    snooze: b.snooze !== false,
    rows: Array.isArray(b.rows) ? cleanAlertRows(b.rows) : alertRowsFromConfig(b),
    // Never saved = the 10 defaults. An empty list means they deleted them all.
    presets: Array.isArray(b.presets) ? b.presets.slice(0, ALERT_PRESETS_MAX).map(cleanAlertRow) : defaultAlertPresets(),
  };
}

// What's still missing before the panel can work, in plain words.
export function alertRowsMissing(rows: AlertButtonRow[], style: "tap" | "ask" = "ask"): string[] {
  const out: string[] = [];
  for (const r of rows) {
    if (!r.roleId) out.push(`Pick the role to ping for ${r.name}`);
    if (!r.alertChannelId) out.push(`Pick the alerts channel for ${r.name}`);
  }
  if (alertPanelGrouped(rows, style) && alertPanelParts(rows) > ALERT_PANEL_PARTS_MAX) out.push("Too many place buttons for one panel: remove some places, or move a row to a new panel");
  return out;
}

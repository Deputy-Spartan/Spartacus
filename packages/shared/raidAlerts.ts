// Raid Alerts: buttons that ping a role in an alerts channel when a base is being raided.
// "tap" = one button per base (fastest). "ask" = one button that opens a short form.

export const RAID_ALERT_MAX_BASES = 10;
export const RAID_ALERT_COOLDOWNS = [0, 30, 60, 300] as const;
export const RAID_ALERT_COLORS = ["red", "green", "blue", "grey"] as const;
export type RaidAlertColor = (typeof RAID_ALERT_COLORS)[number];
export const RAID_ALERT_COUNTS = ["1-2", "3-5", "6+"] as const;
export const RAID_ALERT_UNDO_SECONDS = 15;

export interface RaidAlertSettings {
  style: "tap" | "ask";
  panelChannelId: string | null;
  bases: string[];
  roleId: string | null;
  alertChannelId: string | null;
  panelTitle: string;
  panelText: string;
  embedColor: string; // #rrggbb
  buttonColor: RaidAlertColor;
  savedEmbedId: string | null;
  cooldownSeconds: number;
  undo: boolean;
  onMyWay: boolean;
  pressRoleId: string | null; // null = everyone can press
}

export const RAID_ALERT_DEFAULTS: RaidAlertSettings = {
  style: "tap",
  panelChannelId: null,
  bases: ["Main Base", "North Outpost", "Farm Base"],
  roleId: null,
  alertChannelId: null,
  panelTitle: "🚨 Base Under Attack?",
  panelText: "Tap a button to alert the team. Only use it for real raids.",
  embedColor: "#da373c",
  buttonColor: "red",
  savedEmbedId: null,
  cooldownSeconds: 60,
  undo: true,
  onMyWay: true,
  pressRoleId: null,
};

const snowflake = (v: unknown) => (typeof v === "string" && /^\d{15,25}$/.test(v) ? v : null);
const text = (v: unknown, max: number, fallback: string) => {
  if (typeof v !== "string") return fallback;
  const t = v.trim().slice(0, max);
  return t || fallback;
};

export function cleanRaidAlertBases(v: unknown): string[] {
  const list = Array.isArray(v) ? v : [];
  const out: string[] = [];
  for (const b of list) {
    if (typeof b !== "string") continue;
    const t = b.replace(/\s+/g, " ").trim().slice(0, 40);
    if (t && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
    if (out.length >= RAID_ALERT_MAX_BASES) break;
  }
  return out.length ? out : [...RAID_ALERT_DEFAULTS.bases];
}

export function cleanRaidAlerts(b: Record<string, unknown>): RaidAlertSettings {
  const D = RAID_ALERT_DEFAULTS;
  return {
    style: b.style === "ask" ? "ask" : "tap",
    panelChannelId: snowflake(b.panelChannelId),
    bases: cleanRaidAlertBases(b.bases),
    roleId: snowflake(b.roleId),
    alertChannelId: snowflake(b.alertChannelId),
    panelTitle: text(b.panelTitle, 256, D.panelTitle),
    panelText: text(b.panelText, 2000, D.panelText),
    embedColor: typeof b.embedColor === "string" && /^#[0-9a-fA-F]{6}$/.test(b.embedColor) ? b.embedColor.toLowerCase() : D.embedColor,
    buttonColor: (RAID_ALERT_COLORS as readonly string[]).includes(b.buttonColor as string) ? (b.buttonColor as RaidAlertColor) : D.buttonColor,
    savedEmbedId: typeof b.savedEmbedId === "string" && b.savedEmbedId.length <= 40 && b.savedEmbedId ? b.savedEmbedId : null,
    cooldownSeconds: (RAID_ALERT_COOLDOWNS as readonly number[]).includes(b.cooldownSeconds as number) ? (b.cooldownSeconds as number) : D.cooldownSeconds,
    undo: typeof b.undo === "boolean" ? b.undo : D.undo,
    onMyWay: typeof b.onMyWay === "boolean" ? b.onMyWay : D.onMyWay,
    pressRoleId: snowflake(b.pressRoleId),
  };
}

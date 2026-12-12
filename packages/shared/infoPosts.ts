// Server info posts (Game Intel page): a post with headings and the words
// under them, like "Server:" / "US-0 04868". Staff with a picked role tap
// ✏️ Update in Discord and change only the words under each heading.

export interface InfoField {
  name: string; // the heading, like "Server:"
  value: string; // the words under it; several lines become a list
}

export interface InfoPostInput {
  channelId: string;
  title: string; // big heading above the post
  fields: InfoField[];
  color: string; // #rrggbb
  logoUrl: string; // small picture, top right
  bannerUrl: string; // big picture, bottom
  footer: string;
  editRoleIds: string[]; // who can tap Update (Manage Server always can)
}

// A Discord pop-up holds 5 boxes at most, so a post has 5 fields at most.
export const INFO_FIELDS_MAX = 5;
export const INFO_POSTS_MAX = 10;

export const INFO_POST_DEFAULTS: Omit<InfoPostInput, "channelId"> = {
  title: "Rob Run Current Server Info",
  fields: [
    { name: "Server:", value: "US-0 04868" },
    { name: "Clan Name:", value: "FUBAR" },
    { name: "Settlements:", value: "T1: Chuds - Fairfield #1\nT2: ULTRA - Rivertown #30\nT3: Titopolis - Highlands #8" },
  ],
  color: "#5865f2",
  logoUrl: "",
  bannerUrl: "",
  footer: "",
  editRoleIds: [],
};

const snowflake = (v: unknown) => (typeof v === "string" && /^\d{15,25}$/.test(v) ? v : null);
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r/g, "").trim().slice(0, max) : "");
const url = (v: unknown) => {
  const s = text(v, 1000);
  return /^https:\/\/\S+$/.test(s) ? s : "";
};
export const roleIdList = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map(snowflake).filter((x): x is string => !!x))].slice(0, 25);

/** Cleans what the dashboard sent. Returns an error sentence when it can't be posted. */
export function cleanInfoPost(b: Record<string, unknown>): InfoPostInput | string {
  const channelId = snowflake(b.channelId);
  if (!channelId) return "Pick a channel to post in.";
  const fields = (Array.isArray(b.fields) ? b.fields : [])
    .map((f) => (f && typeof f === "object" ? (f as Record<string, unknown>) : {}))
    .map((f) => ({ name: text(f.name, 45), value: text(f.value, 1000) }))
    .filter((f) => f.name)
    .slice(0, INFO_FIELDS_MAX);
  if (!fields.length) return "Add at least one field with a heading.";
  return {
    channelId,
    title: text(b.title, 200),
    fields,
    color: typeof b.color === "string" && /^#[0-9a-fA-F]{6}$/.test(b.color) ? b.color.toLowerCase() : INFO_POST_DEFAULTS.color,
    logoUrl: url(b.logoUrl),
    bannerUrl: url(b.bannerUrl),
    footer: text(b.footer, 200),
    editRoleIds: roleIdList(b.editRoleIds),
  };
}

/**
 * The words under a heading as Discord shows them. Several lines become a
 * list, and anything after "T1:" is bold: "• T1: **Chuds - Fairfield #1**".
 */
export function infoFieldValue(value: string): string {
  const lines = value.split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return "-";
  if (lines.length === 1) return lines[0].slice(0, 1024);
  return lines
    .map((l) => {
      const i = l.indexOf(":");
      return i > 0 && i < 20 && l.slice(i + 1).trim() && !l.includes("**") ? `• ${l.slice(0, i + 1)} **${l.slice(i + 1).trim()}**` : `• ${l}`;
    })
    .join("\n")
    .slice(0, 1024);
}

/** Short one-line fields sit side by side; lists get their own row. */
export const infoFieldInline = (value: string) => !value.includes("\n") && value.length <= 40;

/** May this member use Update? Manage Server always can; else one of the picked roles. */
export const canUpdatePost = (memberRoleIds: string[], manageServer: boolean, editRoleIds: string[]) => manageServer || editRoleIds.some((r) => memberRoleIds.includes(r));

/** "1d 2h 5m" typed in the pop-up as days, hours and minutes, in ms. Null when it doesn't add up. */
export function upForMs(days: string, hours: string, minutes: string): number | null {
  const n = (s: string) => (s.trim() === "" ? 0 : Number(s.trim()));
  const [d, h, m] = [n(days), n(hours), n(minutes)];
  if (![d, h, m].every((x) => Number.isInteger(x) && x >= 0) || d > 365 || h > 1000 || m > 100000) return null;
  return ((d * 24 + h) * 60 + m) * 60_000;
}

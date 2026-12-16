// Works out what a dashboard save changed, as plain lines for the log:
// each setting's old value → new value. Secrets are never shown.

const SKIP = new Set(["id", "guildId", "createdAt", "updatedAt", "messageId", "panelMessageId", "lastPostedAt", "lastSentAt", "order", "sortOrder", "version"]);
const SECRET = /token|secret|password|apikey|api_key|clientsecret|webhookurl|privatekey|signature/i;
const SNOWFLAKE = /^\d{15,21}$/;

// Pages whose web address doesn't match the name shown in the dashboard.
const PAGE_NAMES: Record<string, string> = {
  logging: "Moderation › Audit Log settings",
};

export function pageName(subPath: string) {
  const parts = subPath
    .split("/")
    .filter(Boolean)
    // ids (numbers, cuids, uuids) aren't page names
    .filter((p) => !/^\d+$/.test(p) && !/^c[a-z0-9]{20,}$/.test(p) && !/^[0-9a-f-]{32,36}$/i.test(p) && p.length < 40)
    .map((p) => p.replace(/-/g, " "));
  if (!parts.length) return "Server settings";
  if (parts.length === 1 && PAGE_NAMES[parts[0]]) return PAGE_NAMES[parts[0]];
  return parts.map((p, i) => (i === 0 ? p[0].toUpperCase() + p.slice(1) : p)).join(" › ");
}

export function fieldLabel(key: string) {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
  return words[0].toUpperCase() + words.slice(1);
}

function idMention(key: string, id: string) {
  if (/channel|category|parent/i.test(key)) return `<#${id}>`;
  if (/role/i.test(key)) return `<@&${id}>`;
  if (/user|member|owner|moderator/i.test(key)) return `<@${id}>`;
  return id;
}

export function showValue(key: string, v: unknown): string {
  if (SECRET.test(key)) return "(hidden)";
  if (v === undefined || v === null || v === "") return "none";
  if (typeof v === "string" && (v.startsWith("data:") || v.length > 2000)) return "(a file or long text)";
  if (typeof v === "boolean") return v ? "on" : "off";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") {
    if (SNOWFLAKE.test(v)) return idMention(key, v);
    if (/color/i.test(key) && /^#?[0-9a-f]{6}$/i.test(v)) return v.startsWith("#") ? v : `#${v}`;
    return v.length > 150 ? `${v.slice(0, 149)}…` : v;
  }
  if (Array.isArray(v)) {
    if (!v.length) return "none";
    if (v.every((x) => typeof x === "string" && SNOWFLAKE.test(x))) return v.slice(0, 10).map((x) => idMention(key, x as string)).join(", ") + (v.length > 10 ? ` +${v.length - 10} more` : "");
    if (v.every((x) => typeof x !== "object")) return v.slice(0, 10).join(", ") + (v.length > 10 ? ` +${v.length - 10} more` : "");
    return `${v.length} item${v.length === 1 ? "" : "s"}`;
  }
  const json = JSON.stringify(v);
  return json.length > 150 ? `${json.slice(0, 149)}…` : json;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

const isPlain = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

// Friendlier names for settings that hold one value per kind of thing.
const SUB_LABELS: Record<string, Record<string, string>> = {
  logChannels: { messages: "Messages", members: "Members", mod: "Moderation", roles: "Roles", channels: "Channels", voice: "Voice", server: "Server", commands: "Commands", dashboard: "Dashboard" },
};

// A setting that is itself a group of settings: one line per part that changed.
function nestedLines(key: string, was: Record<string, unknown>, now: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const sub of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (same(was[sub], now[sub])) continue;
    const name = SUB_LABELS[key]?.[sub] ?? fieldLabel(sub);
    const show = (v: unknown) => (isPlain(v) ? "set" : showValue(key, v));
    out.push(`**${fieldLabel(key)} › ${name}:** ${show(was[sub])} → ${show(now[sub])}`);
  }
  return out;
}

// before/after: the saved thing as the dashboard reads it, when there is one.
// sent: what the dashboard sent. Without a before, the sent values are listed.
export function diffLines(before: unknown, after: unknown, sent: unknown, max = 25): string[] {
  const obj = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null);
  const b = obj(before);
  const a = obj(after) ?? obj(sent);
  const lines: string[] = [];
  if (b && a) {
    for (const key of Object.keys(a)) {
      if (SKIP.has(key) || same(b[key], a[key])) continue;
      if ((isPlain(b[key]) || b[key] == null) && isPlain(a[key])) {
        lines.push(...nestedLines(key, isPlain(b[key]) ? b[key] : {}, a[key]));
        continue;
      }
      if (Array.isArray(a[key]) && Array.isArray(b[key]) && (a[key] as unknown[]).some((x) => typeof x === "object")) {
        const was = (b[key] as unknown[]).length;
        const now = (a[key] as unknown[]).length;
        lines.push(`**${fieldLabel(key)}:** ${was === now ? `${now} items, edited` : `${was} → ${now} items`}`);
        continue;
      }
      lines.push(`**${fieldLabel(key)}:** ${showValue(key, b[key])} → ${showValue(key, a[key])}`);
    }
  } else {
    const s = obj(sent);
    if (s)
      for (const key of Object.keys(s)) {
        if (SKIP.has(key)) continue;
        if (isPlain(s[key])) lines.push(...nestedLines(key, {}, s[key]));
        else lines.push(`**${fieldLabel(key)}:** ${showValue(key, s[key])}`);
      }
  }
  if (lines.length > max) return [...lines.slice(0, max), `…and ${lines.length - max} more`];
  return lines;
}

export function thingName(...xs: unknown[]): string | null {
  for (const x of xs) {
    if (x && typeof x === "object" && !Array.isArray(x)) {
      const o = x as Record<string, unknown>;
      const n = o.name ?? o.title ?? o.label ?? o.trigger ?? o.command;
      if (typeof n === "string" && n.trim()) return n.trim().slice(0, 80);
    }
  }
  return null;
}

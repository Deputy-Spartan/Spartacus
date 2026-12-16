import { PermissionsBitField } from "discord.js";

// Turns Discord audit log changes into short, plain lines for the log
// channel: what each setting was and what it is now.

export interface AuditChange {
  key: string;
  old?: unknown;
  new?: unknown;
}

// "ManageRoles" → "Manage Roles"
export function permName(flag: string) {
  return flag.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").replace(/^Use VAD$/, "Use Voice Activity");
}

function toBits(v: unknown): bigint {
  try {
    return BigInt((v as string | number | undefined) ?? 0);
  } catch {
    return 0n;
  }
}

export function permList(bits: bigint): string[] {
  if (!bits) return [];
  return new PermissionsBitField(bits).toArray().map(permName);
}

// Which permissions were turned on and off between two bitfields.
export function permDiff(oldV: unknown, newV: unknown) {
  const o = toBits(oldV);
  const n = toBits(newV);
  return { on: permList(n & ~o), off: permList(o & ~n) };
}

// A channel permission rule (overwrite) before and after: what became
// allowed, what became denied, and what went back to "not set".
export function overwriteDiff(oldAllow: unknown, oldDeny: unknown, newAllow: unknown, newDeny: unknown) {
  const oa = toBits(oldAllow);
  const od = toBits(oldDeny);
  const na = toBits(newAllow);
  const nd = toBits(newDeny);
  return {
    allowed: permList(na & ~oa),
    denied: permList(nd & ~od),
    reset: permList((oa | od) & ~(na | nd)),
  };
}

const LABELS: Record<string, string> = {
  name: "Name",
  nick: "Nickname",
  topic: "Topic",
  color: "Color",
  colors: "Color",
  hoist: "Shown separately in member list",
  mentionable: "Anyone can @mention it",
  nsfw: "Age-restricted",
  rate_limit_per_user: "Slowmode",
  default_auto_archive_duration: "Threads hide after",
  auto_archive_duration: "Hides after",
  bitrate: "Bitrate",
  user_limit: "User limit",
  rtc_region: "Voice region",
  video_quality_mode: "Video quality",
  parent_id: "Category",
  position: "Position",
  type: "Type",
  afk_channel_id: "AFK channel",
  afk_timeout: "AFK after",
  system_channel_id: "System messages channel",
  rules_channel_id: "Rules channel",
  public_updates_channel_id: "Community updates channel",
  safety_alerts_channel_id: "Safety alerts channel",
  widget_channel_id: "Widget channel",
  widget_enabled: "Server widget",
  verification_level: "Verification level",
  explicit_content_filter: "Explicit media filter",
  default_message_notifications: "Default notifications",
  mfa_level: "2FA for moderators",
  icon_hash: "Icon",
  splash_hash: "Invite background",
  discovery_splash_hash: "Discovery background",
  banner_hash: "Banner",
  avatar_hash: "Avatar",
  owner_id: "Owner",
  vanity_url_code: "Vanity link",
  description: "Description",
  preferred_locale: "Language",
  premium_progress_bar_enabled: "Boost progress bar",
  code: "Code",
  channel_id: "Channel",
  inviter_id: "Created by",
  max_uses: "Max uses",
  uses: "Uses",
  max_age: "Expires after",
  temporary: "Temporary membership",
  deaf: "Server deafened",
  mute: "Server muted",
  communication_disabled_until: "Timed out until",
  archived: "Archived",
  locked: "Locked",
  invitable: "Members can invite others",
  applied_tags: "Tags",
  flags: "Flags",
  tags: "Related emoji",
  format_type: "Format",
  available: "Available",
  emoji_name: "Emoji",
  emoji_id: "Emoji",
  volume: "Volume",
  sound_id: "Sound",
  status: "Status",
  entity_type: "Where",
  location: "Location",
  scheduled_start_time: "Starts",
  scheduled_end_time: "Ends",
  privacy_level: "Privacy",
  image_hash: "Cover image",
  enabled: "On",
  event_type: "Runs on",
  trigger_type: "Trigger",
  trigger_metadata: "Rule settings",
  actions: "Actions",
  exempt_roles: "Skipped roles",
  exempt_channels: "Skipped channels",
  expire_behavior: "When it expires",
  expire_grace_period: "Grace period",
  enable_emoticons: "Emoticons",
  prune_delete_days: "Inactive for",
  permissions: "Permissions",
  allow: "Allowed",
  deny: "Denied",
  id: "ID",
  guild_id: "Server",
  user_id: "Member",
  application_id: "App",
  account: "Account",
  scopes: "Permissions it asked for",
};

const CHANNEL_KEYS = new Set(["parent_id", "afk_channel_id", "system_channel_id", "rules_channel_id", "public_updates_channel_id", "safety_alerts_channel_id", "widget_channel_id", "channel_id"]);
const USER_KEYS = new Set(["owner_id", "inviter_id", "user_id"]);
const SECONDS_KEYS = new Set(["rate_limit_per_user", "afk_timeout", "max_age"]);
const MINUTES_KEYS = new Set(["auto_archive_duration", "default_auto_archive_duration"]);
const IMAGE_KEYS = new Set(["icon_hash", "splash_hash", "discovery_splash_hash", "banner_hash", "avatar_hash", "image_hash"]);

const VERIFICATION = ["None", "Low", "Medium", "High", "Highest"];
const CONTENT_FILTER = ["Off", "Members without roles", "Everyone"];
const NOTIFY = ["All messages", "Only @mentions"];
const CHANNEL_TYPES: Record<number, string> = { 0: "Text", 2: "Voice", 4: "Category", 5: "Announcement", 10: "Thread", 11: "Thread", 12: "Private thread", 13: "Stage", 15: "Forum", 16: "Media" };

function duration(seconds: number) {
  if (!seconds) return "off";
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86400)} days`;
}

function cut(t: string, max = 200) {
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function formatValue(key: string, v: unknown): string {
  if (v === undefined || v === null || v === "") return "none";
  if (typeof v === "boolean") return v ? "on" : "off";
  if (key === "color" && typeof v === "number") return v ? `#${v.toString(16).padStart(6, "0")}` : "default";
  if (key === "colors" && typeof v === "object") {
    const p = (v as { primary_color?: number }).primary_color;
    return p ? `#${p.toString(16).padStart(6, "0")}` : "default";
  }
  if (CHANNEL_KEYS.has(key)) return `<#${v}>`;
  if (USER_KEYS.has(key)) return `<@${v}>`;
  if (SECONDS_KEYS.has(key) && typeof v === "number") return key === "max_age" && v === 0 ? "never" : duration(v);
  if (MINUTES_KEYS.has(key) && typeof v === "number") return duration(v * 60);
  if (key === "bitrate" && typeof v === "number") return `${Math.round(v / 1000)} kbps`;
  if (key === "user_limit" || key === "max_uses") return v === 0 ? "no limit" : String(v);
  if (key === "verification_level" && typeof v === "number") return VERIFICATION[v] ?? String(v);
  if (key === "explicit_content_filter" && typeof v === "number") return CONTENT_FILTER[v] ?? String(v);
  if (key === "default_message_notifications" && typeof v === "number") return NOTIFY[v] ?? String(v);
  if (key === "type" && typeof v === "number") return CHANNEL_TYPES[v] ?? String(v);
  if (key === "communication_disabled_until" && typeof v === "string") {
    const t = Math.floor(new Date(v).getTime() / 1000);
    return Number.isFinite(t) ? `<t:${t}:f> (<t:${t}:R>)` : v;
  }
  if ((key === "scheduled_start_time" || key === "scheduled_end_time") && typeof v === "string") {
    const t = Math.floor(new Date(v).getTime() / 1000);
    return Number.isFinite(t) ? `<t:${t}:f>` : v;
  }
  if (IMAGE_KEYS.has(key)) return "set";
  if (key === "exempt_roles" && Array.isArray(v)) return v.length ? v.map((id) => `<@&${id}>`).join(", ") : "none";
  if (key === "exempt_channels" && Array.isArray(v)) return v.length ? v.map((id) => `<#${id}>`).join(", ") : "none";
  if (key === "trigger_metadata" && typeof v === "object") {
    const m = v as { keyword_filter?: string[]; regex_patterns?: string[]; allow_list?: string[]; mention_total_limit?: number };
    const bits = [
      m.keyword_filter?.length ? `words: ${m.keyword_filter.slice(0, 15).join(", ")}${m.keyword_filter.length > 15 ? ` +${m.keyword_filter.length - 15} more` : ""}` : null,
      m.regex_patterns?.length ? `${m.regex_patterns.length} patterns` : null,
      m.allow_list?.length ? `allowed: ${m.allow_list.slice(0, 10).join(", ")}` : null,
      m.mention_total_limit ? `mention limit ${m.mention_total_limit}` : null,
    ].filter(Boolean);
    return bits.length ? bits.join("; ") : "none";
  }
  if (typeof v === "string") return cut(v);
  if (typeof v === "number") return String(v);
  if (Array.isArray(v)) return v.length ? cut(v.map((x) => (typeof x === "object" ? (x as { name?: string }).name ?? JSON.stringify(x) : String(x))).join(", ")) : "none";
  return cut(JSON.stringify(v));
}

export function label(key: string) {
  return LABELS[key] ?? key.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

// One line per changed setting. Permissions get their own turned on / off
// lines; images just say they changed; member role changes list the roles.
export function describeChanges(changes: AuditChange[], opts: { created?: boolean; deleted?: boolean; guildId?: string } = {}): string[] {
  const out: string[] = [];
  for (const c of changes) {
    if (c.key === "permissions") {
      if (opts.created) {
        const list = permList(toBits(c.new));
        out.push(`**Permissions:** ${list.length ? list.join(", ") : "none"}`);
      } else if (opts.deleted) {
        const list = permList(toBits(c.old));
        out.push(`**Permissions it had:** ${list.length ? list.join(", ") : "none"}`);
      } else {
        const d = permDiff(c.old, c.new);
        if (d.on.length) out.push(`**Turned on:** ${d.on.map((p) => `+ ${p}`).join(", ")}`);
        if (d.off.length) out.push(`**Turned off:** ${d.off.map((p) => `- ${p}`).join(", ")}`);
      }
      continue;
    }
    if (c.key === "$add" || c.key === "$remove") {
      const roles = (Array.isArray(c.new) ? c.new : []) as { id: string; name?: string }[];
      if (roles.length) out.push(`**${c.key === "$add" ? "Given" : "Taken"}:** ${roles.map((r) => `${c.key === "$add" ? "+" : "-"} <@&${r.id}>`).join(", ")}`);
      continue;
    }
    if (c.key === "permission_overwrites") {
      const list = (Array.isArray(opts.deleted ? c.old : c.new) ? (opts.deleted ? c.old : c.new) : []) as { id: string; type: number; allow: string; deny: string }[];
      for (const o of list) {
        const who = o.type === 0 ? (o.id === opts.guildId ? "@everyone" : `<@&${o.id}>`) : `<@${o.id}>`;
        const a = permList(toBits(o.allow));
        const d = permList(toBits(o.deny));
        if (!a.length && !d.length) continue;
        out.push(`**For ${who}:** ${[a.length ? `allowed ${a.join(", ")}` : "", d.length ? `denied ${d.join(", ")}` : ""].filter(Boolean).join("; ")}`);
      }
      continue;
    }
    if (c.key === "id" || c.key === "guild_id" || c.key === "application_id" || c.key === "flags" || c.key === "unicode_emoji") continue;
    if (IMAGE_KEYS.has(c.key)) {
      out.push(`**${label(c.key)}:** ${c.old && c.new ? "changed" : c.new ? "added" : "removed"}`);
      continue;
    }
    if (opts.created) out.push(`**${label(c.key)}:** ${formatValue(c.key, c.new)}`);
    else if (opts.deleted) out.push(`**${label(c.key)}:** ${formatValue(c.key, c.old)}`);
    else out.push(`**${label(c.key)}:** ${formatValue(c.key, c.old)} → ${formatValue(c.key, c.new)}`);
  }
  return out;
}

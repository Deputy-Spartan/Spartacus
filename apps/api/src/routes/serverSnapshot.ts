import { Router } from "express";
import fetch from "node-fetch";
import { Prisma, prisma } from "@spartacus/db";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";

// "Server snapshot": one plain-text read-out of the whole server — roles,
// categories, channels, who can see/post where, when each channel was last
// used, and which Spartacus settings point at each channel or role. Made to
// be copied or downloaded and handed to someone helping tidy the server.
// Read-only: nothing here changes Discord or the database.

const router = Router();
const API = "https://discord.com/api/v10";
const auth = () => ({ Authorization: `Bot ${process.env.DISCORD_TOKEN}` });

interface Overwrite { id: string; type: number; allow: string; deny: string }
interface RawChannel {
  id: string; name: string; type: number; parent_id: string | null; position: number;
  topic?: string | null; nsfw?: boolean; rate_limit_per_user?: number; last_message_id?: string | null;
  permission_overwrites?: Overwrite[]; user_limit?: number; bitrate?: number;
}
interface RawRole {
  id: string; name: string; color: number; position: number; hoist: boolean; mentionable: boolean;
  managed: boolean; permissions: string; tags?: { bot_id?: string; premium_subscriber?: null; integration_id?: string };
}
interface RawGuild {
  id: string; name: string; owner_id: string; verification_level: number; explicit_content_filter: number;
  features: string[]; system_channel_id: string | null; rules_channel_id: string | null; afk_channel_id: string | null;
  afk_timeout: number; public_updates_channel_id: string | null; premium_tier: number; premium_subscription_count?: number;
  approximate_member_count?: number; approximate_presence_count?: number; emojis?: unknown[]; stickers?: unknown[];
  default_message_notifications: number; mfa_level: number;
}

async function get<T>(path: string): Promise<T | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${API}${path}`, { headers: auth() });
    if (res.status === 429) {
      const body = (await res.json().catch(() => ({}))) as { retry_after?: number };
      await new Promise((r) => setTimeout(r, Math.ceil((body.retry_after ?? 1) * 1000) + 100));
      continue;
    }
    if (!res.ok) return null;
    return (await res.json()) as T;
  }
  return null;
}

const TYPE: Record<number, string> = { 0: "text", 2: "voice", 4: "category", 5: "announcement", 13: "stage", 15: "forum", 16: "media" };
const VERIFY = ["none", "low (verified email)", "medium (5 min on Discord)", "high (10 min in server)", "highest (phone)"];
const FILTER = ["off", "members without roles", "everyone"];

// Channel permissions worth showing, in reading order.
const CH_PERMS: Array<[bigint, string]> = [
  [1n << 10n, "View"], [1n << 11n, "Send"], [1n << 38n, "SendInThreads"], [1n << 35n, "MakeThreads"],
  [1n << 16n, "ReadHistory"], [1n << 6n, "React"], [1n << 15n, "Files"], [1n << 14n, "Links"],
  [1n << 17n, "@everyone-ping"], [1n << 13n, "ManageMessages"], [1n << 4n, "ManageChannel"], [1n << 28n, "ManagePerms"],
  [1n << 20n, "Connect"], [1n << 21n, "Speak"], [1n << 9n, "Stream"], [1n << 22n, "Mute"], [1n << 24n, "MoveMembers"],
  [1n << 31n, "UseCommands"], [1n << 0n, "Invite"],
];
// Server-wide role powers worth flagging.
const ROLE_PERMS: Array<[bigint, string]> = [
  [1n << 3n, "ADMINISTRATOR"], [1n << 5n, "ManageServer"], [1n << 28n, "ManageRoles"], [1n << 4n, "ManageChannels"],
  [1n << 2n, "Ban"], [1n << 1n, "Kick"], [1n << 40n, "Timeout"], [1n << 13n, "ManageMessages"], [1n << 17n, "@everyone-ping"],
  [1n << 29n, "ManageWebhooks"], [1n << 30n, "ManageEmojis"], [1n << 7n, "ViewAuditLog"], [1n << 27n, "ManageNicknames"],
  [1n << 33n, "ManageEvents"], [1n << 24n, "MoveMembers"], [1n << 22n, "MuteMembers"],
];

function names(bits: string, list: Array<[bigint, string]>): string[] {
  const b = BigInt(bits || "0");
  return list.filter(([bit]) => (b & bit) !== 0n).map(([, n]) => n);
}

function snowflakeTime(id: string): number {
  return Number((BigInt(id) >> 22n) + 1420070400000n);
}

function ago(ms: number): string {
  const d = Math.floor((Date.now() - ms) / 86_400_000);
  if (d <= 0) return "today";
  if (d === 1) return "1 day ago";
  if (d < 60) return `${d} days ago`;
  const m = Math.round(d / 30);
  return m < 24 ? `${m} months ago` : `${Math.round(d / 365)} years ago`;
}

function readable(model: string): string {
  return model.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

// Every table that holds settings for a server, searched for channel and role
// ids. Logs and history tables are skipped: they mention ids in passing, not
// as settings.
const SKIP_MODEL = /(Log|Logs|History|Snapshot|Backup|Entry|Entries|Message|Messages|Stat|Stats|Sample|Event[A-Z]?Rsvp|Rsvp|Vote|Votes|Answer|Answers|Session|Sessions|Infraction|Case|Cases|Transaction|Transactions|Usage|Audit)$/;

async function spartacusUses(guildId: string, ids: Set<string>): Promise<Map<string, Set<string>>> {
  const uses = new Map<string, Set<string>>();
  const models = Prisma.dmmf.datamodel.models.filter(
    (m) => (m.name === "Guild" || m.fields.some((f) => f.name === "guildId" && f.kind === "scalar")) && !SKIP_MODEL.test(m.name)
  );
  const client = prisma as unknown as Record<string, { findMany: (a: object) => Promise<unknown[]> }>;
  for (let i = 0; i < models.length; i += 8) {
    await Promise.all(
      models.slice(i, i + 8).map(async (m) => {
        const key = m.name.charAt(0).toLowerCase() + m.name.slice(1);
        const where = m.name === "Guild" ? { id: guildId } : { guildId };
        const rows = await client[key]?.findMany({ where, take: 300 }).catch(() => [] as unknown[]);
        if (!rows?.length) return;
        const text = JSON.stringify(rows, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
        for (const id of text.match(/\d{17,20}/g) ?? []) {
          if (id === guildId || !ids.has(id)) continue;
          if (!uses.has(id)) uses.set(id, new Set());
          uses.get(id)!.add(readable(m.name));
        }
      })
    );
  }
  return uses;
}

router.get("/guilds/:guildId/snapshot", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const [guild, channels, roles, threads] = await Promise.all([
    get<RawGuild>(`/guilds/${guildId}?with_counts=true`),
    get<RawChannel[]>(`/guilds/${guildId}/channels`),
    get<RawRole[]>(`/guilds/${guildId}/roles`),
    get<{ threads: Array<{ parent_id: string }> }>(`/guilds/${guildId}/threads/active`),
  ]);
  if (!guild || !channels || !roles) return res.status(502).json({ error: "Couldn't read the server from Discord. Is Spartacus still in it?" });

  // Members per role (needs the Server Members intent; skipped if Discord says no).
  const roleCount = new Map<string, number>();
  let membersRead = 0;
  let membersOk = true;
  let botCount = 0;
  let noRole = 0;
  let after = "0";
  for (let page = 0; page < 25; page++) {
    const batch = await get<Array<{ roles: string[]; user?: { id: string; bot?: boolean } }>>(`/guilds/${guildId}/members?limit=1000&after=${after}`);
    if (!batch) { membersOk = page > 0; break; }
    for (const m of batch) {
      membersRead++;
      if (m.user?.bot) botCount++;
      if (!m.roles.length) noRole++;
      for (const r of m.roles) roleCount.set(r, (roleCount.get(r) ?? 0) + 1);
    }
    if (batch.length < 1000) break;
    after = batch[batch.length - 1]?.user?.id ?? after;
  }

  const roleById = new Map(roles.map((r) => [r.id, r]));
  const chById = new Map(channels.map((c) => [c.id, c]));
  const allIds = new Set<string>([...roles.map((r) => r.id), ...channels.map((c) => c.id)]);
  const uses = await spartacusUses(guildId, allIds).catch(() => new Map<string, Set<string>>());
  const threadCount = new Map<string, number>();
  for (const t of threads?.threads ?? []) threadCount.set(t.parent_id, (threadCount.get(t.parent_id) ?? 0) + 1);

  const roleName = (id: string) => (id === guildId ? "@everyone" : `@${roleById.get(id)?.name ?? `deleted-role ${id}`}`);
  const chName = (id: string | null) => (id ? `#${chById.get(id)?.name ?? `deleted ${id}`}` : "none");
  const usedBy = (id: string) => {
    const u = uses.get(id);
    return u?.size ? ` · Spartacus: ${[...u].sort().join(", ")}` : "";
  };
  const owText = (ows: Overwrite[] | undefined) =>
    (ows ?? [])
      .map((o) => {
        const who = o.type === 0 ? roleName(o.id) : `member ${o.id}`;
        const a = names(o.allow, CH_PERMS).map((n) => `+${n}`);
        const d = names(o.deny, CH_PERMS).map((n) => `-${n}`);
        return a.length || d.length ? `${who} ${[...a, ...d].join(" ")}` : "";
      })
      .filter(Boolean)
      .join("; ");
  const sameOws = (a: Overwrite[] = [], b: Overwrite[] = []) => {
    const k = (l: Overwrite[]) => l.map((o) => `${o.id}:${o.allow}:${o.deny}`).sort().join("|");
    return k(a) === k(b);
  };
  const isPrivate = (c: RawChannel) => {
    const ev = c.permission_overwrites?.find((o) => o.id === guildId);
    return !!ev && (BigInt(ev.deny) & (1n << 10n)) !== 0n;
  };

  const L: string[] = [];
  const now = new Date();
  L.push(`SERVER SNAPSHOT — ${guild.name}`);
  L.push(`Taken ${now.toISOString().slice(0, 16).replace("T", " ")} UTC · read-only, nothing was changed`);
  L.push("");
  L.push("== SERVER ==");
  L.push(`Members: ${guild.approximate_member_count ?? "?"} (${guild.approximate_presence_count ?? "?"} online)${membersOk ? ` · bots: ${botCount} · members with no role: ${noRole}` : ""}`);
  L.push(`Boost level ${guild.premium_tier} (${guild.premium_subscription_count ?? 0} boosts) · emojis ${guild.emojis?.length ?? 0} · stickers ${guild.stickers?.length ?? 0}`);
  L.push(`Verification: ${VERIFY[guild.verification_level] ?? guild.verification_level} · media filter: ${FILTER[guild.explicit_content_filter] ?? "?"} · default notifications: ${guild.default_message_notifications === 0 ? "all messages" : "mentions only"} · mod 2FA: ${guild.mfa_level ? "on" : "off"}`);
  L.push(`Rules channel: ${chName(guild.rules_channel_id)} · system messages: ${chName(guild.system_channel_id)} · community updates: ${chName(guild.public_updates_channel_id)} · AFK: ${chName(guild.afk_channel_id)} after ${Math.round(guild.afk_timeout / 60)} min`);
  L.push(`Features: ${guild.features.length ? guild.features.join(", ").toLowerCase() : "none"}`);
  L.push(`Totals: ${roles.length - 1} roles · ${channels.filter((c) => c.type === 4).length} categories · ${channels.filter((c) => c.type !== 4).length} channels · ${threads?.threads.length ?? 0} open threads/posts`);
  if (!membersOk) L.push("(Member counts per role weren't available: Discord didn't allow reading the member list.)");

  L.push("");
  L.push("== ROLES (top of the list first) ==");
  const sortedRoles = [...roles].sort((a, b) => b.position - a.position);
  for (const r of sortedRoles) {
    const bits: string[] = [];
    if (membersOk) bits.push(`${r.id === guildId ? membersRead : roleCount.get(r.id) ?? 0} members`);
    if (r.color) bits.push(`#${r.color.toString(16).padStart(6, "0")}`);
    if (r.hoist) bits.push("shown separately");
    if (r.mentionable) bits.push("anyone can @ it");
    if (r.managed) bits.push(r.tags?.bot_id ? "bot's own role" : r.tags && "premium_subscriber" in r.tags ? "booster role" : "linked/integration role");
    const p = names(r.permissions, ROLE_PERMS);
    if (p.length) bits.push(`powers: ${p.includes("ADMINISTRATOR") ? "ADMINISTRATOR (everything)" : p.join(", ")}`);
    L.push(`${r.id === guildId ? "@everyone" : `@${r.name}`} — ${bits.join(" · ") || "no extras"}${usedBy(r.id)}`);
  }

  const lastUsed = (c: RawChannel) => (c.last_message_id ? snowflakeTime(c.last_message_id) : 0);
  const line = (c: RawChannel, parent?: RawChannel) => {
    const bits = [TYPE[c.type] ?? `type ${c.type}`];
    if (isPrivate(c)) bits.push("PRIVATE");
    if ([0, 5, 15, 16, 2].includes(c.type)) {
      const t = lastUsed(c);
      bits.push(c.type === 15 || c.type === 16 ? `newest post ${t ? ago(t) : "never"}` : `last message ${t ? ago(t) : "never"}`);
    }
    if (threadCount.get(c.id)) bits.push(`${threadCount.get(c.id)} open posts/threads`);
    if (c.rate_limit_per_user) bits.push(`slowmode ${c.rate_limit_per_user}s`);
    if (c.nsfw) bits.push("age-restricted");
    if (c.user_limit) bits.push(`limit ${c.user_limit}`);
    let perms: string;
    if (parent && sameOws(c.permission_overwrites, parent.permission_overwrites)) perms = "perms: same as category";
    else {
      const t = owText(c.permission_overwrites);
      perms = parent ? `perms: OWN (not synced) ${t || "none"}` : `perms: ${t || "none"}`;
    }
    const topic = c.topic ? ` · topic: "${c.topic.replace(/\s+/g, " ").slice(0, 140)}"` : "";
    const sym = c.type === 2 || c.type === 13 ? "🔊" : "#";
    return `${sym}${c.name} — ${bits.join(" · ")} · ${perms}${topic}${usedBy(c.id)}`;
  };

  L.push("");
  L.push("== CHANNELS (in Discord's order) ==");
  const byPos = (a: RawChannel, b: RawChannel) => (a.position - b.position) || (BigInt(a.id) < BigInt(b.id) ? -1 : 1);
  const voiceLast = (a: RawChannel, b: RawChannel) => {
    const v = (c: RawChannel) => (c.type === 2 || c.type === 13 ? 1 : 0);
    return v(a) - v(b) || byPos(a, b);
  };
  const loose = channels.filter((c) => c.type !== 4 && !c.parent_id).sort(voiceLast);
  if (loose.length) {
    L.push("[no category]");
    for (const c of loose) L.push(`  ${line(c)}`);
  }
  const cats = channels.filter((c) => c.type === 4).sort(byPos);
  for (const cat of cats) {
    const kids = channels.filter((c) => c.parent_id === cat.id).sort(voiceLast);
    L.push("");
    L.push(`[CATEGORY] ${cat.name} — ${kids.length} channels${isPrivate(cat) ? " · PRIVATE" : ""} · perms: ${owText(cat.permission_overwrites) || "none"}${usedBy(cat.id)}`);
    for (const c of kids) L.push(`  ${line(c, cat)}`);
  }

  // Things that usually want tidying, worked out from the above.
  const flags: string[] = [];
  const DAY = 86_400_000;
  for (const cat of cats) if (!channels.some((c) => c.parent_id === cat.id)) flags.push(`Empty category: ${cat.name}`);
  for (const c of channels) {
    if (![0, 5, 15, 16].includes(c.type)) continue;
    const t = lastUsed(c);
    if (!t) flags.push(`Never used: #${c.name}${usedBy(c.id)}`);
    else if (Date.now() - t > 60 * DAY) flags.push(`Quiet for ${ago(t).replace(" ago", "")}: #${c.name}${usedBy(c.id)}`);
  }
  const dupes = new Map<string, number>();
  for (const c of channels) dupes.set(c.name.toLowerCase(), (dupes.get(c.name.toLowerCase()) ?? 0) + 1);
  for (const [n, k] of dupes) if (k > 1) flags.push(`Same name used ${k} times: ${n}`);
  const roleDupes = new Map<string, number>();
  for (const r of roles) roleDupes.set(r.name.toLowerCase(), (roleDupes.get(r.name.toLowerCase()) ?? 0) + 1);
  for (const [n, k] of roleDupes) if (k > 1) flags.push(`Role name used ${k} times: @${n}`);
  if (membersOk) for (const r of roles) if (r.id !== guildId && !r.managed && !roleCount.get(r.id)) flags.push(`Nobody has role: @${r.name}${usedBy(r.id)}`);
  for (const r of roles) if (r.id !== guildId && !r.managed && (BigInt(r.permissions) & 8n) !== 0n) flags.push(`Has ADMINISTRATOR: @${r.name}${membersOk ? ` (${roleCount.get(r.id) ?? 0} members)` : ""}`);
  const ev = roleById.get(guildId);
  if (ev) {
    const risky = names(ev.permissions, ROLE_PERMS);
    if (risky.length) flags.push(`@everyone has server powers: ${risky.join(", ")}`);
  }
  for (const cat of cats)
    for (const c of channels.filter((x) => x.parent_id === cat.id))
      if (!sameOws(c.permission_overwrites, cat.permission_overwrites)) flags.push(`Not synced with its category: #${c.name} (in ${cat.name})`);

  L.push("");
  L.push("== WORTH A LOOK ==");
  if (!flags.length) L.push("Nothing stood out.");
  for (const f of flags) L.push(`- ${f}`);

  res.json({ text: L.join("\n"), name: guild.name, takenAt: now.toISOString() });
});

export default router;

import fetch from "node-fetch";
import { Prisma, prisma } from "@spartacus/db";

// The Outpost Gaming clean-up the owner picked from the snapshot review
// (Dec 2026). It finds every channel and role by name, so it is only offered
// for that server: on another server the same names could mean something else.
// Every step checks what is already done, so it can be run again safely.

export const CLEANUP_GUILDS = new Set(["1298990505689878610"]);

const API = "https://discord.com/api/v10";
const REASON = "Server clean-up from the Spartacus dashboard";

interface Ow { id: string; type: number; allow: string; deny: string }
interface Ch { id: string; name: string; type: number; parent_id: string | null; position: number; permission_overwrites?: Ow[] }
interface Role { id: string; name: string; position: number; managed: boolean }
interface Member { user: { id: string; bot?: boolean }; roles: string[] }

async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bot ${process.env.DISCORD_TOKEN}`,
        "X-Audit-Log-Reason": encodeURIComponent(REASON),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (res.status === 429) {
      const j = (await res.json().catch(() => ({}))) as { retry_after?: number };
      await new Promise((r) => setTimeout(r, Math.ceil((j.retry_after ?? 1) * 1000) + 150));
      continue;
    }
    if (res.status === 204) return { ok: true, status: 204, data: null };
    const text = await res.text();
    let data: T | null = null;
    try { data = text ? (JSON.parse(text) as T) : null; } catch { /* not json */ }
    if (!res.ok) {
      const msg = (data as { message?: string } | null)?.message ?? text.slice(0, 200);
      return { ok: false, status: res.status, data: null, error: `${res.status} ${msg}` };
    }
    return { ok: true, status: res.status, data };
  }
  return { ok: false, status: 429, data: null, error: "Discord kept saying slow down" };
}

const n = (s: string) => s.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");

const VIEW = 1n << 10n, SEND = 1n << 11n, SEND_THREADS = 1n << 38n, MAKE_THREADS = 1n << 35n, READ = 1n << 16n, REACT = 1n << 6n;

// ---- state ----
interface State {
  guildId: string;
  channels: Ch[];
  roles: Role[];
  members: Member[];
  botTop: number;
}

async function load(guildId: string): Promise<State | string> {
  const [ch, ro, me] = await Promise.all([
    call<Ch[]>("GET", `/guilds/${guildId}/channels`),
    call<Role[]>("GET", `/guilds/${guildId}/roles`),
    call<{ id: string }>("GET", `/users/@me`),
  ]);
  if (!ch.data || !ro.data || !me.data) return "Couldn't read the server from Discord.";
  const members: Member[] = [];
  let after = "0";
  for (let page = 0; page < 25; page++) {
    const b = await call<Member[]>("GET", `/guilds/${guildId}/members?limit=1000&after=${after}`);
    if (!b.data) break;
    members.push(...b.data);
    if (b.data.length < 1000) break;
    after = b.data[b.data.length - 1].user.id;
  }
  const bot = members.find((m) => m.user.id === me.data!.id) ?? (await call<Member>("GET", `/guilds/${guildId}/members/${me.data.id}`)).data;
  const botTop = Math.max(0, ...(bot?.roles ?? []).map((id) => ro.data!.find((r) => r.id === id)?.position ?? 0));
  return { guildId, channels: ch.data, roles: ro.data, members, botTop };
}

const cats = (s: State) => s.channels.filter((c) => c.type === 4);
const kids = (s: State, catId?: string) => (catId ? s.channels.filter((c) => c.parent_id === catId && c.type !== 4) : []);
const cat = (s: State, key: string) => cats(s).find((c) => n(c.name) === key);
const catOf = (s: State, chKey: string) => {
  const c = s.channels.find((x) => x.type !== 4 && n(x.name) === chKey);
  return c?.parent_id ? s.channels.find((x) => x.id === c.parent_id) : undefined;
};
const chIn = (s: State, key: string, parentId?: string) => s.channels.find((c) => c.type !== 4 && n(c.name) === key && (!parentId || c.parent_id === parentId));
const role = (s: State, key: string, opts: { unmanaged?: boolean } = {}) =>
  s.roles.find((r) => n(r.name) === key && (!opts.unmanaged || !r.managed));

function anchors(s: State) {
  const startHere = catOf(s, "rules");
  const hangout = catOf(s, "general");
  const oldCommunity = cats(s).find((c) => n(c.name) === "community" && c.id !== hangout?.id);
  const robrun = cat(s, "robrun");
  const games = cat(s, "games");
  const help = cat(s, "helpapply");
  const archive = cat(s, "archive");
  const matchmaking = cats(s).find((c) => n(c.name).startsWith("matchmaking"));
  const economy = cat(s, "economy");
  const announcements = s.channels.find((c) => c.type !== 4 && n(c.name) === "announcements" && c.parent_id !== robrun?.id);
  const robNews = s.channels.find((c) => c.type !== 4 && ["announcements", "robrunnews"].includes(n(c.name)) && c.parent_id === robrun?.id && !!robrun);
  return { startHere, hangout, oldCommunity, robrun, games, help, archive, matchmaking, economy, announcements, robNews };
}

const GAME_CHANNELS = ["siege", "callofduty", "battlefield", "valorant", "counterstrike", "apexlegends", "overwatch"];
const GAME_TAGS = ["Rainbow Six Siege", "Call of Duty", "Battlefield", "Valorant", "Counter-Strike 2", "Apex Legends", "Overwatch 2", "Other Games"];
const OLD_STAFF = ["administrator", "headmoderator", "serverstaff"];
const DELETE_ROLES: Array<[string, string, boolean?]> = [
  ["askfordm", "🔐Ask for DM"], ["dmclose", "🔒DM close"], ["dmopen", "🔓DM open"], ["topchatter", "Top Chatter"], ["muted", "🔇Muted"],
  ["firstplaceleaderboard", "🥇First Place"], ["youtuber", "🎥Youtuber"],
  ["viewerlevel1", "⭐Viewer"], ["activeviewerlevel10", "🌟Active Viewer"], ["goodviewerlevel20", "✨Good Viewer"], ["aceviewerlevel40", "🌠Ace Viewer"],
  ["legendviewerlevel60", "🔱Legend Viewer"], ["mythicviewerlevel80", "⚜️Mythic Viewer"], ["godlikeviewerlevel100", "💯 Godlike Viewer"],
  ["serverbooster", "🚀Server Booster", true],
  ["administrator", "🔥Administrator"], ["headmoderator", "🌐Head Moderator"], ["serverstaff", "⚙️Server Staff"],
  ["defenseofficer", "🛡️ Defense Officer"], ["basebuilder", "🔨 Base Builder"], ["supplyofficer", "📦 Supply Officer"], ["recruiter", "📋 Recruiter"],
  ["squadleads", "Squad Leads"], ["veteran", "Veteran"], ["farmer", "🌾 Farmer"], ["scout", "🔭 Scout"], ["pvpmain", "🎯 PvP Main"], ["allycontact", "🤝 Ally Contact"],
];
const rolesToDelete = (s: State) =>
  DELETE_ROLES.map(([k, label, booster]) => ({ label, role: booster ? role(s, k, { unmanaged: true }) : role(s, k) })).filter((x) => x.role && !x.role.managed) as Array<{ label: string; role: Role }>;

// ---- Spartacus settings: swap or drop ids everywhere they're saved ----
const SKIP_MODEL = /(Log|Logs|History|Snapshot|Backup|Entry|Entries|Message|Messages|Sample|Vote|Votes|Answer|Answers|Session|Sessions|Infraction|Case|Cases|Transaction|Transactions|Usage|Audit|DeletedThing)$/;

function swapValue(v: unknown, map: Map<string, string | null>): { v: unknown; changed: boolean } {
  if (typeof v === "string") {
    if (map.has(v)) return { v: map.get(v), changed: true };
    let out = v;
    for (const [from, to] of map) if (to && out.includes(from)) out = out.split(from).join(to);
    return { v: out, changed: out !== v };
  }
  if (Array.isArray(v)) {
    let changed = false;
    const out: unknown[] = [];
    for (const x of v) {
      if (typeof x === "string" && map.has(x)) {
        changed = true;
        const to = map.get(x);
        if (to && !out.includes(to)) out.push(to);
        continue;
      }
      const r = swapValue(x, map);
      if (r.changed) changed = true;
      out.push(r.v);
    }
    return { v: out, changed };
  }
  if (v && typeof v === "object") {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const r = swapValue(x, map);
      if (r.changed) changed = true;
      out[k] = r.v;
    }
    return { v: out, changed };
  }
  return { v, changed: false };
}

export async function swapSavedIds(guildId: string, map: Map<string, string | null>): Promise<number> {
  if (!map.size) return 0;
  let updated = 0;
  const client = prisma as unknown as Record<string, { findMany: (a: object) => Promise<Record<string, unknown>[]>; update: (a: object) => Promise<unknown> }>;
  const models = Prisma.dmmf.datamodel.models.filter((m) => (m.name === "Guild" || m.fields.some((f) => f.name === "guildId" && f.kind === "scalar")) && !SKIP_MODEL.test(m.name));
  for (const m of models) {
    const idField = m.fields.find((f) => f.isId);
    if (!idField) continue;
    const key = m.name.charAt(0).toLowerCase() + m.name.slice(1);
    const rows = await client[key]?.findMany({ where: m.name === "Guild" ? { id: guildId } : { guildId }, take: 5000 }).catch(() => []);
    for (const row of rows ?? []) {
      const data: Record<string, unknown> = {};
      for (const f of m.fields) {
        if (f.kind !== "scalar" || f.isId || f.name === "guildId") continue;
        if (f.type !== "String" && f.type !== "Json") continue;
        const v = row[f.name];
        if (v === null || v === undefined) continue;
        const r = swapValue(v, map);
        if (!r.changed) continue;
        if (r.v === null && (f.isRequired || f.type === "Json")) continue;
        data[f.name] = r.v;
      }
      if (Object.keys(data).length) {
        await client[key].update({ where: { [idField.name]: row[idField.name] }, data }).then(() => updated++, () => null);
      }
    }
  }
  return updated;
}

// ---- the steps ----
export interface StepView { id: string; label: string; todo: boolean; detail: string }
interface Step extends StepView { run: (s: State, log: (t: string) => void) => Promise<void> }

function steps(s: State): Step[] {
  const a = anchors(s);
  const mod = role(s, "moderator");
  const oldStaff = OLD_STAFF.map((k) => role(s, k)).filter(Boolean) as Role[];
  const staffRole = role(s, "serverstaff");
  const needMod = staffRole && mod ? s.members.filter((m) => m.roles.includes(staffRole.id) && !m.roles.includes(mod.id)) : [];
  const owHolders = s.channels.filter((c) => c.permission_overwrites?.some((o) => oldStaff.some((r) => r.id === o.id)));
  const del = rolesToDelete(s);
  const gameChans = kids(s, a.games?.id).filter((c) => GAME_CHANNELS.includes(n(c.name)));
  const everyoneGames = a.games?.permission_overwrites?.find((o) => o.id === s.guildId);
  const lfg = chIn(s, "lfg", a.games?.id);
  const gameChat = chIn(s, "gamechat", a.games?.id);
  const qotd = chIn(s, "questionoftheday");
  const quote = chIn(s, "quoteoftheday");
  const ach = chIn(s, "achievements");
  const clipsMedia = chIn(s, "clipsandmedia");
  const oldMedia = ["clips", "memes", "media"].map((k) => chIn(s, k)).filter(Boolean) as Ch[];
  const ask = chIn(s, "askspartacus");
  const cmds = chIn(s, "botcommands");
  const moveToArchive = [...kids(s, a.matchmaking?.id), ...kids(s, a.economy?.id)];

  const list: Step[] = [
    {
      id: "staff",
      label: "Give 🌀Moderator to everyone with ⚙️Server Staff",
      todo: needMod.length > 0,
      detail: !mod ? "Couldn't find 🌀Moderator." : needMod.length ? `${needMod.length} people` : "Done",
      run: async (_s, log) => {
        for (const m of needMod) {
          const r = await call("PUT", `/guilds/${s.guildId}/members/${m.user.id}/roles/${mod!.id}`);
          log(r.ok ? `Gave Moderator to <@${m.user.id}>` : `Couldn't give Moderator to <@${m.user.id}>: ${r.error}`);
        }
      },
    },
    {
      id: "settings",
      label: "Switch Spartacus settings from the old staff roles to 🌀Moderator, and drop deleted roles",
      todo: !!mod && del.length > 0,
      detail: del.length ? "Tickets, applications, announcements, Info Board, timers" : "Done",
      run: async (_s, log) => {
        const map = new Map<string, string | null>();
        for (const r of oldStaff) map.set(r.id, mod!.id);
        for (const d of del) if (!map.has(d.role.id)) map.set(d.role.id, null);
        const count = await swapSavedIds(s.guildId, map);
        log(`Updated ${count} Spartacus setting rows`);
      },
    },
    {
      id: "perms",
      label: "Give 🌀Moderator the channel access the old staff roles had",
      todo: !!mod && owHolders.length > 0,
      detail: owHolders.length ? `${owHolders.length} channels and categories` : "Done",
      run: async (_s, log) => {
        for (const c of owHolders) {
          const ows = c.permission_overwrites ?? [];
          const olds = ows.filter((o) => oldStaff.some((r) => r.id === o.id));
          const cur = ows.find((o) => o.id === mod!.id);
          let allow = BigInt(cur?.allow ?? "0"), deny = BigInt(cur?.deny ?? "0");
          for (const o of olds) { allow |= BigInt(o.allow); deny |= BigInt(o.deny); }
          deny &= ~allow;
          const r = await call("PUT", `/channels/${c.id}/permissions/${mod!.id}`, { type: 0, allow: allow.toString(), deny: deny.toString() });
          for (const o of olds) await call("DELETE", `/channels/${c.id}/permissions/${o.id}`);
          log(r.ok ? `Moderator access set on ${c.name}` : `Couldn't set Moderator on ${c.name}: ${r.error}`);
        }
      },
    },
    {
      id: "roles",
      label: "Delete the unused roles",
      todo: del.length > 0,
      detail: del.length ? `${del.length} roles: ${del.map((d) => d.label).join(", ")}` : "Done",
      run: async (_s, log) => {
        for (const d of del) {
          const r = await call("DELETE", `/guilds/${s.guildId}/roles/${d.role.id}`);
          log(r.ok ? `Deleted role ${d.role.name}` : `Couldn't delete ${d.role.name}: ${r.error}`);
        }
      },
    },
    {
      id: "announce",
      label: "Move 📢│announcements to 📌 Start Here",
      todo: !!a.announcements && !!a.startHere && a.announcements.parent_id !== a.startHere.id,
      detail: !a.announcements || !a.startHere ? "Couldn't find it" : a.announcements.parent_id === a.startHere.id ? "Done" : "Keeps it read-only",
      run: async (_s, log) => {
        const r = await call("PATCH", `/channels/${a.announcements!.id}`, { parent_id: a.startHere!.id, lock_permissions: false });
        log(r.ok ? "Moved announcements" : `Couldn't move announcements: ${r.error}`);
      },
    },
    {
      id: "community",
      label: "Make 💬 Hangout the new 💬 Community, with achievements, question of the day and quote of the day",
      todo: !!a.hangout && (n(a.hangout.name) !== "community" || !!a.oldCommunity || [qotd, quote, ach].some((c) => c && c.parent_id !== a.hangout!.id)),
      detail: !a.hangout ? "Couldn't find Hangout" : "Achievements and Quote of the day stay read-only; members can answer Question of the day",
      run: async (_s, log) => {
        const h = a.hangout!;
        if (n(h.name) !== "community") {
          const r = await call("PATCH", `/channels/${h.id}`, { name: "💬 Community" });
          log(r.ok ? "Renamed Hangout to 💬 Community" : `Couldn't rename Hangout: ${r.error}`);
        }
        if (ach && ach.parent_id !== h.id) {
          const r = await call("PATCH", `/channels/${ach.id}`, { parent_id: h.id, lock_permissions: false });
          log(r.ok ? "Moved achievements" : `Couldn't move achievements: ${r.error}`);
        }
        if (qotd && qotd.parent_id !== h.id) {
          const r = await call("PATCH", `/channels/${qotd.id}`, { parent_id: h.id, lock_permissions: true });
          log(r.ok ? "Moved question-of-the-day (now visible)" : `Couldn't move question-of-the-day: ${r.error}`);
        }
        if (quote && quote.parent_id !== h.id) {
          const ows = (h.permission_overwrites ?? []).filter((o) => o.id !== s.guildId);
          ows.push({ id: s.guildId, type: 0, allow: (VIEW | READ | REACT).toString(), deny: (SEND | SEND_THREADS | MAKE_THREADS).toString() });
          const r = await call("PATCH", `/channels/${quote.id}`, { parent_id: h.id, permission_overwrites: ows });
          log(r.ok ? "Moved quote-of-the-day (read-only)" : `Couldn't move quote-of-the-day: ${r.error}`);
        }
        if (a.oldCommunity) {
          const fresh = await call<Ch[]>("GET", `/guilds/${s.guildId}/channels`);
          const left = (fresh.data ?? []).filter((c) => c.parent_id === a.oldCommunity!.id);
          if (left.length) log(`Kept the old 🌎 Community category: it still has ${left.map((c) => c.name).join(", ")}`);
          else {
            const r = await call("DELETE", `/channels/${a.oldCommunity.id}`);
            log(r.ok ? "Deleted the empty 🌎 Community category" : `Couldn't delete 🌎 Community: ${r.error}`);
          }
        }
      },
    },
    {
      id: "media",
      label: "Make #🎬│clips-and-media in Community; delete clips, memes and media",
      todo: !!a.hangout && (!clipsMedia || oldMedia.length > 0),
      detail: oldMedia.length ? `Deletes ${oldMedia.map((c) => c.name).join(", ")} (all empty)` : clipsMedia ? "Done" : "Adds the channel",
      run: async (_s, log) => {
        if (!clipsMedia) {
          const r = await call("POST", `/guilds/${s.guildId}/channels`, { name: "🎬│clips-and-media", type: 0, parent_id: a.hangout!.id, topic: "Clips, memes, pets, setups. Post the good stuff.", permission_overwrites: a.hangout!.permission_overwrites ?? [] });
          log(r.ok ? "Made #🎬│clips-and-media" : `Couldn't make clips-and-media: ${r.error}`);
          if (!r.ok) return;
        }
        for (const c of oldMedia) {
          const r = await call("DELETE", `/channels/${c.id}`);
          log(r.ok ? `Deleted #${c.name}` : `Couldn't delete #${c.name}: ${r.error}`);
        }
      },
    },
    {
      id: "robnews",
      label: "Rename Rob Run's announcements to 📢│rob-run-news",
      todo: !!a.robNews && n(a.robNews.name) === "announcements",
      detail: !a.robNews ? "Couldn't find it" : n(a.robNews.name) === "announcements" ? "Settings follow it" : "Done",
      run: async (_s, log) => {
        const r = await call("PATCH", `/channels/${a.robNews!.id}`, { name: "📢│rob-run-news" });
        log(r.ok ? "Renamed to rob-run-news" : `Couldn't rename: ${r.error}`);
      },
    },
    {
      id: "games",
      label: "Open 🎮 Games to everyone, add #🔎│lfg and a #🎮│game-chat forum, delete the 7 empty game channels",
      todo: !!a.games && (!!everyoneGames || !lfg || !gameChat || gameChans.length > 0),
      detail: !a.games ? "Couldn't find 🎮 Games" : `Forum tags: ${GAME_TAGS.join(", ")}`,
      run: async (_s, log) => {
        const g = a.games!;
        if (everyoneGames) {
          const r = await call("DELETE", `/channels/${g.id}/permissions/${s.guildId}`);
          log(r.ok ? "Opened 🎮 Games to everyone" : `Couldn't open 🎮 Games: ${r.error}`);
        }
        if (!lfg) {
          const r = await call("POST", `/guilds/${s.guildId}/channels`, { name: "🔎│lfg", type: 0, parent_id: g.id, topic: "Looking for a group? Say the game, when, and how many you need. Ping @LFG." });
          log(r.ok ? "Made #🔎│lfg" : `Couldn't make lfg: ${r.error}`);
        }
        if (!gameChat) {
          const r = await call("POST", `/guilds/${s.guildId}/channels`, {
            name: "🎮│game-chat", type: 15, parent_id: g.id, topic: "Talk about any game. Make a post and tag the game.",
            available_tags: GAME_TAGS.map((name) => ({ name })),
          });
          log(r.ok ? "Made the #🎮│game-chat forum" : `Couldn't make game-chat: ${r.error}`);
        }
        for (const c of gameChans) {
          const r = await call("DELETE", `/channels/${c.id}`);
          log(r.ok ? `Deleted #${c.name}` : `Couldn't delete #${c.name}: ${r.error}`);
        }
      },
    },
    {
      id: "help",
      label: "Move ask-spartacus and bot-commands to 🎫 Help/Apply",
      todo: !!a.help && [ask, cmds].some((c) => c && c.parent_id !== a.help!.id),
      detail: !a.help ? "Couldn't find Help/Apply" : "Members can still type in both",
      run: async (_s, log) => {
        for (const c of [ask, cmds]) {
          if (!c || c.parent_id === a.help!.id) continue;
          const r = await call("PATCH", `/channels/${c.id}`, { parent_id: a.help!.id, lock_permissions: false });
          log(r.ok ? `Moved #${c.name}` : `Couldn't move #${c.name}: ${r.error}`);
        }
      },
    },
    {
      id: "archive",
      label: "Move the Matchmaking and Economy channels into 📦 Archive, then delete those two categories",
      todo: !!a.archive && (!!a.matchmaking || !!a.economy),
      detail: !a.archive ? "Couldn't find Archive" : a.matchmaking || a.economy ? `${moveToArchive.length} channels` : "Done",
      run: async (_s, log) => {
        for (const c of moveToArchive) {
          const r = await call("PATCH", `/channels/${c.id}`, { parent_id: a.archive!.id, lock_permissions: false });
          log(r.ok ? `Moved #${c.name} to Archive` : `Couldn't move #${c.name}: ${r.error}`);
        }
        const gone = [a.matchmaking, a.economy].filter(Boolean) as Ch[];
        await swapSavedIds(s.guildId, new Map(gone.map((c) => [c.id, null])));
        for (const c of gone) {
          const fresh = await call<Ch[]>("GET", `/guilds/${s.guildId}/channels`);
          if ((fresh.data ?? []).some((x) => x.parent_id === c.id)) { log(`Kept ${c.name}: it still has channels`); continue; }
          const r = await call("DELETE", `/channels/${c.id}`);
          log(r.ok ? `Deleted the empty ${c.name} category` : `Couldn't delete ${c.name}: ${r.error}`);
        }
      },
    },
  ];
  return list;
}

// Puts the moved channels where the preview showed them.
async function putInOrder(guildId: string, log: (t: string) => void) {
  const fresh = await call<Ch[]>("GET", `/guilds/${guildId}/channels`);
  if (!fresh.data) return;
  const s: State = { guildId, channels: fresh.data, roles: [], members: [], botTop: 0 };
  const a = anchors(s);
  const ORDER: Array<[Ch | undefined, string[]]> = [
    [a.startHere, ["rules", "welcome", "announcements", "pickroles"]],
    [a.hangout, ["general", "questionoftheday", "quoteoftheday", "achievements", "counting", "clipsandmedia", "suggestions"]],
    [a.help, ["support", "applications", "joinfubar", "askspartacus", "botcommands"]],
    [a.games, ["lfg", "gamechat"]],
  ];
  const body: Array<{ id: string; position: number }> = [];
  for (const [c, keys] of ORDER) {
    if (!c) continue;
    const list = kids(s, c.id).filter((x) => x.type !== 2 && x.type !== 13);
    const rank = (x: Ch) => {
      const i = keys.indexOf(n(x.name));
      return i < 0 ? 100 + x.position : i;
    };
    list.sort((x, y) => rank(x) - rank(y)).forEach((x, i) => body.push({ id: x.id, position: i }));
  }
  if (!body.length) return;
  const r = await call("PATCH", `/guilds/${guildId}/channels`, body);
  log(r.ok ? "Put the channels in order" : `Couldn't reorder channels: ${r.error}`);
}

export interface CleanupPreview { steps: StepView[]; blockers: string[] }

function blockersFor(s: State): string[] {
  const out: string[] = [];
  const mod = role(s, "moderator");
  const high = [...rolesToDelete(s).map((d) => d.role), ...(mod ? [mod] : [])].filter((r) => r.position >= s.botTop);
  if (high.length) {
    const top = high.sort((x, y) => y.position - x.position)[0];
    out.push(`Spartacus's role is too low to change ${high.length} of these roles. In Discord: Server Settings → Roles, drag the Spartacus role up so it's above ${top.name}, then check again.`);
  }
  return out;
}

export async function previewCleanup(guildId: string): Promise<CleanupPreview | string> {
  const s = await load(guildId);
  if (typeof s === "string") return s;
  return { steps: steps(s).map(({ id, label, todo, detail }) => ({ id, label, todo, detail })), blockers: blockersFor(s) };
}

export async function applyCleanup(guildId: string, out: string[] = []): Promise<{ log: string[]; blockers: string[] } | string> {
  const s = await load(guildId);
  if (typeof s === "string") return s;
  const blockers = blockersFor(s);
  if (blockers.length) return { log: [], blockers };
  const log = (t: string) => out.push(t);

  // A backup first, so the Server Backup page can put back anything missing.
  await prisma.serverBackup
    .create({ data: { guildId, name: `Before clean-up ${new Date().toISOString().slice(0, 16).replace("T", " ")}`, data: { roles: s.roles.filter((r) => r.id !== guildId), channels: s.channels } as object } })
    .then(() => log("Saved a backup first (Server Backup page)"), () => log("Couldn't save a backup first"));

  for (const step of steps(s)) {
    if (!step.todo) continue;
    try {
      await step.run(s, log);
    } catch (e) {
      log(`${step.label}: stopped with an error (${e instanceof Error ? e.message : "unknown"})`);
    }
  }
  await putInOrder(guildId, log);
  return { log: out, blockers: [] };
}

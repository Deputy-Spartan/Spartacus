// Invite Tracker: who counts as a real invite, goal progress, the /invites
// reply, and drawing giveaway winners with bonus tickets.

export const INVITE_SUBS = ["me", "user", "leaderboard", "link"] as const;
export type InviteSub = (typeof INVITE_SUBS)[number];
export const INVITE_SUB_INFO: Record<InviteSub, { desc: string; help: string }> = {
  me: { desc: "See your invites and your next goal", help: "Your own invites and next goal" },
  user: { desc: "See someone else's invites", help: "Look up another member" },
  leaderboard: { desc: "Top inviters", help: "The top 10 inviters" },
  link: { desc: "Get your own invite link", help: "Makes their own invite link, so their joins are tracked" },
};

export const INVITE_REPLY_DEFAULT =
  "**{user}**, here are your invites:\n✅ **{stayed}** stayed · ⏳ **{waiting}** waiting · ❌ **{left}** left\n\n🎯 Next goal: **{goal}** ({progress})\n-# People count once they stay {staydays}.";

export const INVITE_REPLY_TOKENS: Array<{ token: string; description: string }> = [
  { token: "{user}", description: "Their name" },
  { token: "{stayed}", description: "People they invited who count" },
  { token: "{waiting}", description: "Still waiting to count" },
  { token: "{left}", description: "People who left" },
  { token: "{joins}", description: "Everyone who used their invites" },
  { token: "{goal}", description: "Their next goal" },
  { token: "{progress}", description: "Like 2/3" },
  { token: "{staydays}", description: "How long people must stay for that goal" },
  { token: "{rank}", description: "Their spot on the leaderboard" },
];

// Discord command names: lowercase letters, numbers, - and _, 1 to 32 long.
export function cleanInviteCommandName(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim().toLowerCase().replace(/^\//, "").replace(/\s+/g, "-") : "";
  return /^[a-z0-9_-]{1,32}$/.test(s) ? s : null;
}

export function cleanInviteSubs(v: unknown): Record<InviteSub, boolean> {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const out = Object.fromEntries(INVITE_SUBS.map((k) => [k, o[k] !== false])) as Record<InviteSub, boolean>;
  if (!INVITE_SUBS.some((k) => out[k])) out.me = true; // a command needs at least one part
  return out;
}

export interface InviteRules {
  minAccountDays: number;
  countLeft: boolean;
  countRejoins: boolean;
}
export interface InviteJoinLike {
  joinedAt: Date | string;
  leftAt?: Date | string | null;
  accountAt: Date | string;
  rejoin?: boolean;
}
const DAY = 86_400_000;
const t = (d: Date | string) => (typeof d === "string" ? Date.parse(d) : d.getTime());

export type InviteJoinStatus = "counts" | "waiting" | "left" | "fake" | "rejoin";

// What one join is right now, for a goal that needs people to stay `stayDays`.
export function inviteJoinStatus(j: InviteJoinLike, rules: InviteRules, stayDays: number, now: Date | number = Date.now()): InviteJoinStatus {
  const joined = t(j.joinedAt);
  if (joined - t(j.accountAt) < rules.minAccountDays * DAY) return "fake";
  if (j.rejoin && !rules.countRejoins) return "rejoin";
  const end = j.leftAt ? t(j.leftAt) : typeof now === "number" ? now : now.getTime();
  const stayed = end - joined >= stayDays * DAY;
  if (j.leftAt) return rules.countLeft && stayed ? "counts" : "left";
  return stayed ? "counts" : "waiting";
}

export interface InviteTally {
  joins: number;
  counts: number;
  waiting: number;
  left: number;
  fake: number;
  rejoins: number;
}
export function tallyInvites(joins: InviteJoinLike[], rules: InviteRules, stayDays: number, now: Date | number = Date.now()): InviteTally {
  const out: InviteTally = { joins: joins.length, counts: 0, waiting: 0, left: 0, fake: 0, rejoins: 0 };
  for (const j of joins) {
    const s = inviteJoinStatus(j, rules, stayDays, now);
    if (s === "counts") out.counts++;
    else if (s === "waiting") out.waiting++;
    else if (s === "left") out.left++;
    else if (s === "fake") out.fake++;
    else out.rejoins++;
  }
  return out;
}

export interface InviteGoalLike {
  id: string;
  name: string;
  count: number;
  stayDays: number;
  repeat: boolean;
  enabled: boolean;
}

// How many times each goal has been reached (0 or 1, or any number for a repeating one).
export function goalRounds(goal: InviteGoalLike, joins: InviteJoinLike[], rules: InviteRules, now: Date | number = Date.now()): number {
  if (!goal.enabled || goal.count < 1) return 0;
  const have = tallyInvites(joins, rules, goal.stayDays, now).counts;
  return goal.repeat ? Math.floor(have / goal.count) : have >= goal.count ? 1 : 0;
}

// The goal to show next: the smallest milestone not reached yet; once all
// are reached, the repeating goal (with progress toward its next round).
export function nextInviteGoal(goals: InviteGoalLike[], joins: InviteJoinLike[], rules: InviteRules, now: Date | number = Date.now()): { goal: InviteGoalLike; have: number; need: number } | null {
  const on = goals.filter((g) => g.enabled && g.count > 0).sort((a, b) => a.count - b.count || a.stayDays - b.stayDays);
  for (const g of on.filter((g) => !g.repeat)) {
    const have = tallyInvites(joins, rules, g.stayDays, now).counts;
    if (have < g.count) return { goal: g, have, need: g.count };
  }
  const r = on.find((g) => g.repeat);
  if (!r) return null;
  const have = tallyInvites(joins, rules, r.stayDays, now).counts;
  return { goal: r, have: have % r.count, need: r.count };
}

export const daysText = (d: number) => (d === 0 ? "any time" : d === 1 ? "1 day" : `${d} days`);

export function fillInviteReply(text: string, values: Record<string, string | number>): string {
  let out = text;
  for (const [k, v] of Object.entries(values)) out = out.split(k).join(String(v));
  return out;
}

// Each entry is one ticket plus its bonus tickets. A winner can only win once.
export function pickWeightedWinners(entries: Array<{ userId: string; bonus?: number | null }>, count: number, rand: () => number = Math.random): string[] {
  const pool = entries.map((e) => ({ id: e.userId, w: 1 + Math.max(0, Math.floor(e.bonus ?? 0)) }));
  const winners: string[] = [];
  while (winners.length < count && pool.length) {
    const total = pool.reduce((n, e) => n + e.w, 0);
    let r = rand() * total;
    let i = 0;
    while (i < pool.length - 1 && r >= pool[i].w) r -= pool[i++].w;
    winners.push(pool.splice(i, 1)[0].id);
  }
  return winners;
}

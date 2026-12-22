// ROB RUN clan starter: the clan's ranks and jobs as Discord roles, and a
// ready-made recruit application. Shared by the dashboard (the setup button
// and the pre-filled application) and the API (making the roles).

import type { AppFlow, AppQuestion } from "./applicationFlow";

export type ClanRoleGroup = "leadership" | "officer" | "rank" | "specialty";

export interface ClanRoleDef {
  key: string;
  name: string;
  color: number;
  // Shown as its own group in the member list.
  hoist: boolean;
  group: ClanRoleGroup;
  job: string;
}

// Top to bottom. Discord adds each new role at the bottom, so making them in
// this order leaves the leader highest.
export const CLAN_ROLES: ClanRoleDef[] = [
  { key: "leader", name: "👑 Clan Leader", color: 0xf1c40f, hoist: true, group: "leadership", job: "Final say on everything, picks officers, owns the server" },
  { key: "coleader", name: "⭐ Co-Leader", color: 0xe67e22, hoist: true, group: "leadership", job: "Runs the clan when the leader is off, settles fights, approves promotions" },
  { key: "war", name: "⚔️ War Officer", color: 0xe74c3c, hoist: true, group: "officer", job: "Plans raids, picks targets, calls the shots in a raid" },
  { key: "defense", name: "🛡️ Defense Officer", color: 0x3498db, hoist: true, group: "officer", job: "Runs base defense and who answers raid alerts" },
  { key: "builder", name: "🔨 Base Builder", color: 0x95a5a6, hoist: true, group: "officer", job: "Designs and builds bases, traps and repairs" },
  { key: "supply", name: "📦 Supply Officer", color: 0x2ecc71, hoist: true, group: "officer", job: "Tracks loot and gear, hands out kits" },
  { key: "recruiter", name: "📋 Recruiter", color: 0x9b59b6, hoist: true, group: "officer", job: "Reviews applications and welcomes new members" },
  { key: "squad", name: "🎖️ Squad Leader", color: 0x1abc9c, hoist: true, group: "rank", job: "Leads a squad of 3–5 in fights" },
  { key: "veteran", name: "🏅 Veteran", color: 0xc8a165, hoist: true, group: "rank", job: "Trusted member with main base and loot access" },
  { key: "member", name: "🔫 Member", color: 0x7f8c8d, hoist: true, group: "rank", job: "Main roster: raids, defends, farms" },
  { key: "recruit", name: "🆕 Recruit", color: 0xbdc3c7, hoist: true, group: "rank", job: "On trial for 1–2 weeks, limited base access" },
  { key: "farmer", name: "🌾 Farmer", color: 0xa3c45a, hoist: false, group: "specialty", job: "Gathers resources" },
  { key: "scout", name: "🔭 Scout", color: 0x5dade2, hoist: false, group: "specialty", job: "Watches enemy bases and reports" },
  { key: "pvp", name: "🎯 PvP Main", color: 0xcb4335, hoist: false, group: "specialty", job: "Front-line fighter" },
  { key: "ally", name: "🤝 Ally Contact", color: 0xd4ac0d, hoist: false, group: "specialty", job: "Talks to friendly clans" },
];

// Who gets pinged when an application comes in.
export const CLAN_REVIEWER_KEYS = ["recruiter", "coleader", "leader"];
// What an accepted applicant gets.
export const CLAN_ACCEPT_KEYS = ["recruit"];

function q(label: string, kind: AppQuestion["kind"], options: string[] = [], extra: Partial<AppQuestion> = {}): AppQuestion {
  return { label, kind, required: true, hint: "", options, btnStyle: "primary", multi: false, style: kind === "long" ? "PARAGRAPH" : "SHORT", ...extra };
}

export const CLAN_QUESTIONS: AppQuestion[] = [
  q("What's your in-game name in ROB RUN?", "short"),
  q("How old are you?", "buttons", ["13–15", "16–17", "18–24", "25+"]),
  q("How long have you played ROB RUN?", "buttons", ["Just started", "A few weeks", "1–3 months", "3+ months"]),
  q("What region do you play in?", "menu", ["NA East", "NA West", "EU", "Oceania", "Asia", "South America", "Other"]),
  q("When do you usually play?", "menu", ["Weekday afternoons", "Weekday nights", "Weekend days", "Weekend nights", "Late night"], { multi: true, hint: "Pick all that fit." }),
  q("About how many hours a week do you play?", "buttons", ["Under 5", "5–10", "10–20", "20+"]),
  q("What do you like doing most?", "menu", ["Raiding", "Base defense", "Building", "Farming / gathering", "PvP fights", "Scouting"], { multi: true, hint: "Pick all that fit. It helps us place you." }),
  q("Do you have a mic and will you join voice during raids?", "buttons", ["Yes", "Yes, but I mostly listen", "No"]),
  q("Are you in another clan right now?", "buttons", ["No", "Yes, but I'm leaving it", "Yes"]),
  q("Tell us about your experience: past clans, best raid, anything.", "long", [], { required: false }),
  q("Why do you want to join us?", "long"),
  q(
    "Do you agree to the clan rules? No raiding allies, never leak base codes, loot goes to clan storage first, and say something if you'll be gone 2+ weeks.",
    "buttons",
    ["I agree", "I don't agree"],
    { btnStyle: "success" }
  ),
];

export const CLAN_FLOW: AppFlow = {
  introTitle: "🏴 {type}",
  introColor: "#E67E22",
  introMode: "button",
  startLabel: "Start application",
  questionColor: "#E67E22",
  showNumber: true,
  showBar: true,
  cancelButton: true,
  enforceMinWords: true,
  wordCountDm: true,
  wordCountStaff: true,
  wordCountStyle: "short",
};

export const CLAN_APPLICATION = {
  name: "Join the Clan",
  emoji: "🏴",
  description: "Apply to join our ROB RUN clan",
  introMessage:
    "Thanks for wanting to join! 🏴\n\nI'll ask **{count}** quick questions. Most are just a tap.\n\nIf you're accepted you start as **🆕 Recruit** for 1–2 weeks, then move up to Member.\n\nTap **{start}** when you're ready.",
  submittedMessage: "✅ Got it! A Recruiter will look at your application soon. Keep your DMs open.",
  acceptMessage:
    "🎉 Welcome to the clan! You're now a **🆕 Recruit**.\n\nRead the rules channel, hop in voice for the next raid, and show us what you've got. Stay active for 1–2 weeks to become a full Member.",
  denyMessage: "Thanks for applying. You weren't accepted this time, but you're welcome to try again later.",
};

// The role list as the person edited it on the dashboard before making it.
// Anything unusable is dropped; an empty or missing list means the defaults.
export const CLAN_GROUPS: ClanRoleGroup[] = ["leadership", "officer", "rank", "specialty"];
export const CLAN_MAX_ROLES = 30;

export function cleanClanRoles(raw: unknown): ClanRoleDef[] {
  if (!Array.isArray(raw)) return CLAN_ROLES;
  const out: ClanRoleDef[] = [];
  const keys = new Set<string>();
  const names = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name.trim().slice(0, 100) : "";
    const key = typeof o.key === "string" && /^[\w-]{1,32}$/.test(o.key) ? o.key : "";
    const bare = clanRoleBareName(name);
    if (!name || !bare || !key || keys.has(key) || names.has(bare)) continue;
    keys.add(key);
    names.add(bare);
    const color = typeof o.color === "number" && Number.isInteger(o.color) && o.color >= 0 && o.color <= 0xffffff ? o.color : 0x99aab5;
    const group = CLAN_GROUPS.includes(o.group as ClanRoleGroup) ? (o.group as ClanRoleGroup) : "rank";
    out.push({ key, name, color, hoist: o.hoist !== false, group, job: typeof o.job === "string" ? o.job.trim().slice(0, 120) : "" });
    if (out.length >= CLAN_MAX_ROLES) break;
  }
  return out.length ? out : CLAN_ROLES;
}

// Finds each clan role on the server by name, ignoring case and the emoji,
// so roles the user already made by hand are reused.
export function clanRoleBareName(name: string): string {
  return name.replace(/[^\p{L}\p{N} -]/gu, "").trim().toLowerCase();
}

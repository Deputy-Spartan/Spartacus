// Plain-words setup problems: what Spartacus couldn't do in a server and how
// to fix it. Used by the bot when a Discord request fails, and by the
// dashboard to show what each switched-on tool still needs.

type Names = { channel: (id: string) => string | null; role: (id: string) => string | null };

// What a failed Discord request was trying to do, from its method and route.
export function describeAction(method: string, path: string, names: Names): string {
  const ch = (id: string) => names.channel(id) ?? "a channel";
  let m: RegExpMatchArray | null;
  if ((m = path.match(/^\/guilds\/\d+\/members\/\d+\/roles\/(\d+)$/))) {
    const role = names.role(m[1]) ?? "a role";
    return method === "DELETE" ? `take the ${role} role from a member` : `give the ${role} role to a member`;
  }
  if (/^\/guilds\/\d+\/members\/\d+$/.test(path)) return method === "DELETE" ? "kick a member" : "change a member (nickname, timeout, roles or voice channel)";
  if (/^\/guilds\/\d+\/bans\/\d+$/.test(path)) return method === "DELETE" ? "unban a member" : "ban a member";
  if (/^\/guilds\/\d+\/channels$/.test(path)) return method === "PATCH" ? "move channels" : "make a channel";
  if (/^\/guilds\/\d+\/roles$/.test(path)) return method === "PATCH" ? "reorder roles" : "make a role";
  if ((m = path.match(/^\/guilds\/\d+\/roles\/(\d+)$/))) return `${method === "DELETE" ? "delete" : "change"} the ${names.role(m[1]) ?? "a"} role`;
  if (/^\/guilds\/\d+\/emojis/.test(path)) return "change the server's emojis";
  if (/^\/guilds\/\d+\/stickers/.test(path)) return "change the server's stickers";
  if (/^\/guilds\/\d+\/soundboard-sounds/.test(path)) return "change the soundboard";
  if (/^\/guilds\/\d+\/scheduled-events/.test(path)) return "make or change a server event";
  if (/^\/guilds\/\d+\/invites/.test(path)) return "see the server's invites";
  if (/^\/guilds\/\d+\/audit-logs/.test(path)) return "read the audit log";
  if (/^\/guilds\/\d+\/auto-moderation/.test(path)) return "change AutoMod rules";
  if (/^\/guilds\/\d+\/onboarding/.test(path)) return "change onboarding questions";
  if (/^\/guilds\/\d+\/threads/.test(path)) return "list threads";
  if ((m = path.match(/^\/channels\/(\d+)(\/.*)?$/))) {
    const where = ch(m[1]);
    const rest = m[2] ?? "";
    if (/^\/messages\/bulk-delete$/.test(rest)) return `delete messages in ${where}`;
    if (/^\/messages\/\d+\/reactions/.test(rest)) return `add or clear reactions in ${where}`;
    if (/^\/messages\/\d+\/threads$/.test(rest) || /^\/threads$/.test(rest)) return `make a thread in ${where}`;
    if (/^\/messages\/\d+\/crosspost$/.test(rest)) return `publish a post in ${where}`;
    if (/^\/messages\/\d+$/.test(rest)) return method === "DELETE" ? `delete a message in ${where}` : method === "PATCH" ? `edit a message in ${where}` : `read a message in ${where}`;
    if (/^\/messages$/.test(rest)) return method === "POST" ? `post in ${where}` : `read messages in ${where}`;
    if (/^\/pins/.test(rest) || /^\/messages\/pins/.test(rest)) return `pin or unpin in ${where}`;
    if (/^\/permissions\//.test(rest)) return `change permissions on ${where}`;
    if (/^\/webhooks$/.test(rest)) return `make a webhook in ${where}`;
    if (/^\/invites$/.test(rest)) return `make an invite for ${where}`;
    if (/^\/thread-members/.test(rest)) return `add someone to ${where}`;
    if (/^\/typing$/.test(rest)) return `type in ${where}`;
    if (rest === "") return method === "DELETE" ? `delete ${where}` : method === "PATCH" ? `change ${where}` : `see ${where}`;
  }
  return `do something it needed (${method} ${path.replace(/\d{15,21}/g, ":id")})`;
}

// Error codes that mean "the server isn't set up for this". Anything else
// (a member with DMs closed, a message already deleted, a bug) isn't logged here.
export function describeSetupProblem(code: number, method: string, path: string, discordMessage: string, names: Names): { message: string; fix: string } | null {
  const action = describeAction(method, path, names);
  const memberRoute = /^\/guilds\/\d+\/(members|bans)\//.test(path);
  const roleRoute = /\/roles(\/|$)/.test(path);
  if (code === 50013) {
    return {
      message: `Couldn't ${action}: Spartacus is missing a permission.`,
      fix: memberRoute
        ? "Spartacus can only act on members whose highest role is below Spartacus's own role, and never on the server owner. In Server Settings › Roles, drag Spartacus's role higher and make sure it has the permission (Manage Roles, Kick, Ban, Moderate Members, Manage Nicknames or Move Members)."
        : roleRoute
          ? "In Server Settings › Roles, give Spartacus's role Manage Roles and drag it above every role it gives or takes. Spartacus can never change a role that's above its own."
          : "Give Spartacus's role the permission this needs (for example Send Messages, Embed Links, Attach Files, Manage Messages, Manage Channels or Manage Webhooks). Check the server's role settings and this channel's own permission settings, which can take a permission away.",
    };
  }
  if (code === 50001) {
    return { message: `Couldn't ${action}: Spartacus can't see that channel.`, fix: "In the channel's settings › Permissions, add Spartacus's role and allow View Channel (and Send Messages if it posts there). If the channel is in a private category, add it there too." };
  }
  if (code === 10003) return { message: `Couldn't ${action}: that channel was deleted.`, fix: "Pick a new channel for this on the dashboard. Server Tools › Upkeep › Health check can find every setting that still points at a deleted channel." };
  if (code === 10011) return { message: `Couldn't ${action}: that role was deleted.`, fix: "Pick a new role for this on the dashboard. Server Tools › Upkeep › Health check can find every setting that still points at a deleted role." };
  if (code === 10015) return { message: `Couldn't ${action}: the webhook Spartacus used was deleted.`, fix: "Spartacus makes a new one next time. If this keeps happening, check that it has Manage Webhooks in that channel." };
  if (code >= 30001 && code <= 30099) {
    return { message: `Couldn't ${action}: a Discord limit was reached.`, fix: `Discord said: "${discordMessage.slice(0, 200)}". Remove some old ones (channels, roles, pins, webhooks, emojis or threads) to make room.` };
  }
  if (code === 160002 || code === 50024) return { message: `Couldn't ${action}: Discord doesn't allow it in that kind of channel.`, fix: `Discord said: "${discordMessage.slice(0, 200)}". Pick a different channel for this on the dashboard.` };
  return null;
}

// ---- What a switched-on tool still needs ----

export const TOOL_NAMES: Record<string, string> = {
  peakSlowmode: "Peak-hour slow mode",
  autoArchive: "Auto-archive",
  rotatingTopics: "Rotating topics",
  autoThreads: "Auto-threads",
  orderLock: "Channel order lock",
  voiceJoinLog: "Voice join log",
  afkMove: "AFK auto-move",
  inVoiceRole: "In-voice role",
  vipPass: "VIP full-room pass",
  voiceHours: "Voice open hours",
  voteKick: "Vote kick",
  autoPublish: "Auto-publish",
  announceTemplates: "Announcement templates",
  pingGuard: "Ping guard",
  announceApproval: "Announcement approval",
  announceArchive: "Announcement archive",
  translate: "Translate button",
  forumTools: "Forum rules",
  forumDigest: "Forum digest",
  readOnlyPosts: "Read-only posts",
  roleRequirements: "Role requirements",
  colorRoles: "Custom color roles",
  linkedRoles: "Linked roles",
  pickOneGroups: "Pick-one role groups",
  pingRequests: "Ping requests",
  timeRoles: "Time-in-server roles",
  savedReplies: "Saved replies",
  pinArchive: "Pin archive",
  liveEmbeds: "Self-updating boards",
  pollTools: "Weekly polls",
  cmdPause: "Pause commands",
  cmdChannels: "Command channels",
  cmdCooldowns: "Cooldowns",
  cmdAliases: "Short names",
  dutyMode: "On-duty mode",
  tempPowers: "Temporary powers",
  cmdApprovals: "Two-person approval",
  categoryKits: "Category kits",
  namingRules: "Naming rules",
  nightlyCleanup: "Nightly cleanup",
  ownerReport: "Weekly owner report",
};

type Loose = Record<string, unknown>;
const empty = (v: unknown) => !Array.isArray(v) || v.length === 0;

// What a tool that's switched on still needs before it can work (empty =
// ready, or switched off). `server` is what's known about the server, when it is.
export function toolNeeds(key: string, value: unknown, server?: { afkChannelId: string | null }): string[] {
  const v = (value && typeof value === "object" ? value : {}) as Loose;
  if (v.enabled !== true) return [];
  const need = (...items: Array<[boolean, string]>) => items.filter(([missing]) => missing).map(([, text]) => text);
  switch (key) {
    case "peakSlowmode":
      return need([empty(v.rules), "Add a channel and its busy hours"]);
    case "rotatingTopics":
      return need([empty(v.rules), "Add a channel with at least one topic"]);
    case "autoThreads":
      return need([empty(v.rules), "Add a channel to make threads in"]);
    case "afkMove":
      return need([!v.afkChannelId && !!server && !server.afkChannelId, "Pick an AFK channel (this server has none set in its Discord settings)"]);
    case "inVoiceRole":
      return need([!v.roleId, "Pick the role to give"]);
    case "vipPass":
      return need([empty(v.roleIds), "Pick at least one VIP role"]);
    case "voiceHours":
      return need([empty(v.rules), "Add a voice channel and its open hours"]);
    case "announceApproval":
      return need([!v.reviewChannelId, "Pick the channel drafts go to for approval"]);
    case "readOnlyPosts":
      return need([empty(v.forums), "Add a forum"]);
    case "forumDigest":
      return need([!v.channelId, "Pick the channel the digest posts in"]);
    case "pinArchive":
      return need([!v.archiveChannelId, "Pick the archive channel"]);
    case "liveEmbeds":
      return need([empty(v.boards), "Add a board (a saved embed and a channel)"]);
    case "cmdChannels":
      return need([empty(v.channelIds), "Pick at least one command channel"]);
    case "dutyMode":
      return need([!v.roleId, "Pick the on-duty role"]);
    case "cmdApprovals":
      return need([empty(v.commands), "Pick which commands need a second approval"], [!v.channelId, "Pick the channel approval requests post in"]);
    case "nightlyCleanup":
      return need([v.archiveThreadsDays === 0 && empty(v.emptyVoiceCategoryIds) && empty(v.botMessageChannelIds), "Pick at least one thing to clean up"]);
    case "roleRequirements":
      return need([empty(v.rules), "Add a role and what it needs"]);
    case "linkedRoles":
      return need([empty(v.rules), "Add a role and the roles it also gives"]);
    case "pickOneGroups":
      return need([empty(v.groups), "Add a group with at least two roles"]);
    case "pingRequests":
      return need(
        [empty(v.roles), "Add a role members can ask to ping"],
        [Array.isArray(v.roles) && (v.roles as Loose[]).some((r) => r.needsApproval) && !v.approvalChannelId, "Pick the channel ping requests go to for approval"],
      );
    case "timeRoles":
      return need([empty(v.rules), "Add a role and how many days it takes"]);
    default:
      return [];
  }
}

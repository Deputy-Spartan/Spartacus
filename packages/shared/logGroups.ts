// Log kinds are sorted into groups. Each group can post to its own channel
// (Moderation › Audit Log › Where each kind goes); a group with no channel
// picked uses the main log channel. Log history is filtered by group too.

export const LOG_GROUPS = [
  { id: "messages", label: "Messages", hint: "Deletes, edits, purges, pins, threads, forum posts, polls, reactions, invites" },
  { id: "members", label: "Members", hint: "Joins, leaves, boosts, nicknames, profiles, roles given or taken" },
  { id: "mod", label: "Moderation", hint: "Bans, kicks, timeouts, AutoMod" },
  { id: "roles", label: "Roles", hint: "Roles created, changed or deleted" },
  { id: "channels", label: "Channels", hint: "Channels created, changed, moved or deleted, and their permissions" },
  { id: "voice", label: "Voice", hint: "Joins, leaves, moves, mutes, streams and cameras" },
  { id: "server", label: "Server", hint: "Server settings, emojis, stickers, sounds, webhooks, bots, events" },
  { id: "commands", label: "Commands", hint: "Every slash command someone runs" },
  { id: "dashboard", label: "Dashboard", hint: "Every change made in this dashboard, and who made it" },
] as const;

export type LogGroup = (typeof LOG_GROUPS)[number]["id"];

export const LOG_TOGGLE_GROUP: Record<string, LogGroup> = {
  logEdits: "messages",
  logDeletes: "messages",
  logBulkDeletes: "messages",
  logPins: "messages",
  logThreads: "messages",
  logInvitePosted: "messages",
  logPolls: "messages",
  logReactions: "messages",
  logJoinsLeaves: "members",
  logUserUpdated: "members",
  logNicknameChanged: "members",
  logMemberRolesChanged: "members",
  logMemberMuted: "mod",
  logMemberUnmuted: "mod",
  logModerationBan: "mod",
  logModerationUnban: "mod",
  logMemberBanned: "mod",
  logMemberUnbanned: "mod",
  logKicks: "mod",
  logAutoMod: "mod",
  logRoleCreated: "roles",
  logRoleUpdated: "roles",
  logRoleDeleted: "roles",
  logChannelCreated: "channels",
  logChannelUpdated: "channels",
  logChannelDeleted: "channels",
  logVoice: "voice",
  logVoiceDetails: "voice",
  logServerEdited: "server",
  logEmojisUpdated: "server",
  logWebhooks: "server",
  logIntegrations: "server",
  logScheduledEvents: "server",
  logCommands: "commands",
  logDashboardChanges: "dashboard",
  logGhostPings: "mod",
  logReviews: "mod",
  logMassMentions: "mod",
  logTimeoutEnds: "mod",
  weeklyModReport: "mod",
  logJoinFlags: "members",
  logJoinInvite: "members",
  logOnboarding: "members",
  logServerProfiles: "members",
  logVoiceTime: "voice",
  logSoundboard: "voice",
  logVoiceStatus: "voice",
  logPollVotes: "messages",
  logThreadActivity: "messages",
  logAnnouncePublish: "messages",
  logEventInterest: "server",
};

export function logGroupOf(toggle: string): LogGroup {
  return LOG_TOGGLE_GROUP[toggle] ?? "server";
}

// Saved log history is kept this many days.
export const LOG_HISTORY_DAYS = 90;

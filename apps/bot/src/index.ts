import * as path from "path";
import * as dotenv from "dotenv";
dotenv.config({ path: path.resolve(__dirname, "../../../.env") });

import { saveMessage } from "./modules/logging/messageStore";
import { saveMember, onMemberChanged, startMemberSave } from "./modules/logging/memberStore";
import { rememberAutoModHit } from "./modules/logging/automodHits";
import * as extra from "./modules/logging/extraLogs";
import { ActivityType, Client, Events, GatewayIntentBits, Options, Partials, type PresenceStatusData } from "discord.js";
import { logError, notifyStoreJoin, prisma, setGuildOwnerLookup } from "@spartacus/db";
import { commands } from "./commands";
import { watchSetupProblems } from "./lib/setupProblems";
import { registerCommands } from "./lib/registerCommands";
import { isLeader, startLeaderLoop, takeLeadership } from "./lib/leader";
import * as interactionCreate from "./events/interactionCreate";
import * as messageCreate from "./events/messageCreate";
import * as guildMemberAdd from "./events/guildMemberAdd";
import * as guildMemberRemove from "./events/guildMemberRemove";
import { startEventReminderJob } from "./jobs/eventReminder";
import { startEventSyncJob } from "./jobs/eventSync";
import { startStreamPollerJob } from "./jobs/streamPoller";
import { startStreamExtrasJobs } from "./jobs/streamExtras";
import { startStreamGrowthJobs } from "./jobs/streamGrowth";
import { startGiveawayEnderJob } from "./jobs/giveawayEnder";
import { startStickyStopperJob } from "./jobs/stickyStopper";
import { startRobRunToolPostJob } from "./modules/tools/robRunToolPosts";
import { startTimerPostsJob } from "./modules/utility/timerPosts";
import { startInfoBoardJob } from "./modules/utility/infoPosts";
import { startGiveawayPosterJob } from "./jobs/giveawayPoster";
import { startTicketPanelPosterJob } from "./jobs/ticketPanelPoster";
import { startRolePanelPosterJob } from "./jobs/rolePanelPoster";
import { startReactionRolePosterJob } from "./jobs/reactionRolePoster";
import { startPollPosterJob } from "./jobs/pollPoster";
import { startPollCloserJob } from "./jobs/pollCloser";
import { startScheduledMessagesJob } from "./jobs/scheduledMessages";
import { startStatChannelsJob } from "./jobs/statChannels";
import { startStatusChannelPosterJob } from "./jobs/statusChannelPoster";
import { startAnnouncementPosterJob } from "./jobs/announcementPoster";
import { startAutoPurgeJob } from "./jobs/autoPurge";
import { startBirthdayAnnouncerJob } from "./jobs/birthdayAnnouncer";
import { startBirthdayPanelPosterJob } from "./jobs/birthdayPanelPoster";
import { startApplicationPanelPosterJob } from "./jobs/applicationPanelPoster";
import { startModDigestJob } from "./jobs/modDigest";
import { startWeeklyRecapJob } from "./jobs/weeklyRecap";
import { startGrowthSnapshotJob } from "./jobs/growthSnapshot";
import { startBumpReminderJob } from "./jobs/bumpReminder";
import { startSuggestionAnalyticsJob } from "./jobs/suggestionAnalytics";
import { startRemindersJob } from "./jobs/reminders";
import { startMemberMilestonesJob } from "./jobs/memberMilestones";
import { startRulesGatePosterJob } from "./jobs/rulesGatePoster";
import { startRulesGateReminderJob } from "./jobs/rulesGateReminder";
import { startVerificationPosterJob } from "./jobs/verificationPoster";
import { startVerificationReminderJob } from "./jobs/verificationReminder";
import { clearTimedOnLeave, startRoleManagerJobs } from "./modules/utility/roleManager";
import { onVerificationJoin } from "./modules/security/verification";
import { startPlayerReportPosterJob } from "./jobs/playerReportPoster";
import { startProfilePanelPosterJob } from "./jobs/profilePanelPoster";
import { startPlayingNowJob } from "./jobs/playingNowJob";
import { startCommandTimersJob } from "./jobs/commandTimers";
import { startMessageActivityJob } from "./jobs/messageActivity";
import { startEconomyJobs } from "./jobs/economyJobs";
import { startMatchTickerJob } from "./jobs/matchTicker";
import { startDailyPostsJob } from "./jobs/dailyPosts";

import * as logger from "./modules/logging/logger";
import * as auditLogs from "./modules/logging/auditLogs";
import * as restore from "./modules/security/restore";
import * as guardAlt from "./modules/guard/altAlerts";
import * as guardNames from "./modules/guard/nameCleanup";
import * as guardScam from "./modules/guard/scamLinks";
import * as guardActivity from "./modules/guard/activity";
import * as guardBans from "./modules/guard/bans";
import * as channelTools from "./modules/tools/channelTools";
import * as voiceTools from "./modules/tools/voiceTools";
import * as announceTools from "./modules/tools/announceTools";
import * as forumTools from "./modules/tools/forumTools";
import * as roleTools from "./modules/tools/roleTools";
import * as msgTools from "./modules/tools/msgTools";
import * as embedTools from "./modules/tools/embedTools";
import * as buttonPolls from "./modules/tools/buttonPolls";
import * as commandRules from "./modules/tools/commandRules";
import * as upkeep from "./modules/tools/upkeep";
const guard = { alt: guardAlt, names: guardNames, scam: guardScam, activity: guardActivity, bans: guardBans };
import * as antiRaid from "./modules/security/antiRaid";
import * as antiNuke from "./modules/security/antiNuke";
import * as permWatch from "./modules/security/permWatch";
import * as honeypot from "./modules/security/honeypot";
import * as reactionRoles from "./modules/community/reactionRoles";
import * as pollVotes from "./modules/engagement/pollVotes";
import * as joinRoles from "./modules/community/joinRoles";
import * as stickyMessages from "./modules/community/stickyMessages";
import * as starboard from "./modules/community/starboard";
import * as tempChannels from "./modules/community/tempChannels";
import * as voiceActivity from "./modules/community/voiceActivity";
import * as bumpReminder from "./modules/community/bumpReminder";
import * as rolePersistence from "./modules/community/rolePersistence";
import * as inviteTracking from "./modules/community/inviteTracking";
import * as modmail from "./modules/support/modmail";
import * as supportIntake from "./modules/support/supportIntake";
import * as applications from "./modules/support/applications";
import * as channelLocks from "./modules/utility/channelLocks";
import { onChannelChange as lockAutomodOnChannel } from "./modules/utility/channelLockAutomod";
import * as aiChat from "./modules/community/aiChat";
import * as aiModeration from "./modules/moderation/aiModeration";

// Discord.js event listeners aren't wrapped by Express's error handling —
// an exception thrown inside one (or a rejected promise nobody awaited)
// used to crash the whole process. This is the bot-side equivalent of
// apps/api's global Express error handler.
process.on("unhandledRejection", (reason) => {
  console.error("[bot] Unhandled rejection:", reason);
  logError("bot", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[bot] Uncaught exception:", err);
  logError("bot", err);
});

const ACTIVITY_TYPE_MAP: Record<string, ActivityType> = {
  PLAYING: ActivityType.Playing,
  WATCHING: ActivityType.Watching,
  LISTENING: ActivityType.Listening,
  COMPETING: ActivityType.Competing,
  CUSTOM: ActivityType.Custom,
};

// Username/avatar/description changes take effect immediately via the API
// (direct Discord REST calls), but status/activity live on the gateway
// connection itself — only the running bot process can apply those. Polled
// rather than pushed so this works the same whether the API and bot run in
// one process (the default free-tier setup) or as separate services.
async function applyBotPresence(client: Client) {
  const config = await prisma.botConfig.findUnique({ where: { id: "singleton" } });
  if (!config || !client.user) return;

  const activities = config.activityText
    ? [
        {
          name: config.activityType === "CUSTOM" ? "Custom Status" : config.activityText,
          type: ACTIVITY_TYPE_MAP[config.activityType] ?? ActivityType.Playing,
          state: config.activityType === "CUSTOM" ? config.activityText : undefined,
        },
      ]
    : [];

  client.user.setPresence({ status: (config.statusType as PresenceStatusData) ?? "online", activities });
}

// Dashboard "online/offline" indicator and the status-channel embed both
// read this instead of pinging the gateway directly — same polled-not-pushed
// reasoning as applyBotPresence above, works whether the bot and API share
// a process or not. The API treats anything older than 60s as offline.
//
// Also clears deployingSince (see scripts/mark-deploying.js) on every tick,
// not just the first one after a restart — during a real deploy the OLD
// instance is usually still running and heartbeating right up until Render
// swaps traffic to the new one, so its very next heartbeat (within ~20s)
// clears the "Updating" flag almost immediately, which is correct: nothing
// was actually down. If there's no old instance still alive (first-ever
// deploy, or it already crashed), the flag simply stays set until this new
// instance's own first heartbeat clears it — which is exactly when
// "Updating" should turn back into "Online".
async function sendHeartbeat(client: Client) {
  if (!client.user) return;
  await prisma.botConfig
    .upsert({
      where: { id: "singleton" },
      create: { id: "singleton", lastHeartbeatAt: new Date(), deployingSince: null },
      update: { lastHeartbeatAt: new Date(), deployingSince: null },
    })
    .catch((err) => logError("bot", err));
}

export { commands } from "./commands";
export { isLeader } from "./lib/leader";
export { renderProfile } from "./modules/leveling/profile";
export { postProfilePanel } from "./jobs/profilePanelPoster";
export { postShopPanel } from "./jobs/economyJobs";
export { forgetEconomyPlus } from "./lib/economyPlus";
// Re-exported so apps/api's "Resend Now" button can repost a sticky through
// the exact same guarded delete+send logic the bot itself uses, instead of
// a separate raw REST call that the bot's in-memory duplicate-post guards
// (justPosted/inFlight) have no way to see.
export { forceRepost as forceStickyRepost } from "./modules/community/stickyMessages";
// Re-exported so apps/api's "Publish Now" button can send a queued
// announcement through the bot's own live gateway client instead of a
// separate raw REST call.
export { publishAnnouncement } from "./jobs/announcementPoster";
// Re-exported so apps/api's "Stop Now" button can render the exact same
// final-results embed the bot's own pollCloser job builds, instead of
// duplicating that logic or waiting for the next minute's cron tick.
export { renderPollEmbed, announcePollClosed } from "./modules/engagement/pollVotes";
// Re-exported so apps/api's Rules Gate settings save can post/repost the
// panel immediately instead of waiting up to a minute for the catch-up cron.
export { postRulesGatePanel } from "./jobs/rulesGatePoster";
export { refreshReactionRolePanel } from "./jobs/reactionRolePoster";
export { refreshRolePanel } from "./jobs/rolePanelPoster";
export { bumpRulesVersion } from "./modules/security/rulesGate";
export { refreshBumpStatus, sendBumpStatusNow } from "./lib/bumpStatus";
export { checkStreamerNow, sendTestAlert } from "./modules/community/goLive";
export { removeSlot as removeStreamSlot, updateSchedule, calendarHowTo } from "./modules/stream/schedule";
// Re-exported so the dashboard's Post settings preview draws the real calendar picture.
export { renderScheduleCalendar } from "./modules/stream/scheduleCalendar";
export { postClipOfTheWeek } from "./modules/stream/clips";
export { forgetChatCommands, runChatCommandFrom } from "./lib/chatCommands";
export { canChat as streamAccountCanChat } from "./modules/stream/accounts";
export { finishConnect, startConnect, disconnect as disconnectStreamAccount, setTitle as setStreamTitle, subscribeKickEvents, platformKeys as streamAccountKeys, redirectUri as streamRedirectUri, apiBase } from "./modules/stream/accounts";
export { verifyKickSignature, handleKickEvent } from "./modules/stream/kickEvents";
export { sendCountdown, forceBoard, pickViewerOfTheWeek, topViewers, refreshClipChannels } from "./modules/stream/growth";
export { pollFriends, raidTargets } from "./modules/stream/friends";
export { createRankRoles } from "./modules/stream/ranks";
export { runStreamDeck, streamDeckFace, streamDeckOptions } from "./modules/utility/streamDeck";
// Re-exported so apps/api's Verification settings save can post/repost the
// panel immediately, same reasoning as postRulesGatePanel above.
export { postVerificationPanel, verifyExistingMembers } from "./modules/security/verification";
export { changeRole, changeTimedMany, roleBlockReason, bulkTargets, startBulk, undoBulk, isPowerful, BULK_PICK_MAX, type BulkFilter } from "./modules/utility/roleManager";
// Same reasoning — apps/api's report-settings route posts/reposts the
// "Report a Player" panel immediately on save.
export { postPlayerReportPanel } from "./modules/moderation/playerReports";
// Re-exported so apps/api's Welcome "Send Test" button can post the real
// welcome/goodbye message (exact same render as a live join/leave) to the
// configured channel on demand.
export { sendWelcomeTest } from "./modules/community/welcomeRender";
// Re-exported so apps/api's Weekly Recap "Send Test" button can post the
// exact same embed the Monday cron builds, on demand.
export { postWeeklyRecap } from "./jobs/weeklyRecap";
// Re-exported so apps/api's Birthdays "Send Test" button can announce a
// test birthday for the clicking admin on demand.
export { sendBirthdayTest } from "./jobs/birthdayAnnouncer";
// Re-exported so apps/api's Quote/Question of the Day "Send Test" and
// "Post Now" buttons send through the same code as the daily schedule.
export { sendDailyPost } from "./jobs/dailyPosts";
// Re-exported so apps/api's Honeypot page can post or refresh the channel's
// warning message on save, and show the same numbers the message does.
export { syncHoneypotMessage, getHoneypotStats } from "./modules/security/honeypot";
// Re-exported so apps/api's Matches page can refresh a panel, cancel a match,
// start a season or void a result through the same queue players' clicks use.
export { refreshMatchPanel, deleteMatch, matchRoster, voidMatchResult } from "./modules/matches/flow";
export { cancelRoom, syncMatchmakingPanel } from "./modules/matches/matchmaking";
// Re-exported so apps/api's Tournaments tab can run a tournament.
export { openTournament, tournamentCheckIn, startTournamentNow, setTieWinner, removeTournamentEntry, cancelTournament, deleteTournament, refreshTournament } from "./modules/matches/tournaments";
// Re-exported so apps/api's Playing Now page can post the panel and make roles.
export { syncPlayingNowPanel, createPlayingNowRoles } from "./modules/engagement/playingNow";
export { postApplicationPanelNow } from "./jobs/applicationPanelPoster";
export { sendApplicationToUser } from "./modules/support/applications";
export { postReviewPanel, removeReviewPanel } from "./modules/support/reviews";
export { createJoinLink, deleteJoinLink } from "./modules/support/applicationJoinLinks";
export { syncRaidAlertPanel } from "./modules/community/raidAlerts";
export { syncFindPanel } from "./modules/community/memberTools";
export { syncInbox } from "./modules/moderation/staffTools";
export { syncRobRunBoard, syncPlayersChannel, createPlayersChannel } from "./modules/community/robRun";
export { postIntelPanel } from "./modules/community/gameIntel";
export { sendServerPingTest, postServerPingOptIn } from "./modules/community/robRunPings";
export { robRunPlayers, robRunHeists, robRunServers } from "./lib/gameIntelData";
export { postTimer, refreshTimer, stopTimer, clanServerStart } from "./modules/utility/timerPosts";
export { syncInfoPost, removeInfoPost } from "./modules/utility/infoPosts";
export { syncQuestionnaire, removeQuestionnaire } from "./modules/utility/questionnaires";
export { syncWriteInPoll, removeWriteInPoll } from "./modules/utility/writeInPolls";
export { syncMultiPoll, removeMultiPoll } from "./modules/utility/multiPolls";
export { findYouTubeChannel, socialLinkPreview, shareSocialLink, startTikTokConnect, finishTikTokConnect, testSocialFeed, tiktokReady, tiktokRedirectUri } from "./modules/stream/socialPosts";
export { syncLockAutomod, removeLockAutomod, syncGuildLockAutomod } from "./modules/utility/channelLockAutomod";
export { syncTempPanel } from "./modules/community/tempChannelPanel";
export { logDashboardChange } from "./modules/logging/logger";
export { forgetLoggingConfig } from "./modules/logging/logSink";
export { startLockdown, endLockdown, lockdownState } from "./modules/security/lockdown";
export { restoreThing } from "./modules/security/restore";
export { memberFile, memberAction } from "./modules/moderation/memberFile";
export { forgetGuardConfig } from "./modules/guard/config";
export { forgetTool, saveTool, tool as readTool } from "./lib/toolSettings";
export { broadcastCopies } from "./modules/tools/announceTools";
export { forumList, saveForumTags, runForumDigest } from "./modules/tools/forumTools";
export { roleOrder, saveRoleOrder } from "./modules/tools/roleTools";
export { fillLiveJson, refreshBoard, postBook, embedFromImage } from "./modules/tools/embedTools";
export { postRepeatPoll } from "./modules/tools/buttonPolls";
export { syncAliases, usageReport, commandCatalog } from "./modules/tools/commandRules";
export { healthCheck, fixHealth, makeKit, emojiReport, bulkRole, namingCheck, namingFix, getOnboarding, saveOnboarding, runNightly, buildOwnerReport, sendOwnerReport, type OnboardingInput } from "./modules/tools/upkeep";
export { saveLayout, savedLayout, fixLayout, archivedChannels, unarchiveChannel, quietChannels, archiveChannel } from "./modules/tools/channelTools";
export { runNameCleanup } from "./modules/guard/nameCleanup";
export { inactiveList, startInactiveCleanup, staffBoard, staffBoardEmbed } from "./modules/guard/activity";
export { refreshCommandList, buildCommandList, commandListPosts, commandListSections, COMMAND_SECTIONS, sectionOfCommand } from "./modules/utility/commandList";
export { startBoardSeason, syncBoard } from "./modules/matches/leaderboard";
export { postSocials, removeSocialsPost, buildSocialsPost } from "./modules/stream/socialsPost";

export function startBot() {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildModeration, // audit-log-driven anti-nuke detection
      GatewayIntentBits.DirectMessages, // modmail DM bridge
      GatewayIntentBits.GuildInvites, // invite-use tracking
      GatewayIntentBits.GuildEmojisAndStickers, // audit log: emoji create/update/delete
      GatewayIntentBits.AutoModerationExecution, // what AutoMod caught, for the AutoMod log
      GatewayIntentBits.GuildMessagePolls, // each poll vote, for the poll votes log
      GatewayIntentBits.GuildScheduledEvents, // Interested on events, for the event interest log
    ],
    partials: [Partials.GuildMember, Partials.Message, Partials.Reaction, Partials.Channel],
    // Cap every default cache — without this, discord.js caches every
    // message/user/member it ever sees for the process lifetime, which is
    // the single biggest RAM risk on a 512MB host.
    makeCache: Options.cacheWithLimits({
      MessageManager: 50, // per-channel message cache
      PresenceManager: 0, // don't cache presences at all — not used by any module
      ReactionManager: 50,
      GuildMemberManager: 500, // per-guild member cache
      UserManager: 1000,
    }),
    sweepers: {
      ...Options.DefaultSweeperSettings,
      messages: { interval: 3600, lifetime: 1800 }, // sweep hourly, drop messages >30min old
    },
  });

  client.commands = commands;
  // Paid plans: the bot owner's own servers always have every plan.
  setGuildOwnerLookup((guildId) => client.guilds.cache.get(guildId)?.ownerId ?? null);

  // Only the active copy acts on Discord events (see lib/leader.ts). During a
  // deploy the old copy keeps its connection but stops answering, so nothing
  // is posted twice. Connection events still go through on every copy.
  const ALWAYS = new Set<string>([
    Events.ClientReady, "ready", Events.Error, Events.Warn, Events.Debug, Events.Invalidated, Events.CacheSweep,
    Events.ShardReady, Events.ShardResume, Events.ShardDisconnect, Events.ShardError, Events.ShardReconnecting,
  ]);
  const realEmit = client.emit.bind(client) as (event: string | symbol, ...args: unknown[]) => boolean;
  client.emit = ((event: string | symbol, ...args: unknown[]) => {
    if (typeof event === "string" && !ALWAYS.has(event) && !isLeader()) return false;
    return realEmit(event, ...args);
  }) as typeof client.emit;
  startLeaderLoop();

  client.once("ready", async (c) => {
    console.log(`[bot] Logged in as ${c.user.tag}`);
    await takeLeadership();

    registerCommands()
      .then(({ count, scope }) => console.log(`[bot] Registered ${count} slash command(s) ${scope}.`))
      .catch((err) => console.error("[bot] Failed to auto-register slash commands on boot:", err));

    startEventReminderJob(c);
    startMemberSave(c);
    extra.startTimeoutWatch(c);
    extra.startWeeklyReport(c);
    void import("./modules/utility/multiPolls").then((m) => m.startMultiPollCloser(c));
    void import("./modules/stream/socialPosts").then((m) => m.startSocialPosts(c));
    startEventSyncJob(c);
    startStatChannelsJob(c);
    startStatusChannelPosterJob(c);
    startStreamPollerJob(c);
    startStreamExtrasJobs(c);
    startStreamGrowthJobs(c);
    startGiveawayEnderJob(c);
    startStickyStopperJob(c);
    startRobRunToolPostJob(c);
    startTimerPostsJob(c);
    startInfoBoardJob(c);
    import("./modules/utility/channelLockAutomod").then((m) => m.syncAllLockAutomod(c)).catch(() => null);
    startGiveawayPosterJob(c);
    startTicketPanelPosterJob(c);
    import("./modules/community/tempChannelPanel").then((m) => m.syncAllTempPanels(c)).catch(() => null);
    startRolePanelPosterJob(c);
    startReactionRolePosterJob(c);
    startPollPosterJob(c);
    startPollCloserJob(c);
    startAnnouncementPosterJob(c);
    import("./modules/squads/squads").then((m) => m.startSquadJob(c)).catch(() => null);
    import("./jobs/eventVoice").then((m) => m.startEventVoiceJob(c)).catch(() => null);
    startAutoPurgeJob(c);
    startBirthdayAnnouncerJob(c);
    startBirthdayPanelPosterJob(c);
    startApplicationPanelPosterJob(c);
    startScheduledMessagesJob(c);
    startModDigestJob(c);
    startWeeklyRecapJob(c);
    startGrowthSnapshotJob(c);
    startBumpReminderJob(c);
    startSuggestionAnalyticsJob(c);
    startRemindersJob(c);
    startMemberMilestonesJob(c);
    startRulesGatePosterJob(c);
    startRulesGateReminderJob(c);
    startVerificationPosterJob(c);
    startVerificationReminderJob(c);
    startRoleManagerJobs(c);
    startPlayerReportPosterJob(c);
    startMatchTickerJob(c);
    startDailyPostsJob(c);
    honeypot.startHoneypotMessageJob(c);
    startProfilePanelPosterJob(c);
    startPlayingNowJob(c);
    startCommandTimersJob(c);
    import("./lib/chatCommands").then((m) => m.startChatTimersJob()).catch(() => null);
    startMessageActivityJob();
    startEconomyJobs(c);
    import("./modules/community/alertSnooze").then((m) => m.startSnoozeJob(c)).catch(() => null);
    import("./modules/moderation/staffTools").then((m) => m.startStaffInboxJob(c)).catch(() => null);
    // Server Guard: temp bans, inactive cleanup, weekly staff board, scam list.
    import("./modules/guard/bans").then((m) => m.startTempBanJob(c)).catch(() => null);
    channelTools.startChannelToolJobs(c);
    voiceTools.startVoiceToolJobs(c);
    forumTools.startForumToolJobs(c);
    roleTools.startRoleToolJobs(c);
    embedTools.startEmbedToolJobs(c);
    buttonPolls.startPollJobs(c);
    commandRules.startCommandRuleJobs(c);
    upkeep.startUpkeepJobs(c);
    import("./modules/guard/activity").then((m) => { m.startInactiveJob(c); m.startStaffBoardJob(c); }).catch(() => null);
    import("./modules/guard/scamLinks").then((m) => m.startScamListRefresh()).catch(() => null);
    import("./modules/community/gameIntel").then((m) => m.startGameIntelJobs(c)).catch(() => null);
    import("./modules/community/tempChannels").then((m) => m.startTempChannelSweep(c)).catch(() => null);

    const { primeAllGuildInvites, loadLinkOwners, startInviteRewardJob } = await import("./modules/community/inviteTracking");
    await loadLinkOwners().catch(() => null);
    await primeAllGuildInvites(c);
    startInviteRewardJob(c);

    await applyBotPresence(c);
    setInterval(() => applyBotPresence(c), 30_000);

    await sendHeartbeat(c);
    setInterval(() => sendHeartbeat(c), 20_000);
  });

  // Logs failed Discord actions caused by server setup (Errors page › Setup problems).
  watchSetupProblems(client);
  client.on(interactionCreate.name, interactionCreate.execute);
  client.on(channelLocks.name, channelLocks.execute);
  // Keep Channel Lock AutoMod rules covering only their channel when channels change.
  client.on(Events.ChannelCreate, (ch) => lockAutomodOnChannel(client, ch));
  client.on(Events.ChannelUpdate, (_old, ch) => lockAutomodOnChannel(client, ch as never));
  client.on(Events.ChannelDelete, (ch) => lockAutomodOnChannel(client, ch as never));
  // Restore button: save what deleted roles and channels looked like.
  client.on(Events.ChannelDelete, (ch) => void restore.onChannelDelete(ch).catch(() => null));
  client.on(Events.GuildRoleDelete, (role) => void restore.onRoleDelete(role).catch(() => null));
  client.on(messageCreate.name, messageCreate.execute);
  client.on(Events.MessageCreate, modmail.execute); // DM-only, filters guild messages internally
  client.on(Events.MessageCreate, modmail.handleStaffReply); // guild-only, filters DMs internally
  client.on(Events.MessageCreate, applications.execute); // DM-only, advances an in-progress application draft
  client.on(Events.MessageCreate, supportIntake.execute); // DM-only, flow picker + question chain + DM->ticket relay
  client.on(Events.MessageCreate, supportIntake.handleStaffMessage); // guild-only, ticket channel -> DM relay
  client.on(aiChat.name, aiChat.execute);
  client.on(aiModeration.name, aiModeration.execute);

  // guildMemberAdd has several independent listeners — welcome message,
  // join-role assignment, anti-raid detection, role-persistence restore,
  // and invite-use tracking — each gated by its own module toggle, so
  // discord.js just fires all of them per join.
  client.on(guildMemberAdd.name, guildMemberAdd.execute);
  client.on(joinRoles.name, joinRoles.execute);
  client.on(antiRaid.name, antiRaid.execute);
  client.on(Events.GuildMemberAdd, rolePersistence.onRejoin);
  client.on(Events.GuildMemberAdd, (m) => void applications.giveAcceptedRolesOnJoin(m).catch(() => null));
  client.on(inviteTracking.name, inviteTracking.execute);
  client.on(Events.GuildMemberRemove, inviteTracking.onMemberLeave);
  client.on(Events.InviteCreate, inviteTracking.onInviteCreate);
  client.on(guildMemberRemove.name, guildMemberRemove.execute);
  client.on(Events.GuildMemberRemove, rolePersistence.onLeave);
  client.on(Events.GuildMemberRemove, (m) => void clearTimedOnLeave(m.guild.id, m.id));

  client.on(Events.MessageCreate, stickyMessages.execute);
  client.on(Events.MessageCreate, honeypot.execute);
  client.on(Events.MessageDelete, logger.onMessageDelete);
  client.on(Events.MessageUpdate, logger.onMessageUpdate);
  client.on(Events.GuildMemberAdd, logger.onMemberAdd);
  client.on(Events.GuildMemberAdd, guildMemberAdd.onMemberJoin);
  client.on(Events.GuildMemberAdd, (m) => void onVerificationJoin(m).catch(() => null));
  // Outpost Gaming store: a buyer joining the store's server gets their customer roles straight away.
  client.on(Events.GuildMemberAdd, (m) => { if (!m.user.bot) void notifyStoreJoin(m.guild.id, m.id).catch(() => null); });
  client.on(Events.GuildMemberRemove, logger.onMemberRemove);
  client.on(Events.GuildMemberUpdate, logger.onMemberUpdate);
  client.on(Events.VoiceStateUpdate, logger.onVoiceStateUpdate);
  client.on(Events.UserUpdate, logger.onUserUpdate);
  // Server Guard
  client.on(Events.GuildMemberAdd, (m) => void guard.alt.onMemberJoinAlt(m).catch(() => null));
  client.on(Events.GuildMemberAdd, (m) => void guard.names.onMemberNameJoin(m).catch(() => null));
  client.on(Events.GuildMemberUpdate, (o, m) => void guard.names.onMemberNameUpdate(o, m).catch(() => null));
  client.on(Events.GuildMemberUpdate, (o, m) => void roleTools.onRolesChanged(o, m).catch(() => null));
  client.on(Events.UserUpdate, (o, u) => void guard.names.onUserNameUpdate(o, u).catch(() => null));
  client.on(Events.MessageCreate, (msg) => void guard.scam.onMessageScam(msg).catch(() => null));
  client.on(Events.MessageCreate, guard.activity.onMessageActivity);
  client.on(Events.VoiceStateUpdate, guard.activity.onVoiceActivity);
  client.on(Events.GuildBanAdd, (b) => void guard.bans.onBanAdd(b).catch(() => null));
  client.on(Events.GuildBanRemove, (b) => void guard.bans.onBanRemove(b).catch(() => null));
  client.on(Events.ChannelUpdate, logger.onChannelUpdate);
  client.on(Events.ChannelUpdate, (o, ch) => { if (!o.isDMBased() && !ch.isDMBased()) channelTools.onChannelMoved(o, ch); });
  client.on(Events.MessageCreate, (m) => void channelTools.onMessageAutoThread(m).catch(() => null));
  client.on(Events.MessageCreate, (m) => void announceTools.onMessageAnnounce(m).catch(() => null));
  client.on(Events.MessageUpdate, (o, m) => void announceTools.onMessageAnnounceEdit(o, m).catch(() => null));
  client.on(Events.MessageDelete, (m) => void announceTools.onMessageAnnounceDelete(m).catch(() => null));
  client.on(Events.MessageBulkDelete, logger.onMessageBulkDelete);
  client.on(Events.MessageCreate, (m) => void logger.onMessageCreate(m).catch(() => null));
  client.on(Events.MessageCreate, (m) => void saveMessage(m).catch(() => null));
  client.on(Events.AutoModerationActionExecution, (e) => rememberAutoModHit(e));
  // The 15 logs added 2026-12-22 (extraLogs.ts).
  client.on(Events.MessageCreate, (m) => void extra.onMassMention(m).catch(() => null));
  client.on(Events.GuildMemberUpdate, (o, m) => void extra.onTimeoutChange(o, m).catch(() => null));
  client.on(Events.GuildMemberUpdate, (o, m) => void extra.onOnboardingChange(o, m).catch(() => null));
  client.on(Events.GuildMemberUpdate, (o, m) => void extra.onServerProfileChange(o, m).catch(() => null));
  client.on(Events.UserUpdate, (o, u) => void extra.onServerTagChange(o, u).catch(() => null));
  client.on(Events.VoiceChannelEffectSend, (e) => void extra.onVoiceEffect(e).catch(() => null));
  client.on(Events.Raw, (p: { t?: string | null; d?: unknown }) => void extra.onRawPacket(client, p).catch(() => null));
  client.on(Events.MessagePollVoteAdd, (a, u) => void extra.onPollVote(a, u, true).catch(() => null));
  client.on(Events.MessagePollVoteRemove, (a, u) => void extra.onPollVote(a, u, false).catch(() => null));
  client.on(Events.GuildScheduledEventUserAdd, (e, u) => void extra.onEventInterest(e, u, true).catch(() => null));
  client.on(Events.GuildScheduledEventUserRemove, (e, u) => void extra.onEventInterest(e, u, false).catch(() => null));
  client.on(Events.ThreadMembersUpdate, (a, r, t) => void extra.onThreadMembers(a, r, t).catch(() => null));
  client.on(Events.ThreadUpdate, (o, t) => void extra.onThreadArchiveChange(o, t).catch(() => null));
  client.on(Events.MessageUpdate, (o, m) => void extra.onAnnouncePublish(o, m).catch(() => null));
  client.on(Events.MessageReactionAdd, (r, u) => void logger.onReactionAdd(r, u).catch(() => null));
  client.on(Events.MessageReactionRemove, (r, u) => void logger.onReactionRemove(r, u).catch(() => null));
  client.on(Events.GuildMemberAdd, (m) => void saveMember(m).catch(() => null));
  client.on(Events.GuildMemberUpdate, (o, m) => void onMemberChanged(o, m).catch(() => null));
  client.on(Events.MessageReactionRemoveAll, (m, r) => void logger.onReactionRemoveAll(m, r).catch(() => null));
  client.on(Events.MessageReactionRemoveEmoji, (r) => void logger.onReactionRemoveEmoji(r).catch(() => null));
  client.on(Events.ThreadCreate, (t, n) => void logger.onThreadCreate(t, n).catch(() => null));
  client.on(Events.ThreadCreate, (t, n) => void forumTools.onForumThreadCreate(t, n).catch(() => null));
  client.on(Events.ChannelPinsUpdate, (ch) => void msgTools.onPinsUpdate(ch).catch(() => null));
  client.on(Events.MessageCreate, (m) => upkeep.onMessageStats(m));
  client.on(Events.MessageReactionAdd, (r) => upkeep.onReactionStats(r));
  client.on(Events.GuildMemberAdd, (m) => upkeep.onMemberJoinLeave(m, true));
  client.on(Events.GuildMemberRemove, (m) => upkeep.onMemberJoinLeave(m, false));
  client.on(Events.InteractionCreate, (i) => void logger.onInteraction(i).catch(() => null));
  // Roles, channels, bans, kicks, the server, emojis, invites, webhooks…: from the audit log, with who and what changed.
  client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => void auditLogs.execute(entry, guild).catch(() => null));
  client.on(Events.VoiceStateUpdate, tempChannels.execute);
  client.on(Events.VoiceStateUpdate, voiceActivity.execute);
  client.on(Events.VoiceStateUpdate, (o, s) => void voiceTools.onVoiceTools(o, s).catch(() => null));
  client.on(bumpReminder.name, bumpReminder.execute);
  client.on(Events.MessageUpdate, bumpReminder.onUpdate);

  client.on(Events.MessageReactionAdd, reactionRoles.onReactionAdd);
  client.on(Events.MessageReactionRemove, reactionRoles.onReactionRemove);
  client.on(Events.MessageReactionAdd, pollVotes.onReactionAdd);
  client.on(Events.MessageReactionRemove, pollVotes.onReactionRemove);
  client.on(Events.MessageReactionAdd, starboard.execute);
  client.on(Events.MessageReactionRemove, starboard.onReactionRemove);
  client.on(Events.MessageReactionAdd, (r, u) => void import("./modules/community/memberTools").then((m) => m.onSaveReaction(r, u)).catch(() => null));

  client.on(Events.GuildAuditLogEntryCreate, antiNuke.execute);
  client.on(Events.GuildAuditLogEntryCreate, permWatch.execute);

  client.login(process.env.DISCORD_TOKEN).catch((err) => {
    // Don't let a bad/missing token bring down the whole process — this
    // matters most in the merged single-service deploy, where the API
    // (and its /health endpoint) must keep serving even if the bot can't
    // log in yet.
    console.error("[bot] Failed to log in — check DISCORD_TOKEN:", err.message);
  });

  return client;
}

declare module "discord.js" {
  interface Client {
    commands: typeof commands;
  }
}

// Standalone entrypoint (npm run dev:bot). When merging into apps/api on a
// single free-tier service instead, import { startBot } there and skip
// running this file directly.
if (require.main === module) {
  startBot();
}

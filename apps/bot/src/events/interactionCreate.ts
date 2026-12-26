import { Events, Interaction } from "discord.js";
import { logError, prisma } from "@spartacus/db";
import { isModuleEnabled } from "../lib/moduleGate";
import { commands } from "../commands";
import { cleanLockRoleIds, lockAllows } from "@spartacus/shared";

export const name = Events.InteractionCreate;

// Buttons and menus fail with Discord's bare "This interaction failed" if a
// handler throws, so they get a real reply and land on the Errors page.
export async function execute(interaction: Interaction) {
  try {
    await route(interaction);
  } catch (err) {
    console.error("[interaction] failed:", err);
    logError("bot", err, interaction.guildId ?? undefined);
    if (!interaction.isRepliable()) return;
    const payload = { content: "Something went wrong with that.", ephemeral: true };
    await (interaction.replied || interaction.deferred ? interaction.followUp(payload) : interaction.reply(payload)).catch(() => null);
  }
}

async function route(interaction: Interaction) {
  // Suggestions while someone types a command option (like /intel search).
  if (interaction.isAutocomplete()) {
    let command = commands.get(interaction.commandName);
    if (!command && interaction.guildId) {
      const { tool } = await import("../lib/toolSettings");
      const alias = (await tool(interaction.guildId, "cmdAliases")).aliases.find((a) => a.alias === interaction.commandName);
      if (alias) command = commands.get(alias.command);
    }
    if (!command?.autocomplete || !interaction.guildId) return void (await interaction.respond([]).catch(() => null));
    if (command.moduleKey && !(await isModuleEnabled(interaction.guildId, command.moduleKey))) return void (await interaction.respond([]).catch(() => null));
    await command.autocomplete(interaction);
    return;
  }

  // These two happen in a DM (the appeal button/modal live on a DM the bot
  // sent), so they must be handled before the guild-only gate below.
  if (interaction.isButton() && interaction.customId.startsWith("appeal:start:")) {
    const caseId = interaction.customId.split(":")[2];
    const { handleAppealStart } = await import("../modules/moderation/appeals");
    await handleAppealStart(interaction, caseId);
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith("appealmodal:")) {
    const caseId = interaction.customId.split(":")[1];
    const { handleAppealModalSubmit } = await import("../modules/moderation/appeals");
    await handleAppealModalSubmit(interaction, caseId);
    return;
  }

  // Reviews: the button, the star picker and the question pop-up. The
  // application review is asked in a DM, so this sits before the guild gate.
  if ((interaction.isButton() && interaction.customId.startsWith("rv:")) || (interaction.isModalSubmit() && interaction.customId.startsWith("rvm:"))) {
    const { handleReview } = await import("../modules/support/reviews");
    await handleReview(interaction);
    return;
  }

  // Economy Hub: the shop, its panel, and loot crates.
  if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith("eshop:")) {
    const shop = await import("../modules/economy/shop");
    if (interaction.isButton() && interaction.customId.startsWith("eshop:panel:")) await shop.handleShopPanel(interaction);
    else await shop.handleShopComponent(interaction);
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith("ecrate:")) {
    const { handleCrateButton } = await import("../modules/economy/crates");
    await handleCrateButton(interaction);
    return;
  }

  // Profile Cards: Edit my card, Compare, and the edit menu.
  if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isUserSelectMenu() || interaction.isModalSubmit()) && interaction.customId.startsWith("pcard:")) {
    const { handleProfileComponent } = await import("../modules/leveling/profile");
    await handleProfileComponent(interaction);
    return;
  }

  // Game Stats: the Log stats menu, its modals, and staff approvals.
  if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && interaction.customId.startsWith("gstat:")) {
    const { handleGameStatsComponent } = await import("../modules/leveling/gameStats");
    await handleGameStatsComponent(interaction);
    return;
  }

  // Stream Extras: the vote button on a posted clip.
  if (interaction.isButton() && interaction.customId.startsWith("clipv:")) {
    const { handleClipVote } = await import("../modules/stream/clips");
    await handleClipVote(interaction);
    return;
  }

  // Stream Growth: stream pings, the /prestream checklist and game nights.
  // Stream Schedule: the day buttons, "Pick a day…" and Remind me.
  if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith("sched:")) {
    await (await import("../modules/stream/scheduleButtons")).handleScheduleInteraction(interaction);
    return;
  }
  if (interaction.isButton() && interaction.customId.startsWith("sg:")) {
    if (interaction.customId === "sg:ping") await (await import("../modules/stream/growth")).handlePingButton(interaction);
    else if (interaction.customId.startsWith("sg:pre:")) await (await import("../commands/stream/prestream")).handlePrestreamButton(interaction);
    else if (interaction.customId.startsWith("sg:gn:")) await (await import("../modules/stream/gameNight")).handleGameNightButton(interaction);
    return;
  }

  // /golive setup: the step-by-step Going Live wizard.
  if ((interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit()) && interaction.customId.startsWith("glw:")) {
    const { handleGoLiveSetup } = await import("../modules/community/goLiveSetup");
    await handleGoLiveSetup(interaction);
    return;
  }

  if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith("tvcp:")) {
    const { handleTempPanel } = await import("../modules/community/tempChannelPanel");
    await handleTempPanel(interaction);
    return;
  }

  if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && /^tvcm?:/.test(interaction.customId)) {
    const { handleTempChannelControl } = await import("../modules/community/tempChannelControls");
    await handleTempChannelControl(interaction);
    return;
  }

  if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && interaction.customId.startsWith("srvsetup:")) {
    const { handleServerSetupInteraction } = await import("../modules/setup/serverSetupCommand");
    await handleServerSetupInteraction(interaction);
    return;
  }

  if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && /^match(rank|draft|score|name|setup)?:/.test(interaction.customId)) {
    if (!interaction.guildId || !(await isModuleEnabled(interaction.guildId, "MATCHES"))) {
      await interaction.reply({ content: "⚠️ Matches is disabled for this server.", ephemeral: true });
      return;
    }
    if (interaction.isButton() && interaction.customId.startsWith("matchsetup:")) {
      const { handleServerSetup } = await import("../modules/matches/serverSetup");
      await handleServerSetup(interaction);
      return;
    }
    const { handleMatchButton, handleMatchDraft, handleMatchName, handleMatchRank, handleMatchScore } = await import("../modules/matches/flow");
    if (interaction.isButton()) await handleMatchButton(interaction);
    else if (interaction.isModalSubmit()) await (interaction.customId.startsWith("matchname:") ? handleMatchName(interaction) : handleMatchScore(interaction));
    else if (interaction.customId.startsWith("matchrank:")) await handleMatchRank(interaction);
    else await handleMatchDraft(interaction);
    return;
  }

  if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && /^raid(ask|where)?:/.test(interaction.customId)) {
    if (!interaction.guildId || !(await isModuleEnabled(interaction.guildId, "RAID_ALERTS"))) {
      await interaction.reply({ content: "⚠️ Alert Buttons is turned off in this server.", ephemeral: true });
      return;
    }
    const { handleRaidAlert } = await import("../modules/community/raidAlerts");
    await handleRaidAlert(interaction);
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith("mtool:")) {
    if (!interaction.guildId || !(await isModuleEnabled(interaction.guildId, "MEMBER_TOOLS"))) {
      await interaction.reply({ content: "⚠️ Member Tools is turned off in this server.", ephemeral: true });
      return;
    }
    const { handleMemberTool } = await import("../modules/community/memberTools");
    await handleMemberTool(interaction);
    return;
  }

  // ✏️ Update on server info posts, and on count-up timers.
  if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith("ipost:")) {
    const { handleInfoPost } = await import("../modules/utility/infoPosts");
    await handleInfoPost(interaction);
    return;
  }
  // Applications: the reason pop-up for Accept / Deny / Confirm / Overrule.
  if (interaction.isModalSubmit() && interaction.customId.startsWith("appwhy:")) {
    const [, id, action] = interaction.customId.split(":");
    const { handleApplicationReason } = await import("../modules/support/applications");
    await handleApplicationReason(interaction, id, action as "accept" | "deny" | "confirm" | "overrule");
    return;
  }
  // Multi-part Polls: the Vote button, each part's buttons, and the write-your-own pop-up.
  if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith("mp:")) {
    const { handleMultiPoll } = await import("../modules/utility/multiPolls");
    await handleMultiPoll(interaction);
    return;
  }
  // Questionnaires: the Answer button and its pop-up.
  if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith("qn:")) {
    const { handleQuestionnaire } = await import("../modules/utility/questionnaires");
    await handleQuestionnaire(interaction);
    return;
  }
  // Write-in Polls: the answer button, the text pop-up, and the day / time / time-zone picker.
  if ((interaction.isButton() || interaction.isModalSubmit() || interaction.isStringSelectMenu()) && interaction.customId.startsWith("wip:")) {
    const { handleWriteInPoll } = await import("../modules/utility/writeInPolls");
    await handleWriteInPoll(interaction);
    return;
  }
  if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.customId.startsWith("tmr:")) {
    const { handleTimerButton } = await import("../modules/utility/timerPosts");
    await handleTimerButton(interaction);
    return;
  }

  if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && interaction.customId.startsWith("gi:")) {
    if (!interaction.guildId || !(await isModuleEnabled(interaction.guildId, "GAME_INTEL"))) {
      await interaction.reply({ content: "⚠️ Game Tools is turned off in this server.", ephemeral: true });
      return;
    }
    const { handleGameIntel } = await import("../modules/community/gameIntel");
    await handleGameIntel(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && interaction.customId.startsWith("restore:")) {
    const { handleRestoreButton } = await import("../modules/security/restore");
    await handleRestoreButton(interaction);
    return;
  }
  // Read-only posts: "Make a suggestion post" (also pressed from a DM).
  if (interaction.isButton() && interaction.customId.startsWith("rop:new:")) {
    const { handleReadOnlyButton } = await import("../modules/tools/readOnlyPosts");
    await handleReadOnlyButton(interaction);
    return;
  }
  if (interaction.isModalSubmit() && interaction.customId.startsWith("rop:m:")) {
    const { handleReadOnlyModal } = await import("../modules/tools/readOnlyPosts");
    await handleReadOnlyModal(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && interaction.customId === "rrt:sug") {
    const { handleRobRunToolButton } = await import("../modules/tools/robRunToolPosts");
    await handleRobRunToolButton(interaction);
    return;
  }
  if (interaction.isModalSubmit() && interaction.inGuild() && interaction.customId === "rrt:sugm") {
    const { handleRobRunToolModal } = await import("../modules/tools/robRunToolPosts");
    await handleRobRunToolModal(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && interaction.customId.startsWith("galt:")) {
    const { handleAltButton } = await import("../modules/guard/altAlerts");
    await handleAltButton(interaction);
    return;
  }
  // Server tools: Message tools menu, /channels check, archived channels.
  if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isChannelSelectMenu()) && interaction.inGuild() && interaction.customId.startsWith("mtx:")) {
    const { handleMessageToolComponent } = await import("../modules/tools/messageTools");
    await handleMessageToolComponent(interaction);
    return;
  }
  if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.inGuild() && interaction.customId.startsWith("chtool:")) {
    const { handleChannelToolComponent } = await import("../commands/utility/channels");
    await handleChannelToolComponent(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && (interaction.customId.startsWith("vq:") || interaction.customId.startsWith("vk:"))) {
    const voiceTools = await import("../modules/tools/voiceTools");
    await (interaction.customId.startsWith("vq:") ? voiceTools.handleQueueButton(interaction) : voiceTools.handleVoteKickButton(interaction));
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && /^(rd|tr):/.test(interaction.customId)) {
    const a = await import("../modules/tools/announceTools");
    await (interaction.customId.startsWith("rd:") ? a.handleReadButton(interaction) : a.handleTranslateButton(interaction));
    return;
  }
  if ((interaction.isButton() || interaction.isModalSubmit()) && interaction.inGuild() && interaction.customId.startsWith("apv:")) {
    const { handleApprovalComponent } = await import("../modules/tools/announceTools");
    await handleApprovalComponent(interaction);
    return;
  }
  if (interaction.isModalSubmit() && interaction.inGuild() && interaction.customId.startsWith("ann:")) {
    const { handleAnnounceModal } = await import("../commands/utility/announce");
    await handleAnnounceModal(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && interaction.customId.startsWith("fpost:")) {
    const { handleForumPostButton } = await import("../modules/tools/forumTools");
    await handleForumPostButton(interaction);
    return;
  }
  if ((interaction.isChannelSelectMenu() || interaction.isModalSubmit()) && interaction.inGuild() && interaction.customId.startsWith("fmake:")) {
    const { handleForumMake } = await import("../modules/tools/forumTools");
    await handleForumMake(interaction);
    return;
  }
  if (interaction.isStringSelectMenu() && interaction.inGuild() && interaction.customId === "rclean:del") {
    const { handleRoleCleanupSelect } = await import("../commands/utility/roles");
    await handleRoleCleanupSelect(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && interaction.customId.startsWith("pingreq:")) {
    const { handlePingRequestButton } = await import("../modules/tools/roleTools");
    await handlePingRequestButton(interaction);
    return;
  }
  if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.inGuild() && interaction.customId.startsWith("bp:")) {
    const { handlePollComponent } = await import("../modules/tools/buttonPolls");
    await handlePollComponent(interaction);
    return;
  }
  if (interaction.isModalSubmit() && interaction.inGuild() && interaction.customId.startsWith("bpsug:")) {
    const { handleSuggestModal } = await import("../modules/tools/buttonPolls");
    await handleSuggestModal(interaction);
    return;
  }
  if (interaction.isModalSubmit() && interaction.inGuild() && interaction.customId.startsWith("ecform:")) {
    const { handleEmbedFormSubmit } = await import("../modules/community/embedActions");
    await handleEmbedFormSubmit(interaction);
    return;
  }
  if ((interaction.isStringSelectMenu() && interaction.customId.startsWith("ebook:")) || (interaction.isButton() && interaction.customId.startsWith("ebookp:"))) {
    const { handleBookInteraction } = await import("../modules/tools/embedTools");
    await handleBookInteraction(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && interaction.customId.startsWith("upk:")) {
    const { handleUpkeepButton } = await import("../commands/utility/upkeep");
    await handleUpkeepButton(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && interaction.customId.startsWith("cmdok:")) {
    const { handleApprovalButton } = await import("../modules/tools/commandRules");
    await handleApprovalButton(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && interaction.customId.startsWith("msgrep:")) {
    const { handleReplaceButton } = await import("../commands/utility/msg");
    await handleReplaceButton(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && interaction.customId.startsWith("repost:")) {
    const { handleRepostButton } = await import("../modules/tools/msgTools");
    await handleRepostButton(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && interaction.customId.startsWith("carch:")) {
    const { handleArchiveButton } = await import("../modules/tools/channelTools");
    await handleArchiveButton(interaction);
    return;
  }
  if (interaction.isButton() && interaction.inGuild() && interaction.customId === "lockdown:end") {
    const { handleLockdownButton } = await import("../modules/security/lockdown");
    await handleLockdownButton(interaction);
    return;
  }
  if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && interaction.customId.startsWith("stool:")) {
    if (!interaction.guildId || !(await isModuleEnabled(interaction.guildId, "STAFF_TOOLS"))) {
      await interaction.reply({ content: "⚠️ Staff Tools is turned off in this server.", ephemeral: true });
      return;
    }
    const { handleStaffTool } = await import("../modules/moderation/staffTools");
    await handleStaffTool(interaction);
    return;
  }

  if ((interaction.isButton() || interaction.isStringSelectMenu() || interaction.isModalSubmit()) && /^(pn|pnset|pnnote)(:|$)/.test(interaction.customId)) {
    if (!interaction.guildId || !(await isModuleEnabled(interaction.guildId, "PLAYING_NOW"))) {
      await interaction.reply({ content: "⚠️ Playing Now is turned off in this server.", ephemeral: true });
      return;
    }
    const { handlePlayingNow } = await import("../modules/engagement/playingNow");
    await handlePlayingNow(interaction);
    return;
  }

  if (interaction.isButton() && /^cmdb(role)?:/.test(interaction.customId)) {
    const { handleCommandButton } = await import("../modules/community/customSlashCommands");
    await handleCommandButton(interaction);
    return;
  }

  if (interaction.isButton() && interaction.customId === "bump:dm") {
    const { handleBumpButton } = await import("../modules/community/bumpReminder");
    await handleBumpButton(interaction);
    return;
  }

  // Team invites are answered in a DM, so they come before the server-only check below.
  if (interaction.isButton() && interaction.customId.startsWith("mminvite:")) {
    const { handleTeamInvite } = await import("../modules/matches/matchmaking");
    await handleTeamInvite(interaction);
    return;
  }

  if ((interaction.isButton() || interaction.isAnySelectMenu() || interaction.isModalSubmit()) && /^mm[a-z]*:/.test(interaction.customId)) {
    if (!interaction.guildId || !(await isModuleEnabled(interaction.guildId, "MATCHES"))) {
      await interaction.reply({ content: "⚠️ Matchmaking is disabled for this server.", ephemeral: true });
      return;
    }
    const { handleMatchmaking } = await import("../modules/matches/matchmaking");
    await handleMatchmaking(interaction);
    return;
  }

  if (interaction.isButton() && interaction.customId === "verify:click") {
    const { handleVerifyButton } = await import("../modules/security/verification");
    await handleVerifyButton(interaction);
    return;
  }

  // verify:cap:<token>:<choice> — an answer on the verification captcha.
  if (interaction.isButton() && interaction.customId.startsWith("verify:cap:")) {
    const [, , token, choice] = interaction.customId.split(":");
    const { handleCaptchaAnswer } = await import("../modules/security/verification");
    await handleCaptchaAnswer(interaction, token, Number(choice));
    return;
  }

  if (interaction.isButton() && interaction.customId === "playerreport:open") {
    if (!interaction.guildId || !(await isModuleEnabled(interaction.guildId, "PLAYER_REPORTS"))) {
      await interaction.reply({ content: "⚠️ Player Reports is disabled for this server.", ephemeral: true });
      return;
    }
    const { handlePlayerReportPanelButton } = await import("../modules/moderation/playerReports");
    await handlePlayerReportPanelButton(interaction);
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId === "playerreportmodal") {
    if (!interaction.guildId || !(await isModuleEnabled(interaction.guildId, "PLAYER_REPORTS"))) {
      await interaction.reply({ content: "⚠️ Player Reports is disabled for this server.", ephemeral: true });
      return;
    }
    const { handlePlayerReportModalSubmit } = await import("../modules/moderation/playerReports");
    await handlePlayerReportModalSubmit(interaction);
    return;
  }

  if (
    interaction.isButton() &&
    (interaction.customId.startsWith("report:claim:") ||
      interaction.customId.startsWith("report:resolve:") ||
      interaction.customId.startsWith("report:close:"))
  ) {
    const [, action, reportId] = interaction.customId.split(":");
    const { handleReportClaim, handleReportResolve, handleReportClose } = await import("../modules/moderation/playerReports");
    if (action === "claim") await handleReportClaim(interaction, reportId);
    else if (action === "resolve") await handleReportResolve(interaction, reportId);
    else await handleReportClose(interaction, reportId);
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith("access:approve:")) {
    const requestId = interaction.customId.split(":")[2];
    const { handleAccessApprove } = await import("../modules/owner/accessRequests");
    await handleAccessApprove(interaction, requestId);
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith("access:deny:")) {
    const requestId = interaction.customId.split(":")[2];
    const { handleAccessDeny } = await import("../modules/owner/accessRequests");
    await handleAccessDeny(interaction, requestId);
    return;
  }

  // Support DM Intake's flow-picker and question-answer buttons live in a
  // DM (no guildId), so they're handled here, before the guild-only gate.
  if (interaction.isButton() && interaction.customId.startsWith("suppintake:flow:")) {
    const flowId = interaction.customId.split(":")[2];
    const { handleFlowSelect } = await import("../modules/support/supportIntake");
    await handleFlowSelect(interaction, flowId);
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith("suppintake:choice:")) {
    const parts = interaction.customId.split(":");
    const { handleChoiceAnswer } = await import("../modules/support/supportIntake");
    await handleChoiceAnswer(interaction, parts[2], parts[3]);
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith("suppintake:server:")) {
    const guildId = interaction.customId.split(":")[2];
    const { handleServerSelect } = await import("../modules/support/supportIntake");
    await handleServerSelect(interaction, guildId);
    return;
  }

  // Applications' Start / answer / Skip / Cancel components live in the
  // applicant's DM (no guildId); the draft says which server it's for.
  if ((interaction.isButton() || interaction.isStringSelectMenu()) && interaction.customId.startsWith("appdm:")) {
    const { handleApplicationDmComponent } = await import("../modules/support/applications");
    await handleApplicationDmComponent(interaction);
    return;
  }

  // Embed Creator's plain buttons and every select-menu type ship with no
  // action behind them yet (same real limitation Discohook itself has) —
  // this answers with a clear message instead of Discord's own bare
  // "This interaction failed".
  if ((interaction.isButton() || interaction.isAnySelectMenu()) && interaction.customId.startsWith("ecnoop:")) {
    await interaction.reply({ content: "This component isn't connected to an action yet.", ephemeral: true });
    return;
  }

  if (interaction.isButton() && interaction.customId === "honeypot:stats") {
    const { handleHoneypotStats } = await import("../modules/security/honeypot");
    await handleHoneypotStats(interaction);
    return;
  }

  if (interaction.isButton() && interaction.customId.startsWith("ecaction:")) {
    const actionId = interaction.customId.split(":")[1];
    const { handleEmbedButtonAction } = await import("../modules/community/embedActions");
    await handleEmbedButtonAction(interaction, actionId);
    return;
  }

  if (interaction.isAnySelectMenu() && interaction.customId.startsWith("ecaction:")) {
    const actionId = interaction.customId.split(":")[1];
    const { handleEmbedSelectAction } = await import("../modules/community/embedActions");
    await handleEmbedSelectAction(interaction, actionId);
    return;
  }

  if (!interaction.guildId) {
    if (interaction.isChatInputCommand()) await interaction.reply({ content: "This command only works in a server.", ephemeral: true });
    return;
  }

  if (interaction.isMessageContextMenuCommand() && interaction.commandName === "Message tools") {
    const { handleMessageTools } = await import("../modules/tools/messageTools");
    await handleMessageTools(interaction);
    return;
  }

  if (interaction.isMessageContextMenuCommand() && interaction.commandName === "Make Sticky") {
    const { handleMakeSticky } = await import("../modules/community/makeSticky");
    await handleMakeSticky(interaction);
    return;
  }

  if (interaction.isChatInputCommand()) {
    // A Channel Lock restricted to specific slash commands refuses anything
    // else here — interactions can't be "deleted" the way a plain message
    // can, so this is the equivalent gate for them. Only applies once an
    // admin has actually listed commands; a bare slashCommandsOnly lock
    // (empty list) still allows every command, unchanged from before.
    const lock = (await isModuleEnabled(interaction.guildId, "CHANNEL_LOCKS"))
      ? await prisma.channelLock.findUnique({ where: { channelId: interaction.channelId }, select: { slashCommandsOnly: true, allowedCommands: true } })
      : null;
    if (lock?.slashCommandsOnly) {
      // Defensively strip a leading slash here too, in case a lock saved
      // before the dashboard started normalizing this still has one stored.
      const allowedCommands = Array.isArray(lock.allowedCommands)
        ? (lock.allowedCommands as string[]).map((c) => c.replace(/^\//, "").toLowerCase())
        : [];
      if (allowedCommands.length > 0 && !allowedCommands.includes(interaction.commandName)) {
        await interaction.reply({
          content: `⚠️ Only these commands are allowed in this channel: ${allowedCommands.map((c) => `\`/${c}\``).join(", ")}`,
          ephemeral: true,
        });
        return;
      }
    }

    // Independent of everything below — a whole module can stay on while
    // this one specific command (built-in or custom) is switched off from
    // the Moderator → Commands tab.
    const toggle = await prisma.commandToggle.findUnique({
      where: { guildId_commandName: { guildId: interaction.guildId, commandName: interaction.commandName } },
    });
    if (toggle && !toggle.enabled) {
      await interaction.reply({
        content: "⚠️ This command is currently disabled for this server.",
        ephemeral: true,
      });
      return;
    }

    // Role lock (Commands tab): only the picked roles, or the picked role and
    // anyone above it. Admins and the owner always pass.
    const roleLock = toggle ? { minRoleId: toggle.minRoleId, roleIds: cleanLockRoleIds(toggle.roleIds) } : null;
    if (roleLock && (roleLock.minRoleId || roleLock.roleIds.length) && interaction.inCachedGuild()) {
      const member = interaction.member;
      const roles = interaction.guild.roles.cache;
      const allowed = lockAllows(
        roleLock,
        { boss: member.permissions.has("Administrator") || interaction.guild.ownerId === member.id, roleIds: [...member.roles.cache.keys()], topPosition: member.roles.highest.position },
        new Map([...roles.values()].map((r) => [r.id, { position: r.position }])),
      );
      if (!allowed) {
        const list = roleLock.roleIds.filter((id) => roles.has(id));
        const who = list.length ? list.map((id) => `<@&${id}>`).join(", ") : `<@&${roleLock.minRoleId}> and higher`;
        await interaction.reply({ content: `🔒 \`/${interaction.commandName}\` is only for ${who}.`, ephemeral: true, allowedMentions: { parse: [] } });
        return;
      }
    }

    // Short names run the real command; then pause, command channels,
    // cooldowns and two-person approval (Command Rules page).
    const { resolveAlias, commandGate, recordUse } = await import("../modules/tools/commandRules");
    const commandName = await resolveAlias(interaction);
    const command = commands.get(commandName);
    if (await commandGate(interaction, commandName, command)) return;
    recordUse(interaction.guildId, commandName, interaction.user.id);

    if (command) {
      if (command.moduleKey) {
        const enabled = await isModuleEnabled(interaction.guildId, command.moduleKey);
        if (!enabled) {
          await interaction.reply({
            content:
              "⚠️ This feature is currently disabled for this server. An admin can enable it from the Spartacus dashboard.",
            ephemeral: true,
          });
          return;
        }
      }

      try {
        await command.execute(interaction);
      } catch (err) {
        console.error(`[command:${interaction.commandName}] failed:`, err);
        logError("bot", err, interaction.guildId ?? undefined);
        const payload = { content: "Something went wrong running that command.", ephemeral: true };
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp(payload);
        } else {
          await interaction.reply(payload);
        }
      }
      return;
    }

    // The Invite Tracker's command (its name is set on the dashboard).
    const invites = await prisma.inviteTrackerConfig.findUnique({ where: { guildId: interaction.guildId } });
    if (invites && invites.commandName === interaction.commandName) {
      try {
        const { handleInviteCommand } = await import("../modules/community/inviteTracking");
        await handleInviteCommand(interaction, invites);
      } catch (err) {
        console.error(`[invites:${interaction.commandName}] failed:`, err);
        logError("bot", err, interaction.guildId ?? undefined);
        const payload = { content: "Something went wrong running that command.", ephemeral: true };
        if (interaction.replied || interaction.deferred) await interaction.followUp(payload);
        else await interaction.reply(payload);
      }
      return;
    }

    // Not a built-in command — check the dashboard-created custom commands
    // for this guild before giving up.
    const custom = await prisma.customSlashCommand.findUnique({
      where: { guildId_name: { guildId: interaction.guildId, name: interaction.commandName } },
    });
    if (custom) {
      try {
        const { executeCustomCommand } = await import("../modules/community/customSlashCommands");
        await executeCustomCommand(interaction, custom);
      } catch (err) {
        console.error(`[custom-command:${interaction.commandName}] failed:`, err);
        logError("bot", err, interaction.guildId ?? undefined);
        const payload = { content: "Something went wrong running that command.", ephemeral: true };
        if (interaction.replied || interaction.deferred) {
          await interaction.followUp(payload);
        } else {
          await interaction.reply(payload);
        }
      }
      return;
    }

    // Still not found — check the dashboard-created LFG commands, which are
    // also registered as real per-guild slash commands (same mechanism as
    // custom commands above) but live in their own table.
    const lfg = await prisma.lfgCommand.findUnique({
      where: { guildId_trigger: { guildId: interaction.guildId, trigger: interaction.commandName } },
      include: { categories: true },
    });
    if (!lfg) return;

    const lfgModuleEnabled = await isModuleEnabled(interaction.guildId, "LFG");
    if (!lfgModuleEnabled) {
      await interaction.reply({
        content: "⚠️ This feature is currently disabled for this server. An admin can enable it from the Spartacus dashboard.",
        ephemeral: true,
      });
      return;
    }

    try {
      const { handleLfgInteraction } = await import("../modules/community/lfg");
      await handleLfgInteraction(interaction, lfg);
    } catch (err) {
      console.error(`[lfg:${interaction.commandName}] failed:`, err);
      logError("bot", err, interaction.guildId ?? undefined);
      const payload = { content: "Something went wrong running that command.", ephemeral: true };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(payload);
      } else {
        await interaction.reply(payload);
      }
    }
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith("ticketclose:")) {
    const ticketId = interaction.customId.split(":")[1];
    const { handleTicketCloseModal } = await import("../modules/support/tickets");
    await handleTicketCloseModal(interaction, ticketId);
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId.startsWith("pollwritein:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "POLLS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Polls is disabled for this server.", ephemeral: true });
      return;
    }
    const pollId = interaction.customId.split(":")[1];
    const { handleWriteInModalSubmit } = await import("../modules/engagement/pollVotes");
    await handleWriteInModalSubmit(interaction, pollId);
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId === "birthdaysetmodal") {
    const enabled = await isModuleEnabled(interaction.guildId, "BIRTHDAYS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Birthdays is disabled for this server.", ephemeral: true });
      return;
    }
    const { handleBirthdaySetModal } = await import("../modules/community/birthdayPanel");
    await handleBirthdaySetModal(interaction);
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId.startsWith("ticketpanel:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "TICKETS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Tickets is disabled for this server.", ephemeral: true });
      return;
    }
    const panelId = interaction.customId.split(":")[1];
    const { handleOpenTicket } = await import("../modules/support/tickets");
    await handleOpenTicket(interaction, panelId, interaction.values[0]);
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId.startsWith("applicationpanel:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "APPLICATIONS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Applications is disabled for this server.", ephemeral: true });
      return;
    }
    const panelId = interaction.customId.split(":")[1];
    const { handleApplyButton } = await import("../modules/support/applications");
    await handleApplyButton(interaction, panelId);
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId.startsWith("rolepanelselect:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "REACTION_ROLES");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Reaction Roles is disabled for this server.", ephemeral: true });
      return;
    }
    const panelId = interaction.customId.split(":")[1];
    const { handleRolePanelSelect } = await import("../modules/community/rolePanels");
    await handleRolePanelSelect(interaction, panelId);
    return;
  }

  if (!interaction.isButton()) return;

  if (interaction.customId.startsWith("appeal:approve:") || interaction.customId.startsWith("appeal:deny:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "BAN_APPEALS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Ban/Mute Appeals is disabled for this server.", ephemeral: true });
      return;
    }
    const appealParts = interaction.customId.split(":");
    const { handleAppealResolve } = await import("../modules/moderation/appeals");
    await handleAppealResolve(interaction, appealParts[2], appealParts[1] as "approve" | "deny");
    return;
  }

  if (interaction.customId.startsWith("event:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "EVENTS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Event Coordination is disabled for this server.", ephemeral: true });
      return;
    }
    const { handleEventSignupInteraction } = await import("../modules/eventCoordination/handleSignup");
    await handleEventSignupInteraction(interaction);
    return;
  }

  if (interaction.customId.startsWith("squad:")) {
    if (!(await isModuleEnabled(interaction.guildId, "EVENTS"))) {
      await interaction.reply({ content: "⚠️ Events are turned off for this server.", ephemeral: true });
      return;
    }
    const { handleSquadButton } = await import("../modules/squads/squads");
    await handleSquadButton(interaction);
    return;
  }

  if (interaction.customId.startsWith("setuptestmodules:")) {
    const [, action, token] = interaction.customId.split(":");
    const { handleSetupTestModules } = await import("../modules/owner/setupTestModules");
    await handleSetupTestModules(interaction, action, token);
    return;
  }

  if (interaction.customId.startsWith("setuptestserver:confirm:")) {
    const token = interaction.customId.split(":")[2];
    const { handleSetupTestServerConfirm } = await import("../modules/owner/setupTestServer");
    await handleSetupTestServerConfirm(interaction, token);
    return;
  }

  if (interaction.customId.startsWith("setuptestserver:deleteonly:")) {
    const token = interaction.customId.split(":")[2];
    const { handleSetupTestServerDeleteOnly } = await import("../modules/owner/setupTestServer");
    await handleSetupTestServerDeleteOnly(interaction, token);
    return;
  }

  if (interaction.customId.startsWith("setuptestserver:skip:")) {
    const token = interaction.customId.split(":")[2];
    const { handleSetupTestServerSkip } = await import("../modules/owner/setupTestServer");
    await handleSetupTestServerSkip(interaction, token);
    return;
  }

  if (interaction.customId.startsWith("ticketpanel:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "TICKETS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Tickets is disabled for this server.", ephemeral: true });
      return;
    }
    var ticketPanelParts = interaction.customId.split(":");
    const { handleOpenTicket } = await import("../modules/support/tickets");
    await handleOpenTicket(interaction, ticketPanelParts[1], ticketPanelParts[2]);
    return;
  }

  if (interaction.customId.startsWith("poll:writein:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "POLLS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Polls is disabled for this server.", ephemeral: true });
      return;
    }
    const pollId = interaction.customId.split(":")[2];
    const { handleWriteInButton } = await import("../modules/engagement/pollVotes");
    await handleWriteInButton(interaction, pollId);
    return;
  }

  if (interaction.customId.startsWith("poll:lockin:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "POLLS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Polls is disabled for this server.", ephemeral: true });
      return;
    }
    const pollId = interaction.customId.split(":")[2];
    const { handleLockInButton } = await import("../modules/engagement/pollVotes");
    await handleLockInButton(interaction, pollId);
    return;
  }

  if (interaction.customId.startsWith("ticket:")) {
    var ticketParts = interaction.customId.split(":");
    const { handleTicketControl } = await import("../modules/support/tickets");
    await handleTicketControl(interaction, ticketParts[1], ticketParts[2] as "claim" | "close");
    return;
  }

  if (interaction.customId.startsWith("suppintake:ticket:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "SUPPORT_INTAKE");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Support DM Intake is disabled for this server.", ephemeral: true });
      return;
    }
    var suppTicketParts = interaction.customId.split(":");
    const { handleTicketControl: handleSuppTicketControl } = await import("../modules/support/supportIntake");
    await handleSuppTicketControl(interaction, suppTicketParts[2], suppTicketParts[3] as "claim" | "close");
    return;
  }

  if (interaction.customId.startsWith("rolepanel:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "REACTION_ROLES");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Reaction Roles is disabled for this server.", ephemeral: true });
      return;
    }
    var rolePanelParts = interaction.customId.split(":");
    const { handleRolePanelButton } = await import("../modules/community/rolePanels");
    await handleRolePanelButton(interaction, rolePanelParts[1], rolePanelParts[2]);
    return;
  }

  if (interaction.customId.startsWith("welcomewave:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "WELCOME");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Welcome & Goodbye is disabled for this server.", ephemeral: true });
      return;
    }
    const waveParts = interaction.customId.split(":");
    const { handleWave } = await import("../events/guildMemberAdd");
    await handleWave(interaction, waveParts[2]);
    return;
  }

  if (interaction.customId === "birthdaypanel") {
    const enabled = await isModuleEnabled(interaction.guildId, "BIRTHDAYS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Birthdays is disabled for this server.", ephemeral: true });
      return;
    }
    const { handleBirthdayButton } = await import("../modules/community/birthdayPanel");
    await handleBirthdayButton(interaction);
    return;
  }

  if (interaction.customId.startsWith("channellockreveal:")) {
    // No module-disabled guard on purpose — the reveal carries no ability
    // to bypass the lock that triggered it either way.
    const revealParts = interaction.customId.split(":");
    const { handleChannelLockReveal } = await import("../modules/utility/channelLocks");
    await handleChannelLockReveal(interaction, revealParts[1], revealParts[2]);
    return;
  }

  if (interaction.customId.startsWith("applicationpanel:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "APPLICATIONS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Applications is disabled for this server.", ephemeral: true });
      return;
    }
    var applicationPanelParts = interaction.customId.split(":");
    const { handleApplyButton } = await import("../modules/support/applications");
    await handleApplyButton(interaction, applicationPanelParts[1], applicationPanelParts[2]);
    return;
  }

  if (interaction.customId.startsWith("application:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "APPLICATIONS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Applications is disabled for this server.", ephemeral: true });
      return;
    }
    var applicationParts = interaction.customId.split(":");
    if (applicationParts[2] === "custom") {
      const { handleApplicationCustomResponse } = await import("../modules/support/applications");
      await handleApplicationCustomResponse(interaction, applicationParts[1], applicationParts[3]);
      return;
    }
    const { handleApplicationReview } = await import("../modules/support/applications");
    await handleApplicationReview(interaction, applicationParts[1], applicationParts[2] as "accept" | "deny" | "confirm" | "overrule");
    return;
  }

  if (interaction.customId.startsWith("rulesgate:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "RULES_GATE");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Rules is disabled for this server.", ephemeral: true });
      return;
    }
    const rgParts = interaction.customId.split(":");
    const rgAction = rgParts[1];
    if (rgAction === "agree") {
      const { handleRulesGateAgree } = await import("../modules/security/rulesGate");
      await handleRulesGateAgree(interaction, rgParts[2]);
      return;
    }
    if (rgAction === "decline") {
      const { handleRulesGateDecline } = await import("../modules/security/rulesGate");
      await handleRulesGateDecline(interaction, rgParts[2]);
      return;
    }
    if (rgAction === "section") {
      const { handleRulesGateSection } = await import("../modules/security/rulesGate");
      await handleRulesGateSection(interaction, rgParts[2], rgParts[3]);
      return;
    }
    return;
  }

  if (interaction.customId.startsWith("giveaway:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "GIVEAWAYS");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Giveaways is disabled for this server.", ephemeral: true });
      return;
    }
    const { handleGiveawayEntry } = await import("../modules/engagement/giveaways");
    await handleGiveawayEntry(interaction, interaction.customId.split(":")[1]);
    return;
  }

  if (interaction.customId.startsWith("trivia:")) {
    const enabled = await isModuleEnabled(interaction.guildId, "TRIVIA");
    if (!enabled) {
      await interaction.reply({ content: "⚠️ Trivia is disabled for this server.", ephemeral: true });
      return;
    }
    var triviaParts = interaction.customId.split(":");
    const { handleTriviaAnswer } = await import("../commands/games/trivia");
    await handleTriviaAnswer(interaction, Number(triviaParts[1]), Number(triviaParts[2]), Number(triviaParts[3]));
  }
}

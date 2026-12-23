import { OVERLAYS, OVERLAY_KINDS } from "./overlays";
import { TOOLS, TOOL_KINDS } from "./tools";
import type { ModuleKey } from "./moduleKeys";

// How to try each module in a test server once !setup-test-modules has run.
// `prepared` is what that command sets up, and `tryIt` is what to do next.
// Keyed by the page's path, matching navItems.ts and pageGuides.ts.
export interface TestGuide {
  prepared: string;
  tryIt: string[];
  // Something the command can't do for you.
  needs?: string;
}

// Roles !setup-test-modules creates. They carry no permissions.
export const TEST_ROLES = {
  staff: "Test Staff",
  verified: "Test Verified",
  rules: "Test Rules Agreed",
  member: "Test Member",
  red: "Test Red",
  blue: "Test Blue",
  level: "Test Level 1",
  ping: "Test Ping",
  tester: "Spartacus Tester",
} as const;

// Where anyone can tap a button to become a Tester. It is the only category
// everyone can see; every test category is hidden from everyone but Testers.
export const TESTER_START_CATEGORY = "🧪 start here";
export const TESTER_START_CHANNEL = "become-a-tester";

// Private channels made while testing (tickets, reports) go in this category.
export const TEST_TICKETS_CATEGORY = "🧪 test tickets";
export const TEST_AUTOMOD_WORD = "spartacustestword";

export const TEST_GUIDES: Record<string, TestGuide> = {
  "/moderation": {
    prepared: `Audit logs post in this channel. The banned word "${TEST_AUTOMOD_WORD}" is added to Automod.`,
    tryIt: [
      `From an account without a staff role, type ${TEST_AUTOMOD_WORD} in any channel. It's deleted.`,
      "Edit or delete any message. A log entry appears here.",
      "Run /warn, /mute, /kick or /ban on a test account.",
      "Run /purge 5 in a channel with a few messages.",
    ],
    needs: "A second account without staff roles to act on.",
  },
  "/cases": {
    prepared: "Nothing to post. Cases are created by the moderation commands.",
    tryIt: ["Run /warn on a test account with a reason.", "Open Cases & Warnings on the dashboard and find it.", "Tap Export CSV, then delete the case."],
    needs: "A second account to warn.",
  },
  "/reports": {
    prepared: `A Report a Player panel is posted here. Reports open under "${TEST_TICKETS_CATEGORY}" for the ${TEST_ROLES.staff} role.`,
    tryIt: ["Tap Report a Player and fill in the form, or run /report.", "Open the new report channel and tap Claim.", "Send a message in it, then close the report.", "Check the reporter's DMs, and the report on the dashboard."],
  },
  "/mod-digest": {
    prepared: "This is the digest channel, and one digest is requested right away. It posts within a minute.",
    tryIt: ["Wait for the digest to post here.", "Run /warn on a test account, then tap Send Now on the dashboard to see it counted."],
  },
  "/warn-escalation": {
    prepared: "Turned on with the defaults: 3 warnings in 30 days gives a 60 minute timeout.",
    tryIt: ["Run /warn on the same test account 3 times.", "After the third, the account is timed out automatically.", "Check Cases & Warnings for the extra case."],
    needs: "A second account that isn't an admin.",
  },
  "/appeals": {
    prepared: "This is the appeal review channel.",
    tryIt: ["Run /mute on a test account that has DMs open.", "On that account, tap Appeal in the DM and write a reason.", "Approve or deny the appeal when it appears here."],
    needs: "A second account with DMs open.",
  },

  "/ai-moderation": {
    prepared: "Turned on. There's nothing to post.",
    tryIt: ["From a non-staff account, post something clearly against the rules that has no banned words in it.", "It's removed within a few seconds."],
    needs: "An Anthropic API key on the bot. Without one, nothing is removed.",
  },
  "/anti-raid": {
    prepared: "Raid alerts post in this channel. Auto-lockdown is left off.",
    tryIt: ["Lower the Join Rate Limit to 2 on the dashboard.", "Have 2 accounts join within the window.", "An alert appears here. Put the limit back afterwards."],
    needs: "Two or more accounts that can join the server.",
  },
  "/anti-nuke": {
    prepared: "Alerts post in this channel.",
    tryIt: ["Give a test account a role that can delete channels.", "From that account, delete 3 spare channels within a minute.", "An alert appears here and the account's roles are removed."],
    needs: "A second account.",
  },
  "/server-backup": {
    prepared: "Turned on. Backups are made from the dashboard.",
    tryIt: ["On the dashboard, tap + Create New and name a backup.", "Delete a spare role or channel in Discord.", "Restore the backup and confirm. The missing role or channel comes back."],
  },
  "/verification": {
    prepared: `A Verify panel is posted here. Passing gives the ${TEST_ROLES.verified} role.`,
    tryIt: ["Tap Verify, or run /verify.", `Check that you now have the ${TEST_ROLES.verified} role.`, "Remove the role and try again to repeat the test."],
  },
  "/rules-gate": {
    prepared: `A rules message with an I Agree button is posted here. Agreeing gives the ${TEST_ROLES.rules} role.`,
    tryIt: ["Tap I Agree.", `Check that you now have the ${TEST_ROLES.rules} role.`, "Tap it again to see the already agreed reply.", "Open the Activity tab on the dashboard to see your agreement."],
  },
  "/honeypot": {
    prepared: "This is the trap channel, set to a 1-minute timeout so a test doesn't remove anyone. The warning message with its counter and Honeypot Stats button is posted here.",
    tryIt: [
      "Tap Honeypot Stats on the message. Only you see the reply.",
      "Post here as staff. Nothing happens, because Manage Messages is exempt.",
      "From a Tester account, post here. The message is removed, the account is timed out for a minute and the counter goes up.",
      "Change the action on the dashboard (Ban, Soft ban, Kick, Timeout) and try again.",
    ],
    needs: "A second account without staff permissions. A Tester works.",
  },
  "/perm-watch": {
    prepared: "Alerts post in this channel.",
    tryIt: [`Edit the ${TEST_ROLES.red} role and turn on a permission such as Manage Messages.`, "An alert appears here.", "Turn the permission back off."],
  },

  "/welcome": {
    prepared: "This is the welcome channel, with a welcome and goodbye message set. A test welcome is posted.",
    tryIt: ["Check the test welcome above.", "Have a second account join, then leave.", "Tap Send Test on the dashboard after changing the message."],
  },
  "/reaction-roles": {
    prepared: `Two panels are posted here: one with reactions and one with buttons. Both give ${TEST_ROLES.red} and ${TEST_ROLES.blue}. New members get ${TEST_ROLES.member}.`,
    tryIt: ["React 🔴 on the first panel and check your roles.", "Remove the reaction. The role is taken away.", "Tap a button on the second panel, then tap it again."],
  },
  "/sticky-messages": {
    prepared: "A sticky message is set in this channel.",
    tryIt: [
      "Send a message here.",
      "The sticky reposts itself below your message.",
      "On the dashboard, set this sticky's Repost after to 3 and save. Send 2 messages: it stays put. Send a 3rd: it moves to the bottom.",
      "Run /sticky preview to see it, or /sticky list.",
    ],
  },
  "/starboard": {
    prepared: "This is the starboard channel. The threshold is set to 1 so you can test alone.",
    tryIt: ["Post a message in any other channel.", "React to it with ⭐.", "It's copied here. Raise the threshold on the dashboard when you're done."],
  },
  "/temp-channels": {
    prepared: "This voice channel is the lobby. New rooms are named after whoever joins.",
    tryIt: ["Join this voice channel.", "You're moved into a new room named after you.", "Leave it. The room deletes itself."],
  },
  "/ai-chat": {
    prepared: "This is the AI channel. The bot answers every message here without being mentioned.",
    tryIt: ["Type a question here. No mention needed.", "Mention it in another channel. It stays quiet there.", "On the dashboard, tick Only answer when @mentioned, then check it ignores a plain message here and answers a mention."],
    needs: "An Anthropic API key on the bot.",
  },
  "/birthdays": {
    prepared: "Birthday posts go here, and a Set My Birthday button is posted.",
    tryIt: ["Tap Set My Birthday and enter today's date.", "Tap Send Test on the dashboard to see the post.", "Run /birthday view, then /birthday remove."],
  },
  "/member-milestones": {
    prepared: "This is the milestones channel.",
    tryIt: ["Nothing can be forced here. It posts once a day for members whose join date is exactly 1 or more years ago."],
    needs: "A member with a join anniversary today.",
  },
  "/confessions": {
    prepared: "This is the anonymous channel.",
    tryIt: ["Run /confess with a message, from any channel.", "It appears here with a number and no name."],
  },

  "/matches": {
    prepared: "Matchmaking is on and its board is posted here, with Valorant and Rocket League added. Anyone can play, and General VC is the lobby.",
    tryIt: [
      "Use the board's buttons here to queue for a 1v1.",
      "From a second account, queue for the same game to get matched.",
      "Join General VC first if you want to be moved into a match voice channel.",
      "Make a team with the Team buttons, then try a challenge.",
      "Report the result from the match room.",
    ],
    needs: "A second account to play against. Any Tester works.",
  },
  "/events": {
    prepared: "This is the default event channel. A test event starting in 2 hours is posted.",
    tryIt: ["Tap an RSVP button on the event.", "Tap a different one to switch.", "Edit the event on the dashboard and watch the post update.", "Run /event list."],
  },
  "/lfg": {
    prepared: "The !lfg and /lfg command is locked to this channel.",
    tryIt: ["Join any voice channel.", "Type !lfg need 2 more here, or run /lfg.", "Try it without being in voice to see the error message."],
  },
  "/playing-now": {
    prepared: "The Playing Now and Play Notify roles are made and the panel is posted here.",
    tryIt: [
      "Tap I'm on now, pick a mode and post it.",
      "From a second account, tap Join on the post, then tap Notify me.",
      "Tap I'm done and check the post clears.",
    ],
    needs: "A second account to join the post.",
  },
  "/raid-alerts": {
    prepared: "The alert buttons are posted here, and alerts go to each row's alerts channel.",
    tryIt: [
      "Tap a button in the first row and check its role is pinged in its alerts channel.",
      "Tap a quick answer in the reply (like 3-5) and check the alert shows it.",
      "Tap the join button, then the finish button, and check the alert turns grey.",
      "Add a second row (like Sale Run) on the dashboard, tap Update panel, and try one of its buttons.",
      "Tap 😴 Snooze pings → 2 hours and check your ping role is gone, then tap Wake me now and check it's back.",
      "Run /runstats and check the alert you sent is counted.",
    ],
    needs: "Nothing extra.",
  },
  "/member-tools": {
    prepared: "Nothing is posted ahead of time. Add a /find topic on the dashboard first.",
    tryIt: [
      "Run /split amount:100k who:@yourself and check the shares.",
      "Run /find and tap a topic. Check it jumps to the right channel.",
      "React 🔖 to a message and check Spartacus DMs you a copy.",
    ],
    needs: "Your DMs open for the 🔖 test.",
  },
  "/game-intel": {
    prepared: "Nothing is posted ahead of time. Lock ROB RUN to this channel and post its panel here on the dashboard to try it.",
    tryIt: [
      "Run /intel, type bank and pick Looty Bay Bank. Check the gear and loot.",
      "Run /intel in a different channel and check you get the hidden \"only works in\" message.",
      "On the panel, pick Items, page with ▶️, pick one, then tap 📢 Share.",
      "Tap 🔎 Search on the panel and type gold.",
      "Under 🆕 ROB RUN new server pings, pick this channel and tap Send a test ping.",
      "Tap Post the Notify me button, then tap 🔔 Notify me twice: the role is given, then taken away.",
    ],
    needs: "For Notify me: Spartacus needs Manage Roles, with its role above the ping role.",
  },
  "/staff-tools": {
    prepared: "Pick this channel as the inbox on the dashboard and tap Post the inbox.",
    tryIt: [
      "Run /lookup on yourself and check the card.",
      "Run /note add on yourself, then /lookup again and check the note shows.",
      "Open a test ticket, tap 🔄 Refresh on the inbox, then claim it.",
    ],
    needs: "Nothing extra.",
  },
  "/channel-tools": {
    prepared: "Turn on auto-threads for this channel on the Channel Tools page.",
    tryIt: [
      "Post a message here: a thread named from its first words should appear under it.",
      "Long-press that message → Apps → Message tools → Move to another channel, and pick a channel.",
      "Run /channels clone on this channel and check the copy appears right under it.",
      "Run /channels export and open the file in a browser.",
    ],
    needs: "Manage Channels, Manage Roles, Manage Webhooks and Manage Messages.",
  },
  "/voice-tools": {
    prepared: "Turn on the join log on the Voice Tools page.",
    tryIt: [
      "Join a voice channel and check its chat shows '→ you joined'.",
      "Run /voice status text:Testing while in voice and check the line under the channel name.",
      "Run /voice queue, tap Raise hand, then Next speaker.",
    ],
    needs: "Move Members, Manage Channels, Manage Roles and Send Messages in voice chats.",
  },
  "/announcement-tools": {
    prepared: "Make a template called Test with the text 'Test: {thing}' on the Announcement Tools page.",
    tryIt: [
      "Run /announce template name:Test, fill in the blank, and check it posts.",
      "Run /announce broadcast with two channels and check both get it.",
      "Copy the link of that post, paste it into Edit a Spartacus message, change the text and save.",
    ],
    needs: "Send Messages and Manage Messages (and Manage Messages in announcement channels to publish).",
  },
  "/forum-tools": {
    prepared: "Add a test forum on the Forum Tools page with a starter message and the Solved button on.",
    tryIt: [
      "Make a post in the forum and check the starter message appears with Mark solved.",
      "Tap Mark solved and check the post gets the Solved tag and closes.",
      "Long-press a message in a text channel → Apps → Message tools → Make a forum post from this.",
    ],
    needs: "Manage Threads, Manage Channels and Send Messages in Posts.",
  },
  "/role-tools": {
    prepared: "Add a pick-one group with two test roles on the Role Tools page.",
    tryIt: ["Give yourself one test role, then the other: the first should be taken away.", "Run /roles danger and check the list.", "Run /color set #ff7a00 (staff can always use it)."],
    needs: "Manage Roles and View Audit Log, with Spartacus's role above the test roles.",
  },
  "/message-tools": {
    prepared: "Add a saved reply called test on the Message Tools page.",
    tryIt: ["Run /tag test: it should post your text.", "Run /purge amount:20 links:True preview:True: it counts link messages and deletes nothing.", "Delete a test message, then tap Repost it on the delete log."],
    needs: "Manage Messages and Manage Webhooks.",
  },
  "/poll-tools": {
    prepared: "Nothing to set up for a first test.",
    tryIt: ["Run /poll question:Test template:Yes / No length:5m and vote.", "Run /poll question:Ranked options:A,B,C type:Ranked and rank your choices.", "End a poll with End poll and check the results chart."],
    needs: "Send Messages and Attach Files.",
  },
  "/command-rules": {
    prepared: "Add a 30 second Everyone cooldown for /rank.",
    tryIt: ["Use /rank twice from a test account: the second time should say to slow down.", "Run /whocan channel:#general role:@everyone.", "Add a short name r for rank, tap Update shortcuts, then use /r."],
    needs: "Manage Roles for /duty and /grant.",
  },
  "/upkeep": {
    prepared: "Nothing to set up for a first test.",
    tryIt: ["Run /health.", "Make the New game kit with the name Test, then delete what it made.", "Tap Send one now under Weekly owner report and check your DMs."],
    needs: "Manage Server, Manage Roles and Manage Channels.",
  },
  "/server-guard": {
    prepared: "Pick this channel as the staff alert channel on the Server Guard page.",
    tryIt: [
      "Turn on the scam link blocker, then have a test account post https://dlscord-gift.com: it should be deleted and show up here.",
      "Turn on name cleanup and set a test account's nickname to !!!Test: it should become Test.",
      "Run /ban on a test account with time:5m and invite_back:true, and check it's lifted within a few minutes.",
      "Open Staff activity and Inactive member cleanup on the dashboard and check the lists.",
    ],
    needs: "Ban Members, Kick Members, Timeout Members, Manage Messages and Manage Nicknames, with Spartacus's role above members.",
  },
  "/timers": {
    prepared: "Nothing is posted ahead of time. Timers you post from the dashboard show up here.",
    tryIt: [
      "Open Timers, pick 5 min, choose this channel and tap Post timer.",
      "Check the countdown and the big clock (it changes once a minute, with no new ping).",
      "Wait for the end and check the time's up message posts.",
    ],
    needs: "Nothing extra.",
  },
  "/multi-part-polls": {
    prepared: "Nothing is posted ahead of time. Multi-part polls you post from the dashboard show up here.",
    tryIt: [
      "Open Multi-part Polls, tap + New multi-part poll, keep the meeting vote and post it in this channel.",
      "Tap 🗳️ Vote, pick Neither, then write your own night. Check you got the what-night-instead question.",
      "Vote again as Wednesday and check the results update on the post.",
    ],
  },
  "/reviews": {
    prepared: "Nothing is posted ahead of time. Review buttons you post from the dashboard show up here.",
    tryIt: [
      "Make a Forum channel, then open Reviews and tap + New review button.",
      "Pick The server, keep the questions, pick the forum and post the button in this channel.",
      "Tap ⭐ Leave a review, pick 4 stars, answer, and open the new post in the forum.",
    ],
  },
  "/questionnaires": {
    prepared: "Nothing is posted ahead of time. Questionnaires you post from the dashboard show up here.",
    tryIt: [
      "Open Questionnaires, add 2 questions, pick this channel and tap Post it.",
      "Tap ✍️ Answer, fill it in, and see the answers embed update with your @name.",
      "Tap 🙈 Hide answers on the dashboard, then 🔒 Lock answers and try to change yours.",
    ],
    needs: "A second account, to see two people answer.",
  },
  "/write-in-polls": {
    prepared: "Nothing is posted ahead of time. Write-in polls you post from the dashboard show up here.",
    tryIt: [
      "Open Write-in Polls, keep Day & time, type a question, pick this channel and tap Post it.",
      "Tap 🕒 Add your answer, pick a day, a time and your time zone, then Send. Watch the results count it.",
      "Post a Free text poll, answer \"Friday 7pm\" from one account and \"friday 7 PM\" from another: they count as one answer.",
    ],
    needs: "A second account, to see two answers count together.",
  },
  "/info-board": {
    prepared: "Nothing is posted ahead of time. Boards you post from the dashboard show up here.",
    tryIt: [
      "Open Info Board, tap + New Info Board, pick this channel, turn on the timer and tap Post it.",
      "Tap ✏️ Update on the board, change a field and submit.",
      "Tap ⏱️ Set timer and type 1h 5m. Then try it with an account that doesn't have a picked role.",
    ],
    needs: "A second account without the picked role, to check the lock.",
  },
  "/giveaways": {
    prepared: "A test giveaway that ends in 10 minutes is posted here.",
    tryIt: ["Tap Enter.", "Wait for it to end and announce a winner.", "Run /giveaway-reroll with the giveaway's message ID."],
  },
  "/invite-tracker": {
    prepared: "Invite tracking is on, with a test goal: 1 person who stays 0 days gives 50 coins. /invites works in this channel.",
    tryIt: ["Run /invites link and copy your link.", "Join with a second account using that link.", "Wait up to 10 minutes, then run /invites me to see the goal reached.", "Check Activity on the dashboard for the join and the command uses."],
    needs: "A second account.",
  },
  "/polls": {
    prepared: "A test poll with 3 options is posted here.",
    tryIt: ["React to vote, then switch your vote.", "Tap Stop Now under Active Polls on the dashboard to see the final results."],
  },
  "/counting-game": {
    prepared: "This is the counting channel.",
    tryIt: ["Type 1.", "Type 2 from a second account, because nobody can count twice in a row.", "Type a wrong number to see the reset."],
    needs: "A second account to take turns.",
  },

  "/embed-creator": {
    prepared: 'A saved embed named "Test Embed" is created and sent here.',
    tryIt: ["Open Embed Creator on the dashboard and edit Test Embed.", "Add a button row, save it, and send it to this channel again.", "Pick Test Embed as the saved embed on another module's page."],
  },
  "/announcements": {
    prepared: "One announcement is published here, and a second one is waiting in the queue.",
    tryIt: ["Open Announcements on the dashboard.", "Tap Publish Now on the queued one.", "Use Resend under Recently Sent to post a copy."],
  },
  "/quote-of-the-day": {
    prepared: "Quotes post in this channel and questions post in #question-of-the-day, both daily. Today's quote and question are posted now.",
    tryIt: [
      "Check today's quote here and today's question in #question-of-the-day. The question opens a thread for answers.",
      "On the dashboard, change the embed and tap Send Test.",
      "Add a quote of your own, set the order to In order, and tap Post Now.",
      "Set both tabs to the same channel to see them post together.",
    ],
  },
  "/stream-alerts": {
    prepared: "A made-up streamer called Test Streamer is added and a test alert (no ping) is posted here. Members with the Spartacus Tester role can use /golive for themselves.",
    tryIt: [
      "Look at the test alert above.",
      "Run /golive to announce yourself live, then end it the same way.",
      "On the dashboard, change the alert's look and tap Send Test to see it update.",
      "To try real live checks, add your own Twitch channel on the dashboard.",
    ],
  },
  "/stream-schedule": {
    prepared: `The schedule is posted here (in New York time) with a Test Streamer and two weekly streams. Members with the ${TEST_ROLES.tester} role can add to it with /schedule add.`,
    tryIt: [
      "On the dashboard's Stream Schedule page, open Weekly Planner, pick Test Streamer and tap ＋ on a day. Press Add and check the post above updates.",
      "Tap Add several days, pick a few days across the month, and add them.",
      "Tap a stream, turn on Repeat every week, and save. Then tap it in a later week and use Skip just this day.",
      "On Streamers, edit Test Streamer, add a Kick social with Live on, and check the post shows the new link.",
      "On Recent Streams, tap Same time to add one again.",
      "Run /schedule add in Discord and check it shows on the planner too.",
    ],
  },
  "/stream-extras": {
    prepared: `Clips go to #stream-clips, and viewer rewards are on at 10 coins and 10 XP every 5 minutes. Members with the ${TEST_ROLES.tester} role can link a channel.`,
    tryIt: [
      "Run /mystream link with a Twitch channel, then check Going Live to see it listed.",
      "Run /link twitch and read the steps. The code only confirms in a live Twitch chat.",
      "Add a real Twitch streamer on Going Live to see clips with a 🔥 vote button in #stream-clips.",
    ],
    needs: "Twitch keys on the bot, and a live Twitch streamer, to see clips and chat rewards.",
  },
  "/pre-stream": {
    prepared: "The module is on with the starting checklist.",
    tryIt: [
      "Run /prestream and tap a few items. They turn green.",
      "Add an item on the dashboard, then run /prestream again to see it.",
      "Remove an item, or press Reset, and run /prestream again.",
    ],
  },
  "/overlays/money": {
    prepared: "Nothing is set up for you. It starts at $0.",
    tryIt: [
      "Type 100000 and press + Add. Check the total and the preview roll up to $100,000.",
      "Press − Take away, then Set to this, then Reset to 0.",
      "Pick each animation and each spot for the +$ / −$, and check it plays in the preview. Press ▶ Try − take away and check the amount is red.",
      "Change the words on top and the size, and check the preview changes.",
      "Copy the OBS link, open it in a new browser tab, press + Add here, and check it changes there within a second.",
      "With the Stream Deck plugin 1.2: add a Money Counter key with 5000, press it, and check the total goes up.",
    ],
    needs: "OBS and a Stream Deck to try it on a real stream.",
  },
  "/overlays/kd": {
    prepared: "Nothing is set up for you. Kills and deaths start at 0.",
    tryIt: [
      "Press +1 under Kills and +1 under Deaths. Check the preview animates the one that changed and K/D updates.",
      "Pick Bullets and press ▶ Try +1 kill. Check bullets hit around the number with holes and sparks.",
      "Try each layout, then turn Show K/D off and on.",
      "Turn on Kill streak, pick 3 kills, then press +1 kill three times. Check the KILL STREAK banner shows.",
      "Copy the OBS link, open it in a new browser tab, press +1 kill here, and check it changes there within a second.",
      "With the Stream Deck plugin 1.3: add a Kill / Death key for Kills with 1, press it, and check kills go up.",
    ],
    needs: "OBS and a Stream Deck to try it on a real stream.",
  },
  "/stream-deck": {
    prepared: "Nothing is set up for you.",
    tryIt: ["Open Streaming → Stream Deck. Download the plugin and install it.", "Make a key, paste it into a Spartacus key on your Stream Deck, and press Slowmode. Check the channel's slowmode changes.", "Cancel the key here and check the Stream Deck shows it stopped working."],
    needs: "An Elgato Stream Deck and the Stream Deck plan.",
  },
  "/overlays": {
    prepared: "Nothing to set up here. It lists your stream overlays.",
    tryIt: ["Open Streaming → Overlays and check you see Socials, Money Counter and K/D Counter.", "Open each one, then use the tabs at the top to switch between them."],
    needs: "Nothing.",
  },
  ...Object.fromEntries(OVERLAY_KINDS.map((k) => [`/overlays/${k}`, { prepared: "Nothing is set up for you.", tryIt: [`Open Streaming → Overlays → ${OVERLAYS[k].title}. Change it with the buttons in the top card and check the preview animates.`, "Pick a few animations and looks under the preview and check each one plays.", "Copy the OBS link, open it in a new browser tab, change it here, and check it changes there within a second."], needs: "OBS to see it on a real stream." }])),
  ...Object.fromEntries(
    TOOL_KINDS.map((k) => [
      `/overlays/${k}`,
      {
        prepared: "Nothing is set up for you.",
        tryIt: [
          `Open Streaming → Overlays → ${TOOLS[k].title}.${TOOLS[k].buttons.length ? " Press each button at the top and check the preview plays it." : " Check the preview fills in."}`,
          "Change a few looks under the preview and check it updates.",
          "Copy the OBS link, open it in a new browser tab, press a button here, and check it plays there within a second.",
        ],
        needs: TOOLS[k].auto ? `To see it fill in by itself: ${TOOLS[k].auto}` : "OBS to see it on a real stream.",
      },
    ]),
  ),
  "/overlays/socials": {
    prepared: "Nothing is set up for you. Pick this channel on the Discord post tab.",
    tryIt: [
      "Your names tab: type a name on two platforms and tick Stream and Post on both.",
      "On stream tab: switch between Sticker and Gold bar and press Play again.",
      "Copy the OBS link, open it in a new browser tab, and check your names pop in.",
      "Discord post tab: pick this channel and press Post in Discord. Check each line has its icon.",
      "Change a name, press Update post, and check the same message changed.",
      "Switch to Plain, press Update post, then press Remove post.",
    ],
    needs: "OBS, to see the overlay on a real stream.",
  },
  "/stream-growth": {
    prepared: "Countdowns post here with a Stream Ping role, friends go live in #stream-raids, game nights go to #game-nights, the live board is posted here, and recaps and Viewer of the Week are on.",
    tryIt: [
      "Tap 🔔 on the countdown test post to get the Stream Ping role, and tap it again to drop it.",
      "Run /so with a streamer's name (try a Twitch or Kick name) to see a shoutout card.",
      "Run /gamenight with a game and a time, join it with the button, then press Make teams.",
      "Add a friend on the dashboard's Friends tab and press Check now.",
      "Press Create rank roles on the Chat ranks tab and look at the new roles.",
      "Post a Kick or Twitch clip link here to get a 🔥 vote button on it.",
    ],
    needs: "A real stream for recaps and Viewer of the Week. A connected Twitch or Kick account for /title and follower counts.",
  },
  "/new-posts": {
    prepared: "Nothing is set up here: you add your own YouTube channel or TikTok account.",
    tryIt: [
      "Open New Posts, paste any TikTok or YouTube link under Share a post, pick a test channel and press Post it.",
      "Add a YouTube channel, then press Post the newest one now to see the automatic card.",
    ],
    needs: "For TikTok: a TikTok developer app with its keys on the bot.",
  },  "/follow-reminder": {
    prepared: "Nothing is set up here: the reminder posts in your Kick and Twitch chat, not in Discord.",
    tryIt: [
      "Open Follow Reminder, pick a wording and press Play to see the chat preview.",
      "Turn it on, go live, and after a few chat messages the reminder posts in your chat.",
    ],
    needs: "A connected Kick or Twitch account that can post in chat.",
  },
  "/chat-commands": {
    prepared: "Nothing is set up here: chat commands answer in your Kick and Twitch chat, not in Discord.",
    tryIt: [
      "On the dashboard, open Chat Commands and use Try a command › Preview to see a reply.",
      "Press Run for real with !hype while the Command alerts overlay is open: the sound and pop-up play.",
      "Go live and type !discord, !uptime or !so name in your Kick or Twitch chat.",
    ],
    needs: "A connected Kick or Twitch account (connected again after Chat Commands came out), and the Command alerts overlay in OBS for sounds and pop-ups.",
  },
  "/commands": {
    prepared: "A custom command !hello is created.",
    tryIt: ["Type !hello in any channel.", "Add another command on the dashboard and try it."],
  },
  "/bump-reminder": {
    prepared: "This is the reminder channel.",
    tryIt: ["Run Disboard's /bump here.", "A reminder posts here 2 hours later."],
    needs: "Disboard in the server.",
  },
  "/partnerships": {
    prepared: "A sample partner called Test Partner Server is already in the list.",
    tryIt: ["Open Server Partnerships on the dashboard and find the sample.", "Add one of your own and remove it again."],
  },

  "/economy-hub": {
    prepared: `Levels, Prestige, Voice Activity, Achievements, Profile Cards and Coins are all turned on. The shop panel (with starter items and a test role) and the profile card panel are posted here within a minute. Level-up and achievement posts go in this channel, reaching level 1 gives the ${TEST_ROLES.level} role, and the prestige max level is 2 if it hadn't been set.`,
    tryIt: [
      "Chat in any channel. XP is given at most once a minute, and your level-up card appears here.",
      `At level 1, check that you have the ${TEST_ROLES.level} role.`,
      "Run /rank, /leaderboard and /profile.",
      "Game Stats: turn it on under Profile Cards › Game Stats and add a game. Tap 📊 Log stats under your /profile card, add a kill and a match, then run /profile again and check the GAME STATS row.",
      "For a roleplay game, log Prison time and approve it in the approval channel (or on the dashboard).",
      "Run /balance and /daily, then /pay to send coins to another account.",
      "Tap Shop on the panel here, then /shop and /crates.",
      "Reach the max level and run /prestige.",
      "Sit in a voice channel for a few minutes, then check the Boosts and Leaderboards tabs on the dashboard.",
    ],
    needs: "A second account for /pay.",
  },

  "/weekly-recap": {
    prepared: "This is the recap channel, and a test recap is posted.",
    tryIt: ["Check the test recap above.", "Earn some XP and coins, then tap Send Test on the dashboard."],
  },
  "/growth-analytics": {
    prepared: "Turned on. Snapshots are taken once a day at midnight UTC.",
    tryIt: ["Send a few messages today.", "Check the charts on the dashboard tomorrow."],
  },
  "/suggestion-analytics": {
    prepared: "This is the digest channel. Suggestions is turned on too.",
    tryIt: ["Run /suggest here.", "React 👍 on the suggestion.", "Run /approve-suggestion with the ID from its footer."],
  },

  "/tickets": {
    prepared: `A ticket panel with one type, Test Support, is posted here. Tickets open under "${TEST_TICKETS_CATEGORY}".`,
    tryIt: ["Tap Test Support on the panel.", "Open the new ticket channel and send a message.", "Tap Claim, then Close.", "Find the transcript on the dashboard."],
  },
  "/applications": {
    prepared: "An application panel with one type, Test Application, is posted here. Finished applications are reviewed in this channel.",
    tryIt: ["Tap Test Application.", "Answer the 2 questions the bot DMs you.", "Accept or deny the application when it appears here."],
    needs: "DMs open on the account applying.",
  },
  "/support-intake": {
    prepared: `A support category named Test Support is created with 2 questions. Its tickets open under "${TEST_TICKETS_CATEGORY}".`,
    tryIt: ["DM the bot anything.", "Tap Test Support and answer both questions.", "Reply in the ticket channel that opens. The reply reaches your DMs.", "Close the ticket."],
    needs: "DMs open with the bot.",
  },

  "/role-manager": {
    prepared: "Turned on. Test Staff can use /role, and every change is logged in this channel.",
    tryIt: [
      `Run /role give on a Tester with the ${TEST_ROLES.red} role and a time of 2m.`,
      "Run /role list for that account.",
      "Wait two minutes and check the role is taken off again.",
      "Check the log here, and History on the dashboard.",
    ],
    needs: "A second account to give the role to.",
  },
  "/channel-locks": {
    prepared: 'This channel is locked: messages containing the word "blocked" are removed, with a notice.',
    tryIt: ['From a non-staff account, send a message containing "blocked" here.', "It's deleted and a notice button appears.", "Change what's allowed on the dashboard and try again."],
  },
  "/slow-mode": {
    prepared: "Slow mode is set to 10 seconds in this channel.",
    tryIt: ["From a non-staff account, send 2 messages in a row.", "Turn it off under Active Slow Mode Channels on the dashboard."],
    needs: "A non-staff account. Staff aren't slowed.",
  },
  "/stat-channels": {
    prepared: "A locked voice channel showing the member count is created at the top of the server.",
    tryIt: ["Find the Members voice channel at the top of the channel list.", "It updates every 10 minutes."],
  },
  "/status-channel": {
    prepared: "The live status embed posts here within a minute.",
    tryIt: ["Wait for the status embed.", "Set a manual status in the Command Center and watch it change."],
  },
  "/server-templates": {
    prepared: "Turned on. Copying is done from the dashboard.",
    tryIt: ["Only test this with a second server you manage, because it overwrites which modules are on here."],
    needs: "A second server.",
  },
};

// Modules with no dashboard page. !setup-test-server gives each a channel
// under this category so they have somewhere to be tested.
export const EXTRAS_CATEGORY = "🧪 commands & extras";

export const EXTRA_GUIDES: Partial<Record<ModuleKey, { title: string; purpose: string } & TestGuide>> = {
  RANK_CARDS: {
    title: "Rank Cards",
    purpose: "Members see their level and XP as an image.",
    prepared: "Turned on.",
    tryIt: ["Run /rank.", "Run /rank on another member."],
  },
  REMINDERS: {
    title: "Reminders",
    purpose: "Members set a personal reminder.",
    prepared: "Turned on.",
    tryIt: ["Run /remindme 1m test.", "A DM arrives a minute later."],
  },
  SUGGESTIONS: {
    title: "Suggestions",
    purpose: "Members post suggestions for others to vote on.",
    prepared: "Turned on.",
    tryIt: ["Run /suggest here.", "Run /approve-suggestion or /deny-suggestion with the ID from its footer."],
  },
  QUARANTINE: {
    title: "Quarantine",
    purpose: "Staff strip a member's roles until they're released.",
    prepared: "Turned on.",
    tryIt: ["Run /quarantine on a test account.", "Check that its roles are gone.", "Run /release to give them back."],
    needs: "A second account with a role or two.",
  },
  TRIVIA: {
    title: "Trivia",
    purpose: "A trivia question to answer in chat.",
    prepared: "Turned on, along with Economy.",
    tryIt: ["Run /trivia and answer."],
  },
  CASINO: {
    title: "Casino",
    purpose: "Coin flip and slots, wagering server currency.",
    prepared: "Turned on, along with Economy.",
    tryIt: ["Run /daily to get coins.", "Run /coinflip 10 heads.", "Run /slots 10."],
  },
  ROLE_PERSISTENCE: {
    title: "Role Persistence",
    purpose: "Members get their roles back when they rejoin.",
    prepared: "Turned on.",
    tryIt: ["Give a test account a role.", "Have it leave and rejoin.", "The role comes back."],
    needs: "A second account.",
  },
  INVITE_TRACKING: {
    title: "Invite Tracking",
    purpose: "Counts who invited each new member.",
    prepared: "Turned on.",
    tryIt: ["Create an invite link.", "Have a second account join with it."],
    needs: "A second account.",
  },
};

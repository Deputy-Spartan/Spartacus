import { OVERLAYS, OVERLAY_KINDS, type OverlayKind } from "./overlays";
import { TOOLS, TOOL_KINDS } from "./tools";
// Step-by-step help for every dashboard page, shown by the Guide button and
// on the cards !setup-test-modules posts in a test server.
// Keyed by the page's path after /dashboard/:guildId, matching navItems.ts.
export interface PageGuide {
  title: string;
  purpose: string;
  before?: string[]; // what to have ready first
  steps: string[];
  members?: string[]; // what members do or see in Discord
  tips?: string[];
}

export const PAGE_GUIDES: Record<string, PageGuide> = {
  "/economy-hub": {
    title: "Economy Hub",
    purpose: "Everything about levels and coins in one place: XP and level-ups, the colored level role ladder, coins, the shop and crates, boosts, achievements, profile cards and leaderboards. Each tab has numbered steps and its own on/off switches.",
    before: ["Spartacus's role should sit near the top of your role list, so it can give the level roles and shop roles."],
    steps: [
      "Start tab: see what's on at a glance and follow the quick start.",
      "Levels tab: turn on XP & Levels, choose level-up colors, the card image and coins per level, then the level-up message and channel.",
      "Level Roles tab: change the ladder if you like (levels, names, colors, add or remove levels), save, then run /levelroles in Discord to make or update the roles. Step 2 has extra level roles and the XP blacklist.",
      "Coins tab: turn on Coins, name your currency, and set how coins are earned (messages, /daily, multipliers).",
      "Shop tab: add items (or the 4 starters), turn the shop on, pick a channel for the shop panel, and turn on loot crates.",
      "Boosts tab: Voice XP, voice time tracking, XP weekends and Happy Hour, and prestige with its permanent bonus.",
      "Achievements and Profile Cards tabs: turn each on and set it up.",
      "Leaderboards tab: Weekly Champions, the coin leaderboard and economy analytics.",
    ],
    members: [
      "Chatting earns 15–25 XP a minute; level 1 costs 500 XP and each level after costs 150 more (level 10 = 11,750 XP total). Level-ups post a colored card with rewards.",
      "/shop to buy rewards, /crates to open loot crates, /daily every day (streak freezes save a missed day), /profile for their card, /rank for their rank card.",
      "Or the shop panel's buttons: Shop, My Crates, Daily and Balance.",
    ],
    tips: [
      "Keep only the newest level role on, so name colors always match levels.",
      "A colored role placed above the level roles (like a staff role) overrides their colors.",
      "The old Leaderboard, Level Roles, Prestige, Voice Activity, Achievements, Profile Cards and Economy pages are all tabs here now.",
    ],
  },
  "": {
    title: "Overview",
    purpose: "Your dashboard's home page. It shows which modules are on and what's happened recently.",
    steps: [
      "Check Enabled Modules to see what's currently running.",
      "Tap a module to jump to its page.",
      "Use Recent Activity to see the latest changes.",
      "Use the sidebar to reach every other page.",
    ],
    tips: ["Open any page and tap Guide at the top for its own steps."],
  },
  "/modules": {
    title: "Modules",
    purpose: "One place to turn every Spartacus feature on or off.",
    steps: [
      "Open a group, like Moderation or Streaming, to see what's in it.",
      "Flip a switch to turn that feature on or off.",
      "Tap a feature's name to open its page and finish setting it up.",
      "On any page, the tabs along the top are the other pages in the same group.",
    ],
    tips: [
      "Turning a module on doesn't set it up. Most need a channel or role picked on their own page first.",
      "A closed group shows how many of its features are on, and how many still need setting up.",
      "Use Open all to see every feature at once. Which groups you leave open is remembered on this device.",
      "Items marked Always on can't be turned off.",
    ],
  },
  "/errors": {
    title: "Errors",
    purpose: "Shows problems Spartacus runs into, and can alert you in Discord so you can fix them.",
    steps: [
      "Pick an Error Alert Channel. A new embed posts there for each error.",
      "Turn on Ping Me to get a notification, and pick a Ping Role if your staff should be alerted too.",
      "Pick a Deploy Announcement Channel to hear when a new version goes live.",
      "Read the error list below when something isn't working.",
      "Tap Clear all once you've dealt with them.",
    ],
    tips: ["The same error repeating only alerts you once per hour."],
  },

  "/moderation": {
    title: "Moderator",
    purpose: "Automatic message filtering, moderation settings, server logs, scheduled channel cleaning and your own staff commands.",
    before: ["Create a private staff channel for logs."],
    steps: [
      "On Automod, turn on the checks you want, like Anti-Spam, Server Invites or Excessive Caps. Each one explains what it removes.",
      "Add any Banned Words and tap Save word list.",
      "On Admin, set Immunity Roles for staff who shouldn't be filtered.",
      "On Audit Log, pick a Log Channel, then turn on the events you want logged. Add Ignored Channels to skip noisy ones.",
      "On Auto Purge, pick a channel and how often to clear it. You can skip messages with a chosen reaction.",
      "On Commands, tap + New Command to make a staff command that sends a message, posts an embed, gives or removes a role, or adds currency.",
    ],
    members: ["Staff can use /ban, /kick, /mute, /warn, /purge and /purge-user. Each action is saved under Cases & Warnings."],
    tips: ["Test Automod with a non-staff account, because Immunity Roles skip the checks."],
  },
  "/cases": {
    title: "Cases & Warnings",
    purpose: "The full moderation history. Every /kick, /ban, /mute and /warn is saved here automatically.",
    steps: ["Browse the list to see who was actioned, by whom, and why.", "Tap Delete to remove a case made by mistake.", "Tap Export CSV to download the history as a spreadsheet."],
    tips: ["Warn Escalation counts warnings from here, so deleting one can change what happens next."],
  },
  "/reports": {
    title: "Player Reports",
    purpose: "Members report someone, and each report opens its own private numbered channel for staff.",
    before: ["Create a category for report channels and a staff role."],
    steps: [
      "Under Report Channels & Staff Role, pick the report category and staff role.",
      "Set the Channel Name Format.",
      "Optionally pick a Panel Channel to post a Report a Player button.",
      "Edit the DM Messages members receive.",
      "Open a report here to read its messages, or manage it from its channel in Discord.",
    ],
    members: ["Members use /report or the Report a Player panel. Staff claim, resolve and close reports in the report channel."],
    tips: ["Danger Zone actions can't be undone, so read them first."],
  },
  "/mod-digest": {
    title: "Weekly Staff Report",
    purpose: "Posts a summary of warns, mutes, kicks and bans, broken down by moderator.",
    steps: [
      "Pick the Digest Channel.",
      "Add Staff Roles to limit it to those moderators. With none selected, every moderator is included.",
      "Choose How often (Daily or Weekly), then the day and time.",
      "Tap Send Now to post one and check it.",
    ],
    tips: ["Times on this page are in UTC."],
  },
  "/warn-escalation": {
    title: "Warn Escalation",
    purpose: "Automatically acts on a member once they get too many warnings in a set time.",
    steps: ["Turn the feature on.", "Set the Warn Threshold, which is how many warnings trigger it.", "Set the Window in days.", "Pick the Action.", "If the action is a timeout, set Timeout Minutes."],
    tips: ["Only warnings inside the window count, so old ones age out."],
  },
  "/appeals": {
    title: "Appeals",
    purpose: "Banned or muted members get a DM offering an appeal, and staff approve or deny it in Discord.",
    steps: ["Pick the Appeal Review Channel.", "Turn the module on.", "Review new appeals in that channel in Discord.", "Check Past Appeals here for history."],
    members: ["The member needs DMs open to receive the appeal option."],
  },

  "/ai-moderation": {
    title: "AI Moderation",
    purpose: "Uses AI to catch harassment, hate speech, explicit content and serious threats that word filters miss.",
    before: ["An Anthropic API key must be set up on the bot. Without one, nothing is deleted."],
    steps: ["Turn on the switch at the top of the page.", "Post a test message from a non-staff account, using harmless wording that's still clearly against the rules.", "Watch your logs for the first few days to check what's being removed."],
    tips: ["It costs one API call per message, so a busy server costs more.", "It runs on top of the Moderator checks, not instead of them."],
  },
  "/anti-raid": {
    title: "Anti-Raid",
    purpose: "Spots sudden waves of joins, kicks brand-new accounts and alerts your staff.",
    steps: [
      "Pick an Alert Channel.",
      "Set the Join Rate Limit and Window. For example, 10 joins in 30 seconds counts as a raid.",
      "Set Min Account Age, so accounts older than that aren't kicked.",
      "Turn on Auto-Lockdown to lock every text channel when a raid is detected.",
      "Turn the module on.",
    ],
    tips: ["Keep the limit high enough that a shoutout or a busy event doesn't set it off."],
  },
  "/anti-nuke": {
    title: "Anti-Nuke",
    purpose: "Watches for mass bans or channel deletions, often from a compromised admin, and can respond automatically.",
    before: ["Spartacus's role must sit above the roles it might need to remove."],
    steps: ["Pick an Alert Channel.", "Set Max Bans / Minute and Max Channel Deletes / Minute.", "Turn on Strip Roles on Trigger to remove the account's roles automatically.", "Turn the module on."],
    tips: ["Set limits above what your staff normally do during cleanups."],
  },
  "/server-backup": {
    title: "Server Backup",
    purpose: "Saves your roles and channels so you can recover them after a raid or an accident.",
    steps: ["Tap + Create New and name the backup.", "Save it after any big server change.", "To recover, find the backup under Active Backups and restore it, then confirm."],
    tips: ["Restoring only recreates what's missing by name. It never deletes or overwrites what already exists.", "Messages aren't backed up, only roles and channels."],
  },
  "/role-manager": {
    title: "Role Manager",
    purpose: "Give and take members' roles, change many at once, give roles for a set time, and see every change.",
    before: ["Spartacus's role must sit above every role you want to manage. Greyed-out roles show why they can't be changed."],
    steps: [
      "Members: search someone, tap ✕ on a role to take it, or pick a role (and an optional time) and press Give.",
      "Bulk: pick give or take, the role, and who (everyone, has a role, doesn't have a role, joined recently). Check the count, then Run. Undo works for 24 hours.",
      "Timed Roles: see roles given for a set time, and end one early.",
      "History: every change made through Spartacus, with who did it.",
      "Settings: staff roles that can use /role, a log channel, and roles to hide.",
    ],
    members: ["Staff can use /role give, /role take and /role list in Discord. /role give has an optional time, like 2h, 3d or 1w."],
    tips: ["Nobody can give a role at or above their own top role.", "Roles with powerful permissions, like Administrator or Ban Members, are server-owner only."],
  },
  "/verification": {
    title: "Verification",
    purpose: "Posts a Verify panel. New members pass your checks to get a role that unlocks the server.",
    before: ["Create a Verified role, and set your channels so only that role can see them.", "Make sure new members can see the channel the panel goes in."],
    steps: [
      "Settings has 8 steps. Use Next to move through them.",
      "Channel & Role: pick the Verified role and the panel channel.",
      "Verify Message: write the panel or pick a saved embed, and set the button text and emoji.",
      "Verify Method: One Tap, or a Captcha where they tap the matching code.",
      "Safety Checks: minimum account age, a profile picture, and what happens after too many wrong captcha answers.",
      "Join Extras: an Unverified role, a log channel and a DM.",
      "Reminders & Kick: DM people who haven't verified, then kick them after a set time.",
      "Button Messages: what each reply says.",
      "Maintenance: repost the panel, or verify everyone already in the server.",
      "Check the Activity tab to see who verified, who got blocked and who got kicked.",
    ],
    members: ["Members press Verify or run /verify. Both do the same checks."],
    tips: ["Spartacus's role must sit above the Verified and Unverified roles.", "Turning this on in a server that already has members? Use Verify Everyone Already Here so nobody gets locked out."],
  },
  "/rules-gate": {
    title: "Rules",
    purpose: "Posts your rules with an I Agree button, and clicking it gives members a role.",
    before: ["Create a rules channel and a role to grant."],
    steps: [
      "Settings has 8 steps. Use Next to move through them.",
      "Channel & Role: pick where it posts and the role it grants.",
      "Rules Message: pick a saved embed or write your rules.",
      "Onboarding Extras: role swaps, a log channel, a DM and minimum account age.",
      "Sections: optional buttons for each topic.",
      "Decline Option: an optional I Don't Agree button.",
      "Reminders: an optional DM for members who haven't agreed. Its time is in UTC.",
      "Button Messages: what each button says back.",
      "Maintenance: make everyone agree again after a rules change.",
      "Check the Activity tab to see who has agreed.",
    ],
    tips: ["Watch the red box in the preview. It warns you if Discord would reject the embed."],
  },
  "/honeypot": {
    title: "Honeypot",
    purpose: "A trap channel. Anyone who posts in it is banned, soft banned, kicked or timed out automatically, which catches spam bots and hacked accounts.",
    before: ["Create a channel just for this. Never use a normal channel."],
    steps: [
      "On Settings, pick the Honeypot Channel.",
      "Pick what happens to them: Ban, Soft ban, Kick or Timeout. For Timeout, set how long.",
      "Leave Delete what they posted on to remove the message that set it off.",
      "On Channel Message, turn on Post a message in the honeypot channel and design the warning in the editor.",
      "Turn on Show a counter and pick what it counts: this server all time, this server's last 7 days, or every server.",
      "Leave Show a Honeypot Stats button on so anyone can see the numbers privately.",
      "Turn the module on. The message posts when you save.",
      "Open the Stats tab to see this server's numbers, live totals for every server, and who was caught recently.",
    ],
    members: ["Anyone can tap Honeypot Stats on the message. Only they see the reply."],
    tips: [
      "Members with Manage Messages are never caught, so staff can post in the channel to check it.",
      "The counter on the message updates by itself after each catch, and every 10 minutes.",
      "Placeholders like {action} and {count} work anywhere in the message.",
    ],
  },
  "/perm-watch": {
    title: "Perm Watch",
    purpose: "Alerts you when a role's permissions change, especially a new Administrator grant.",
    steps: ["Pick a private staff Alert Channel.", "Turn the module on.", "Test it by changing a harmless role's permissions."],
  },

  "/welcome": {
    title: "Welcome",
    purpose: "Greets new members and says goodbye when they leave.",
    steps: [
      "Pick the Welcome Channel.",
      "Write the Welcome Message and Goodbye Message. {user} and {server} fill in automatically.",
      "Turn on Send as Embed for a designed post, and set its title and color.",
      "Add messages under Random Greetings if you want variety.",
      "Check the Live Preview, then use Send Test.",
    ],
    tips: ["When Random Greetings has enabled greetings, the bot picks from those instead of the Welcome Message."],
  },
  "/reaction-roles": {
    title: "Reaction Roles",
    purpose: "Lets members pick their own roles with reactions, buttons or a dropdown, and can give roles on join.",
    before: ["Create the roles, and move Spartacus's role above them."],
    steps: [
      "On Panels, tap + Create New and name the panel.",
      "Pick the channel and Layout: reactions, buttons or dropdown.",
      "Add each option with an emoji, label and role.",
      "Check the preview, then save. It posts within a few seconds.",
      "On Join Roles, add roles every new member should get.",
    ],
    tips: ["Saving edits the posted message instead of sending a new one.", "Emojis must come from your server or another server Spartacus is in."],
  },
  "/sticky-messages": {
    title: "Sticky Messages",
    purpose: "Keeps a message at the bottom of a channel by reposting it after new messages.",
    steps: [
      "Tap + Create New.",
      "Pick the channel and write the message, or use a saved embed.",
      "Set Repost after: how many messages people send before it moves back to the bottom. Every message, or 3, 5, 10…",
      "Add buttons if you want them.",
      "Check the preview and tap Set Sticky.",
    ],
    members: ["Staff can also use /sticky set, remove, list and preview."],
    tips: ["Busy channel? Set Repost after to 5 or 10 so the sticky doesn't fill the chat."],
  },
  "/starboard": {
    title: "Starboard",
    purpose: "Reposts messages that get enough ⭐ reactions into a best-of channel.",
    steps: ["Create a channel like #starboard.", "Pick it as the Starboard Channel.", "Set the ⭐ Threshold. 3 to 5 suits a smaller server.", "Turn the module on."],
    members: ["Members react with ⭐. The bot posts the message at the threshold and updates the count as stars are added."],
    tips: ["Only ⭐ counts.", "Only text is copied, so image-only posts need the jump link."],
  },
  "/temp-channels": {
    title: "Temp Channels",
    purpose:
      "Members get their own voice channel that deletes itself when empty. There are two ways in, and you can use both: joining a lobby voice channel, or picking a game on a panel in a text channel.",
    before: ["Create a lobby voice channel and a category for the new channels.", "For the panel, pick the text channel it goes in, like #looking-for-group."],
    steps: [
      "Tap + Create New and name the lobby.",
      "Optional steps have an On/Off switch in their header. Steps without one are always used.",
      "Step 1, Join to Create (switch): pick the Lobby Voice Channel and the Spawn Category. Turn it off if you only want the panel.",
      "Step 2, Channel Settings: set the Name Format, User Limit, Bitrate and Delete After Empty.",
      "Step 3, Controls: put each squad's buttons in its voice channel chat, or in a private thread (in a text channel you pick) that only the creator is added to.",
      "Step 4, Game Picker (switch): add your games with an emoji, channel name and limit. Turn on Group Squads by Game to put each game's squads in their own category. Off keeps the Name Format.",
      "Step 5, Create Panel (switch): pick a text channel to post an embed with a game dropdown, then edit its title, description and color.",
      "Step 6, How It Works Guide (switch): edit the guide members see, or reset it to the built-in one.",
      "Test both ways: join the lobby voice channel, and pick a game on the panel.",
    ],
    members: [
      "Join the lobby voice channel to get a squad channel and be moved into it. Its chat has a What are you playing? menu to name it for a game, or ✏️ Custom name.",
      "Or pick a game on the panel. The channel is made, named for that game and put in its category, with no menu since the game is already picked. Anyone in voice is moved in; others get a link and 2 minutes to join.",
      "The buttons are in the voice channel's chat (the 💬 next to its name), or in a private thread only the creator is added to, depending on step 3. Only the channel's creator can use them.",
      "🔒 Lock / Unlock: locking lets only the people inside right now join. Unlocking opens it again.",
      "✏️ Rename: type a new name. 👥 Limit: 1 to 99 people, or 0 for no limit.",
      "❓ How it works (on the panel and in every squad channel): shows the guide privately. Anyone can use it.",
      "Each person can have one squad at a time. When everyone leaves, the channel is deleted, and its game category too once it's empty.",
      "There are no slash commands for temp channels. Everything is done from the lobby, the panel and the buttons.",
    ],
    tips: [
      "Spartacus needs Manage Channels and Move Members.",
      "Discord allows 2 renames per channel every 10 minutes.",
      "Server emojis show in the menus, but channel and category names only take standard emojis.",
    ],
  },
  "/ai-chat": {
    title: "AI Chat",
    purpose: "Members chat with the bot in its own channel, or mention it, and it replies using AI.",
    before: ["An Anthropic API key must be set up on the bot."],
    steps: ["Pick the AI Channel. The bot answers every message there and stays quiet everywhere else.", "Tick Only answer when @mentioned if it should wait to be mentioned in that channel.", "Or leave the channel empty to have it answer anywhere it's mentioned.", "Write its Personality / System Prompt.", "Turn the module on.", "Type in the AI channel to test it."],
    tips: ["Each reply is an API call, so restricting it to one channel helps control cost."],
  },
  "/birthdays": {
    title: "Birthdays",
    purpose: "Celebrates members on their birthday with a post.",
    steps: [
      "Pick the Announcement Channel, and a Ping Role if you want one.",
      "Write the Fallback Message, or pick a saved embed.",
      "Turn on the button panel and pick a Button Channel so members can tap to add their birthday.",
      "Use Send Test to check the post.",
      "Check Saved Birthdays, and Remove any entries if needed.",
    ],
    members: ["Members use /birthday set, view and remove."],
  },
  "/member-milestones": {
    title: "Member Milestones",
    purpose: "Celebrates join anniversaries like 1 year and 2 years. It's separate from Birthdays.",
    steps: ["Pick the Milestones Channel.", "Turn the module on."],
    tips: ["It posts once a day, in one message listing everyone with an anniversary that day."],
  },
  "/confessions": {
    title: "Anonymous",
    purpose: "Members post anonymous messages with /confess.",
    steps: ["Create a channel, and pick it as the Anonymous Channel.", "Turn the module on.", "Post a test with /confess."],
    members: ["Members run /confess and type their message. Their name isn't shown or saved."],
    tips: ["No history is stored, so you can't find out who posted something. Delete rule-breaking posts by hand, and turn this off if it's misused."],
  },
  "/events": {
    title: "Event Scheduler",
    purpose: "Create raids, streams or meetings with signups that update live in Discord.",
    steps: [
      "Tap + New Event.",
      "Enter the title, description and channel. You can load a template first.",
      "Set the Start Time and its time zone, and how many minutes before to send a reminder.",
      "Choose your RSVP Buttons and embed style, and check the preview.",
      "Save it. The signup post appears in your channel.",
      "Use the calendar, Current Events and Scheduled Events views to manage it.",
    ],
    members: ["Members tap RSVP buttons. Staff can also use /event create, edit and remove."],
    tips: ["Save reusable settings under Event Templates.", "Set a Reminder Mention Role under Event Defaults to ping before events."],
  },
  "/lfg": {
    title: "LFG",
    purpose: "Members in voice run a command to call for teammates, pinging a role.",
    steps: [
      "Tap + Create New.",
      "Choose the Trigger word, used as !word and /word.",
      "Pick the Locked Channel and an optional Ping Role.",
      "Write the Announcement Message, or use a saved embed.",
      "Edit the two hidden error messages.",
      "Add Categories for playlists like Ranked and Standard, each with its own role.",
    ],
    members: ["Members join voice, then run the command in the locked channel."],
    tips: ["Slash commands can take a little time to appear after you add one."],
  },

  "/embed-creator": {
    title: "Embed Creator",
    purpose: "Design embeds to send once or save for other modules to use.",
    steps: [
      "Tap + Create New, or Edit a saved embed.",
      "Write the optional message text.",
      "Fill in each embed. Tap + Add Embed for more, up to 10.",
      "Tap + Add Row for buttons or select menus.",
      "Check Live Preview and the Discord limits card, which warns about anything Discord would reject.",
      "Tap Save to Library to reuse it, or pick a channel and tap Send via Bot.",
    ],
    tips: ["Use Send via Webhook to post with a custom name and avatar.", "Use the arrows or drag handle to reorder embeds."],
  },
  "/announcements": {
    title: "Announcements",
    purpose: "Write announcements, queue them, schedule them or publish them right away.",
    steps: [
      "On the Announcement tab, pick the Channel.",
      "Set a Schedule and time zone, or leave it empty to publish by hand.",
      "Write the message and build any embeds and buttons, or use a saved embed.",
      "Check Live Preview.",
      "Tap Queue for Scheduled Time or Save to Queue at the bottom.",
    ],
    tips: ["Publish Now sends right away and ignores the schedule.", "Once published, it can't be edited. Use Resend under Recently Sent for a new copy."],
  },
  "/stream-schedule": {
    title: "Stream Schedule",
    purpose: "Set up each streamer once, then plan up to a month of streams in a few taps. The schedule posts in Discord and keeps itself up to date.",
    steps: [
      "⚙ Post settings: pick the schedule channel and your time zone. Turn on Discord events if you want members to tap Interested.",
      "Streamers: tap Add streamer. Add their socials (tap Add a social for more) and turn on Live where they stream.",
      "Set their usual game, title, start time and length. These fill in every new stream.",
      "Weekly Planner: pick the streamer, then tap ＋ on a day and press Add. Use Add several days to pick days across the month.",
      "Turn on Repeat every week for a regular stream. Tap a stream to change it, skip one day, or remove it.",
      "Recent Streams: tap Same time to add a stream you did lately again.",
      "Turn the module on at the top of the page.",
    ],
    tips: [
      "Games and categories you use are saved and suggested next time. Forget one on the Streamers tab.",
      "Changing a streamer's socials updates all their planned streams.",
      "Streamers can still add themselves with /schedule add in Discord.",
    ],
  },
  "/stream-extras": {
    title: "Stream Extras",
    purpose: "Extras for your streamers: a Live role while they stream, Twitch clips with votes, and rewards for viewers who chat.",
    steps: [
      "Live role: on Going Live, pick the Live role and the streamer role. Members with the streamer role run /mystream link to connect their channel.",
      "Clips: turn on Post clips and pick a channel. New clips from the Twitch streamers on your Going Live list are posted with a 🔥 vote button.",
      "Clip of the Week: pick a day. The most-voted clip of the last 7 days is posted.",
      "Viewer rewards: turn it on and choose the coins and XP. Members run /link twitch and type their code in a live chat to prove the name is theirs.",
      "Turn the module on at the top of the page.",
    ],
    members: [
      "/schedule view shows the schedule. /link twitch connects a Twitch name. /mystream link (streamers) connects a channel.",
    ],
    tips: [
      "Clips and viewer rewards need Twitch set up on the bot (TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET), and clips come from the streamers on your Going Live list.",
      "Clips only come from Twitch. Rewards only count Twitch chat.",
      "The bot reads Twitch chat only for streamers who are live, and never posts there.",
      "Coins need the Economy module on and XP needs Leveling on.",
    ],
  },
  "/pre-stream": {
    title: "Pre-Stream Checklist",
    purpose: "Your list of things to check before you go live. Run /prestream in Discord and tap each one as you do it.",
    steps: [
      "Add, change, move or remove items on this page. Up to 15.",
      "Press Reset to start over from the starting list.",
      "Turn the module on at the top of the page.",
      "Before each stream, run /prestream in Discord and tap the items as you go.",
    ],
    members: ["/prestream shows the checklist. Only the person who runs it sees it."],
    tips: [
      "Below the list, /prestream also shows what the bot knows: your linked channels, connected accounts and your next scheduled stream.",
      "Ticks aren't saved. Every /prestream starts fresh.",
    ],
  },
  "/overlays/money": {
    title: "Money Counter",
    purpose: "A TOTAL MONEY box on stream that you change with a Stream Deck button or from this page.",
    steps: [
      "Copy the OBS link. In OBS add a Browser source, untick Local file, paste the link, and set Width 1400 and Height 500. Drag it where you want it.",
      "Pick an animation (10 to choose from, like Bounce, Money rain, Jackpot, Spin or Glitch) and where the green +$ / red −$ shows. Each one plays in the preview when you pick it.",
      "Pick the box look, font, corners, outline, what it does while nothing's happening, the number color, the +$ / −$ style and size, the speed and a sound. Turn on Big win celebration or Short numbers if you want them.",
      "Change the words on top, the $ and the size under the preview if you want.",
      "Use Add, Take away or Set to this to change the total from here.",
      "For the Stream Deck: get plugin 1.2 or newer on the Stream Deck page, drag Spartacus → Money Counter onto a key, type an amount and pick Add or Set.",
    ],
    members: ["Viewers see the total on your stream. It rolls up to the new number and shows the change floating up."],
    tips: [
      "Make one key per amount, like +100000, +1000000 and -100000. A key set to 0 is a reset button.",
      "On a Stream Deck +, the Money Dial adds or takes away the amount per click. Press it twice to reset.",
      "Make it bigger with the Size slider instead of stretching it in OBS, so it stays sharp.",
      "The background is see-through on stream. The checkered pattern only shows in the preview.",
      "Using a sound? In the OBS Browser source, tick Control audio via OBS so it plays in your stream.",
    ],
  },
  "/overlays/kd": {
    title: "K/D Counter",
    purpose: "KILLS and DEATHS (and your K/D) on stream, changed with Stream Deck buttons or from this page. Same looks and animations as the Money Counter.",
    steps: [
      "Copy the OBS link. In OBS add a Browser source, untick Local file, paste the link, and set Width 1400 and Height 500. Drag it where you want it.",
      "Pick an animation (Bullets fly in and hit the wall, or any of the others) and where the +1 / −1 shows. Each one plays in the preview when you pick it.",
      "Pick the layout (side by side, stacked or one line), the look, font, colors, sound and the rest.",
      "Turn on Show K/D and Kill streak if you want them, and pick how many kills make a streak.",
      "Use +1 and −1 to change kills and deaths from here, or Reset to 0 at the start of a session.",
      "For the Stream Deck: get plugin 1.3 or newer on the Stream Deck page, drag Spartacus → Kill / Death onto a key, pick Kills or Deaths and type 1.",
    ],
    members: ["Viewers see your kills and deaths on stream, with an animation each time one changes and a banner on kill streaks."],
    tips: [
      "A reset key: pick Both, type 0 and pick Set it to the amount.",
      "On a Stream Deck +, the Kill / Death Dial adds kills as you turn it and a death when you press it.",
      "A death starts the kill streak over.",
      "The background is see-through on stream. The checkered pattern only shows in the preview.",
    ],
  },
  "/overlays": {
    title: "Overlays",
    purpose: "Everything you put on stream with OBS, in one place: your socials, a money counter and a kill/death counter.",
    steps: [
      "Tap an overlay to set it up.",
      "Each one has its own OBS link. In OBS add a Browser source, untick Local file and paste the link.",
      "Change the look on the overlay's page; the stream picks it up by itself.",
    ],
    tips: ["The tabs at the top of each overlay page switch between them.", "The Money and K/D counters work with the Spartacus Stream Deck plugin."],
  },
  "/stream-deck": {
    title: "Stream Deck",
    purpose: "Control Spartacus from an Elgato Stream Deck: 50 keys and dials for raids, slowmode, squads, tickets, your overlays and more.",
    steps: [
      "Download the Spartacus plugin here and double-click it. The Stream Deck app adds a Spartacus section.",
      "Make a connection key on this page and paste it into any Spartacus key's settings.",
      "Drag keys and dials onto your Stream Deck. Each one shows its live state.",
    ],
    tips: ["Needs the Stream Deck plan. Keys for overlays need the Streamer Kit, and keys for Pro features need Spartacus Pro.", "Cancel a key here any time; that Stream Deck stops working straight away."],
  },
  ...overlayGuides(),
  ...toolGuides(),
  "/overlays/socials": {
    title: "Socials",
    purpose: "Your names on Twitch, Kick, YouTube, TikTok, X, Discord and Instagram in one place. Show them on stream with an OBS overlay, and post them in Discord as one clean message.",
    steps: [
      "Your names tab: type your name on each platform. Tick Stream to show it on the overlay and Post to put it in the Discord post. The arrows change the order.",
      "On stream tab: pick Sticker (all in one row) or Gold bar (one at a time), where it sits, its size and timing.",
      "Copy the OBS link. In OBS add a Browser source, untick Local file, paste the link, and set 1920 by 1080. Tick Shutdown source when not visible and Refresh browser when scene becomes active.",
      "Discord post tab: pick Embed or Plain, a channel, the heading and the line of text, then press Post in Discord.",
    ],
    members: ["Viewers see the overlay on your stream.", "Members see one post with an icon and a link for each platform."],
    tips: [
      "Platforms with the same name share one name on the Sticker overlay, wherever they are in the list.",
      "Everything saves by itself, and the overlay on stream updates within about 20 seconds. You never need a new OBS link.",
      "Changed a name? Press Update post and the same Discord message is edited.",
      "The icons in the post are Spartacus's own emojis, so nothing needs uploading.",
    ],
  },
  "/follow-reminder": {
    title: "Follow Reminder",
    purpose: "Asks your Kick and Twitch chat to follow every so often while you're live. It's one of your Chat Commands timed messages, with a chat preview and ready wordings.",
    steps: [
      "Connect Kick and/or Twitch on Stream Growth › Accounts, so Spartacus can post in your chat.",
      "Pick a wording or write your own. Press Play to see it in the chat preview.",
      "Pick how often, then flip the switch on.",
    ],
    members: ["Viewers see the reminder in your chat, posted as your channel."],
    tips: [
      "It waits for a few chat messages first, so it never talks to an empty chat. 2 is good for a small chat.",
      "Every 15 to 20 minutes is plenty. More often feels spammy.",
      "It's the same message as on Chat Commands › Timed messages, so changing one changes both.",
    ],
  },
  "/chat-commands": {
    title: "Chat Commands",
    purpose: "Commands like !discord, !uptime and !so in your Kick and Twitch chat. Spartacus answers as your own channel, can play a sound, show a pop-up, change your overlays, and set off Lumia Stream, Streamer.bot or OBS. Timed messages post by themselves while you're live.",
    steps: [
      "Connect Kick and/or Twitch on Stream Growth › Accounts. If you connected before Chat Commands, connect again so Spartacus can post in chat.",
      "Kick only: in your Kick app settings, also tick the chat:write scope.",
      "Commands: turn on the ones you want, tap Edit to change the reply, who can use it, the wait between uses, the sound, the pop-up, or what it sends to another app.",
      "Sounds and pop-ups: add the Command alerts overlay to OBS (link on the Other apps tab).",
      "Lumia Stream, Streamer.bot, OBS: fill in the Other apps tab, then copy the Command alerts link again and paste it into OBS.",
      "Timed messages: write them and pick how often. They only post while you're live and chat is active.",
    ],
    members: [
      "Viewers type the commands in your Kick or Twitch chat. Mods can use the mod ones (like !so name, !need 2, !win).",
    ],
    tips: [
      "{user}, {target}, {uptime}, {game}, {count}, {random:1-6} and {pick:a|b|c} fill themselves in. Tap one under the reply box to add it.",
      "Mods and you skip the wait between uses.",
      "The Test button runs the command for real: it replies in your chat and plays on the Command alerts overlay.",
      "Run links let Lumia, Streamer.bot or a Stream Deck run any command without anyone typing it.",
      "Kick and Twitch chat only for now. TikTok and YouTube don't let other apps read their live chat yet.",
    ],
  },
  "/stream-growth": {
    title: "Stream Growth",
    purpose: "Help your streams grow: countdown pings, friends to raid and shout out, a who's-live board, a recap after each stream, Viewer of the Week, game nights, title updates and chat ranks.",
    steps: [
      "Countdown: pick a channel and a Stream Ping role. Posts go out 1 hour and 10 minutes before each stream on your Stream Extras schedule, and members tap 🔔 to get the role.",
      "Friends & raids: add the streamers you're friends with. When one goes live it's posted in the raid channel, and when your stream ends you get a list of who to raid.",
      "Live board: pick a channel. One message shows everyone streaming right now, and updates itself.",
      "Recap: pick a channel. After each stream it posts the time, peak viewers, new followers, top chatters and the best clip.",
      "Viewer of the Week: pick a day, a channel and a role. The most active viewer in stream chat (and in Discord while you're live) wins the role for a week.",
      "Game nights: pick a channel and a role to ping. Then run /gamenight in Discord.",
      "Accounts: connect your Twitch or Kick to change your title from Discord with /title and to count new followers.",
      "Chat ranks: press Create rank roles. Members move from Recruit to General as their level goes up.",
      "Turn the module on at the top of the page.",
    ],
    members: [
      "/so name gives a streamer a shoutout. /title changes your title and game. /gamenight creates a game night. /link kick connects a Kick name for rewards.",
    ],
    tips: [
      "The countdown uses the schedule from Stream Extras, so add your streams there first.",
      "Kick chat, follows and title changes need the Kick account connected, and webhooks switched on in your Kick app (see the Accounts tab).",
      "Recaps and the Going Live list work for every platform. Follower counts need a connected Twitch or Kick account.",
      "Rank icons need a server with Boost level 2. Without it the roles are still made, just without icons.",
    ],
  },
  "/quote-of-the-day": {
    title: "Quote & Question of the Day",
    purpose: "Posts a quote and a question every day. Each one has its own tab, channel, time, message and list.",
    steps: [
      "Open the Quote of the Day tab and turn on Post a Quote of the Day.",
      "Pick the Channel, and a Ping Role if you want one.",
      "Set the Post Time, Time Zone and Days.",
      "Design the post in the editor: message text, embeds, buttons, or a saved embed. Use {quote} and {author} where the quote goes.",
      "Under Your Quotes, add your own one at a time or several at once. Leave the built-in list on to mix in ready-made ones.",
      "Tap Send Test to check how it looks.",
      "Open the Question of the Day tab and repeat. Pick the same channel to post both in one place, or a different one to keep them apart.",
      "Turn the module on at the top of the page.",
    ],
    members: ["With Open a thread under each post on, members answer the question in its thread."],
    tips: [
      "Nothing repeats until every entry has posted once.",
      "Post Now counts as today's post. Send Test doesn't.",
      "Turning a feed on after today's time has passed starts it tomorrow.",
    ],
  },
  "/matches": {
    title: "Matchmaking",
    purpose: "An always-open matchmaking board with teams, tournaments for those teams, one-off match setups and leaderboards, for any game.",
    steps: ["Open the Guide tab on this page for the full walkthrough, with previews and a setup checklist.", "Add your games on the Games tab.", "Set up your Lobby on the Voice tab.", "Set up the Matchmaking and Leaderboard tabs, then run a tournament from the Tournaments tab.", "Customize wording on the Messages tab."],
  },
  "/giveaways": {
    title: "Giveaways",
    purpose: "Posts a giveaway with an Enter button and picks winners automatically.",
    steps: [
      "Pick the Channel and enter the Prize.",
      "Add an optional message, image, color or saved embed.",
      "Set the number of Winners.",
      "Set Ends At and the time zone.",
      "Check the preview, then tap Start Giveaway.",
    ],
    members: ["Members tap Enter. Staff can run /giveaway-reroll with the message ID to pick a new winner."],
    tips: ["There's no edit option once a giveaway starts, so check the end time first."],
  },
  "/invite-tracker": {
    title: "Invite Tracker",
    purpose: "See who brings people in and who stays, and reward members automatically when the people they invite stay.",
    steps: [
      "Turn the module on at the top. Spartacus adds the /invites command to your server.",
      "Goals & rewards: tap Add a goal. Pick how many invited people must stay, and for how many days.",
      "Pick the rewards: a role, economy coins, giveaway entries, or a mix. Turn on Repeat to pay out every time.",
      "Command: rename it if you like, lock it to one channel, and pick who can use it and who sees the leaderboard.",
      "Rules: ignore brand-new accounts, and pick channels for the join log and goal announcements.",
      "Tap Save at the bottom.",
    ],
    members: ["Members run /invites link to get their own invite link, and /invites me to see how close they are to the next goal."],
    tips: [
      "Members should use /invites link, so every join is counted for them.",
      "Giveaway entries go into your Giveaways module. Each entry is one more ticket in the draw.",
      "Rewards are checked every 10 minutes. Turn on Staff approve rewards first to check them yourself.",
    ],
  },  "/polls": {
    title: "Polls",
    purpose: "Posts a colored poll with emoji options and live results.",
    steps: [
      "Tap + Create New and follow the steps.",
      "Write the Question and pick Post In Channel.",
      "Add the emoji options.",
      "Choose results style, colors and duration.",
      "Choose extras like write-in answers, multiple answers, locked answers, or hiding results until the end.",
      "Check the Live preview and post it.",
    ],
    members: ["Members react to vote."],
    tips: ["Use Stop Now under Active Polls to end one early."],
  },
  "/stream-alerts": {
    title: "Going Live",
    purpose: "Posts an alert when your streamers go live on Twitch, YouTube, Kick or TikTok, and for anywhere else with /golive.",
    before: ["Make an alerts channel, and optionally a ping role and a “🔴 Live Now” role."],
    steps: [
      "The page has three tabs: Active, Settings and Guide.",
      "Active: who's live right now, every streamer with Check now and Send test, and Add a Streamer.",
      "Settings has 7 steps: Where Alerts Go, Message Text, Embed, Watch Button, While Live, When It Ends, and Manual & Discord.",
      "The Embed step has the full builder (title, text, color, images, author, footer, fields), and the Watch Button step has the emoji picker.",
      "Prefer Discord? Run /golive setup and answer the same questions one at a time.",
    ],
    members: ["Streamers run /golive start to announce their stream, and /golive end when they're done."],
    tips: ["Twitch and Kick need their free app keys set on the bot. Active warns you if one is missing.", "TikTok has no official way to check, so it's in beta. /golive always works."],
  },
  "/commands": {
    title: "Custom Commands",
    purpose: "Make your own /commands that can do anything Spartacus can (messages, roles, channels, permissions, onboarding, moderation and more), plus !text triggers.",
    steps: [
      "Slash commands tab: tap + New command, or start from a template like /mute or /squad.",
      "Name it and write what it does.",
      "Pick who can use it, and optionally a channel and a cooldown.",
      "Add inputs it asks for (a member, a role, text, a number…). Use them in steps as {name}; {me} is whoever ran it.",
      "Add steps from the list of 95 actions, then write the reply. Tap Create command, and it's in Discord right away.",
    ],
    members: ["Type / in Discord and pick the command. Risky ones (⚠️) ask Yes, do it first."],
    tips: [
      "Every run is in the Command Log tab, with what each step did and why any step failed.",
      "Spartacus can only act on members and roles below its own role, so keep its role near the top.",
      "Turn off \"They need each step's Discord permission\" to let members use a command for something they normally can't, like making their own voice channel.",
      "Text triggers (!socials) are on their own tab and work as before.",
    ],
  },
  "/weekly-recap": {
    title: "Weekly Recap",
    purpose: "Posts a Monday recap of your top-leveled and richest members.",
    before: ["Turn on Leveling, Economy or both, since the recap uses them."],
    steps: ["Pick the Recap Channel.", "Use Send Test to preview it.", "Turn the module on."],
    tips: ["It posts every Monday at 13:00 UTC."],
  },
  "/bump-reminder": {
    title: "Bump Reminder",
    purpose: "Reminds your server to bump on Disboard once the 2-hour cooldown ends.",
    before: ["Disboard must be in your server."],
    steps: ["Pick the Bump Channel.", "Pick an optional Mention Role.", "Turn the module on. The reminder starts by itself (it says the bump is ready), and each /bump restarts the 2-hour timer.", "In Discord, tap DM me when it's ready under the bump message to get a DM (a phone notification) every time."],
    tips: ["Missed alerts repeat every 2 hours for a day, then every 6 hours, until someone bumps.", "Spartacus can't bump for you: Discord doesn't let bots run another bot's commands, and Disboard bans auto-bumping."],
  },
  "/suggestion-analytics": {
    title: "Suggestion Analytics",
    purpose: "Posts a weekly digest of the most-upvoted suggestions.",
    steps: ["Pick the Digest Channel.", "Turn the module on."],
    members: ["Members post with /suggest. Staff use /approve-suggestion and /deny-suggestion with the ID on the embed."],
  },
  "/partnerships": {
    title: "Server Partnerships",
    purpose: "Keeps a list of the servers you partner with.",
    steps: ["Tap + Create New.", "Enter the Partner Server Name.", "Add an Invite Link if you have one.", "Pick the Type.", "Tap Create Partnership."],
  },

  "/growth-analytics": {
    title: "Growth Analytics",
    purpose: "A daily snapshot of member count and messages, so you can see trends.",
    steps: ["Turn the module on.", "Come back after a few days, once snapshots have built up.", "Read the Member Count and Messages / Day charts."],
    tips: ["Snapshots are taken once a day at midnight UTC."],
  },
  "/playing-now": {
    title: "Playing Now",
    purpose: "A one-tap \"I'm on, who wants to play?\". Members get a role shown at the top of the member list and a post others can join. It clears itself when time's up, when they tap I'm done, or when they leave voice.",
    before: ["A channel for it, like #playing-now.", "Spartacus needs Manage Roles, with its role above the two roles."],
    steps: [
      "Pick the channel. Spartacus posts the panel there.",
      "Tap Make the roles for me (or pick your own Playing Now and Notify roles).",
      "Set how long posts can last, how often Notify pings, and whether leaving voice ends a post.",
      "Edit the game modes members pick from, then Save and turn the module on.",
    ],
    members: [
      "Tap I'm on now, pick a mode, how many players they need and for how long, then Post it (or add a note).",
      "Others tap Join (the poster gets a ping) or the voice button. Tap Join again to leave. Full squads close.",
      "Tap Notify me to get pinged when someone's on, at most once every 20 minutes.",
    ],
    tips: ["Ended posts are deleted after 15 minutes, so the channel stays clean.", "When 5 or more people are on, a Queue in Matchmaking button shows on the panel."],
  },
  "/raid-alerts": {
    title: "Raid Alerts",
    purpose: "Buttons members tap when their base is being raided. One tap pings your defenders role in the alerts channel with which base it is.",
    before: ["A channel for the buttons, like #raid-panel.", "A channel for the alerts, like #raid-alerts.", "A role to ping, like @Defenders."],
    steps: [
      "Turn it on and pick the channel for the buttons.",
      "Add your bases. Each one gets its own button.",
      "Pick the role to ping and the alerts channel.",
      "Style the message above the buttons, set the rules, then tap Post the panel.",
    ],
    members: [
      "Tap the button for the base being raided. The role is pinged right away.",
      "Then tap how many raiders (1-2, 3-5, 6+), or ↩ Undo within 15 seconds if it was a mistake.",
      "Defenders tap 🛡️ On my way on the alert. Anyone taps ✅ Raid over when it's done.",
    ],
    tips: ["The cooldown stops the same base being alerted twice in a row.", "Prefer a form? Switch the style to 📝 Ask first: one button that asks which base, how many and a note."],
  },
  "/timers": {
    title: "Timers",
    purpose: "Post a countdown in a channel, like 'Movie night starts in 30 minutes'. It counts down by itself, and can post a message when time is up.",
    before: ["A channel to post in, like #events."],
    steps: [
      "Pick how long, or the date and time it ends.",
      "Pick the channel, who to ping, and write the message. Tap a tag like {countdown} to drop in the live countdown.",
      "Pick the options, check the preview, then tap Post timer.",
    ],
    members: ["See the countdown in the channel, shown in their own time zone.", "Get one ping when it's posted, and one more at the end only if you turned that on."],
    tips: ["The big clock is updated once a minute. Edits never send a notification.", "Use +5 min to push a running timer back, or Stop to remove the post."],
  },
  "/counting-game": {
    title: "Counting Game",
    purpose: "Members count upward together, one number per message.",
    steps: ["Create a channel like #counting and pick it as the Counting Channel.", "Turn Reset on Mistake on or off.", "Turn the module on."],
    members: ["Members post the next number. The bot enforces the order."],
  },

  "/tickets": {
    title: "Tickets",
    purpose: "Private support tickets, with panels, types, transcripts and analytics.",
    before: ["Create a category for tickets and a staff role."],
    steps: [
      "On Ticket Types, tap + New type. Set the name, emoji, category, staff roles and open message.",
      "On Panels, tap + New panel, pick the channel and layout, and choose which types it offers.",
      "Save it. The panel posts in your channel.",
      "On Tickets, view and manage open tickets.",
      "On Transcripts, create and find saved copies.",
      "On Automated Assist, add a knowledge base, and use Resources for saved replies.",
      "On Settings, set rules like requiring a close reason.",
    ],
    members: ["Members tap the panel to open a private ticket channel."],
    tips: ["Create a ticket type first, because panels offer types."],
  },
  "/applications": {
    title: "Applications",
    purpose: "Members apply through a panel, answer questions in DMs, and staff review the results.",
    steps: [
      "On Types, tap + New type. Set the name, review channel, staff roles, questions and DM messages.",
      "On Panels, tap + New panel, pick the channel and layout, and choose the types it offers.",
      "Save it. The panel posts in your channel.",
      "Review applications with Accept or Deny in your review channel.",
      "Check the Submissions tab for history.",
    ],
    members: ["Members need DMs open, because the questions arrive there one at a time."],
  },
  "/support-intake": {
    title: "Support DM",
    purpose: "Members DM Spartacus, pick a topic, answer questions, and a private ticket opens for staff.",
    steps: [
      "Tap + New category.",
      "Set the Button Label, Color, Ticket Category and Support Role.",
      "Tap + Add question for each question. Questions can offer up to 25 answer buttons.",
      "Save, then DM Spartacus to test it.",
    ],
    members: ["Staff replies in the ticket go straight to the member's DM."],
    tips: ["Add at least one question, or the category can't finish into a ticket."],
  },

  "/channel-locks": {
    title: "Channel Locks",
    purpose: "Restricts a channel to certain content, like images, links or messages starting with a word.",
    steps: [
      "Tap + Create New and pick the Channel.",
      "Choose what's allowed.",
      "Add Required Prefixes or Banned Words if needed.",
      "Use Restrict to Specific Commands or Restrict Who Can Post Here if needed.",
      "Write the Notice Message people see, then save.",
    ],
  },
  "/slow-mode": {
    title: "Slow Mode",
    purpose: "Sets how often members can message in a channel.",
    steps: ["Pick the Channel.", "Pick a time, or tap Custom.", "Tap Set.", "Use Turn off under Active Slow Mode Channels to remove it."],
    tips: ["This changes Discord's own slow mode setting for the channel."],
  },
  "/stat-channels": {
    title: "Server Stat Channels",
    purpose: "Renames a voice channel to show a live count, like Members: 120.",
    before: ["Create a voice channel for it, and lock it so people don't join."],
    steps: ["Tap + Create New.", "Pick the Channel and Stat Type.", "Set the Name Format, using {stat} and {count}.", "Tap Create Stat Channel."],
    tips: ["Discord limits renames, so it updates every 10 minutes."],
  },
  "/status-channel": {
    title: "Status Channel",
    purpose: "Shows whether Spartacus is online, with uptime and update posts.",
    steps: ["Tap Add Status Channel and pick a channel for the live embed.", "Pick an Uptime History Channel for outage notes.", "Pick a Bot Updates Channel for update notes."],
    tips: ["The channel name's colored dot changes with the bot's status. Discord limits how often it can change."],
  },
  "/server-templates": {
    title: "Server Config Templates",
    purpose: "Copies which modules are on or off from another server you manage.",
    steps: ["Pick the Source server.", "Copy its settings and confirm.", "Open each module and set its channels and roles."],
    tips: ["This overwrites which modules are on or off here, and it can't be undone.", "Only on and off states are copied, never channels, messages or other settings."],
  },

  "/bot-customization": {
    title: "Bot Customization",
    purpose: "Changes Spartacus's look and status. Only the owner can use this.",
    steps: ["Under Identity, set the Avatar, Bot Username and Description.", "Under Status & Activity, set its Status and Activity Type.", "Edit the Support DM message if you use that module.", "Save. One save covers every tab."],
    tips: ["Discord limits how often a bot can change its name."],
  },
  "/owner-panel": {
    title: "Command Center",
    purpose: "Controls bot status and who can use the dashboard. Only the owner can use this.",
    steps: ["Use Bot Status for a manual override, with an optional message.", "Under Access Control, Approve or Deny pending requests.", "Revoke access under Active Access.", "Use + Grant Access to add someone by Discord ID.", "Check the Audit Log for recent activity."],
    tips: ["Read Danger zone actions carefully before using them."],
  },
  "/whats-new": {
    title: "What's New",
    purpose: "Posts update notes for dashboard users. Only the owner can post.",
    steps: ["Tap + Post New.", "Enter the Title and Description.", "Tap Post an Update.", "Delete old entries under Posted Updates."],
  },
};

// Streaming › Overlays › Game, Win/Loss, Timer, Goal bar, Challenge, Discord box
// and Latest follower: one guide each, built from the same steps.
function overlayGuides(): Record<string, PageGuide> {
  const extra: Record<OverlayKind, { step: string; tips: string[] }> = {
    game: { step: "Type a game and press Show it, or tap one of your recent games.", tips: ["Make a Stream Deck key for each game you play: Spartacus → Game, type the game.", "Scramble makes the letters jumble, then land one by one."] },
    message: { step: "Type your messages, one per line. Put {n} where a number goes (like NEED {n} TO JOIN), then use Next, + and − to change it.", tips: ["Turn on Cycle through all messages to have it step through every message by itself.", "Stream Deck: Spartacus → Message Box, pick what the key does (next, +1, squad full, say a message, cycle on/off)."] },
    winloss: { step: "Press +1 under Wins or Losses after each match.", tips: ["A loss ends the win streak.", "Stream Deck: Spartacus → Win / Loss. For a reset key pick Both, type 0 and Set."] },
    timer: { step: "Pick Down (countdown) or Up (stopwatch), then press Start. +1 min, +5 min and −1 min change it while it runs.", tips: ["In the last 10 seconds it turns red and pulses each second, then your words show.", "Stream Deck: Spartacus → Timer, pick Start / pause, Restart or Add minutes."] },
    goal: { step: "Type your goal, then use +1 or +10 as you go. Turn on Count Kick follows to have it move by itself.", tips: ["Reaching the goal shows a banner and confetti.", "Stream Deck: Spartacus → Goal Bar."] },
    challenge: { step: "Type what you're counting (like SQUATS OWED), then use +1 and −1.", tips: ["Turn on Going up is bad for things you owe, so adding shows red.", "Stream Deck: Spartacus → Challenge."] },
    discord: { step: "Check your invite. Leave it empty to use the Discord invite from Overlays › Socials.", tips: ["The member and online counts come from your server by themselves, about every minute."] },
    ticker: { step: "Kick follows show by themselves. You can also pick Follower, Sub or Raid, type a name and press Show it.", tips: ["Turn on Show the last 3 to list the ones before.", "Kick follows need Kick set up in Stream Growth."] },
  };
  return Object.fromEntries(
    OVERLAY_KINDS.map((k) => [
      `/overlays/${k}`,
      {
        title: OVERLAYS[k].title,
        purpose: `${OVERLAYS[k].line} Same looks and animations as the counters.`,
        steps: [
          extra[k].step,
          "Copy the OBS link. In OBS add a Browser source, untick Local file, paste the link, and set Width 1400 and Height 500. Drag it where you want it.",
          "Pick an animation, the look, font, colors and sound under the preview. Each one plays in the preview when you pick it.",
        ],
        members: ["Viewers see it on your stream, with an animation each time it changes."],
        tips: [...extra[k].tips, "The background is see-through on stream. The checkered pattern only shows in the preview."],
      },
    ]),
  );
}
// Streaming › Overlays › stream tools: one guide each, built from the tool's own words.
function toolGuides(): Record<string, PageGuide> {
  return Object.fromEntries(
    TOOL_KINDS.map((k) => {
      const t = TOOLS[k];
      const full = ["scenes", "cam", "chat", "stats"].includes(k);
      return [
        `/overlays/${k}`,
        {
          title: t.title,
          purpose: `${t.line} Same looks, fonts and colors as your other overlays.`,
          steps: [
            ...(t.auto ? [t.auto] : []),
            ...(t.buttons.length ? [`Use the buttons at the top (${t.buttons.map((b) => b[0]).join(", ")}). The preview plays them too.`] : []),
            "Copy the OBS link. In OBS add a Browser source, untick Local file, paste the link, and set Width 1920 and Height 1080 (the full screen).",
            "Pick the look, font, colors and sound under the preview. It saves by itself.",
          ],
          members: ["Viewers see it on your stream."],
          tips: [
            "Stream Deck: drag Spartacus → Overlay Tool onto a key and pick what it does (plugin 1.5 or newer).",
            full ? "It covers the whole screen, but the see-through parts don't hide anything." : "The background is see-through on stream. The checkered pattern only shows in the preview.",
          ],
        },
      ];
    }),
  );
}
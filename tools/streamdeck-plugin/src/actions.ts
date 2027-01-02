// Every Spartacus action: what it's called, its icon, which settings it uses,
// and whether it's a key or a Stream Deck + dial.

export type Field = "channel" | "voice" | "vox" | "role" | "ping" | "module" | "embed" | "game" | "text" | "question" | "prize" | "minutes" | "count" | "streamer" | "link" | "note" | "slow" | "liveChannel" | "safeChannel" | "confirm" | "amount" | "moneyMode" | "stat" | "gameName" | "wlStat" | "timerOp" | "toolCmd" | "overlayId" | "msgOp" | "msgText" | "cmdName" | "sampler" | "sampdevs" | "voice";

export interface ActionDef {
  id: string;
  name: string;
  icon: string;
  glyph: string; // a Lucide icon name, drawn on the key
  tip: string;
  fields: Field[];
  dial?: { rotate: string; push: string; touch?: string };
  confirm?: boolean; // ask for a second press
}

export const KEYS: ActionDef[] = [
  { id: "raid", name: "Raid Lockdown", icon: "🚨", glyph: "shield-alert", tip: "Read-only chat and paused invites. Press again to undo.", fields: [], confirm: true },
  { id: "safe", name: "Stream Safe Mode", icon: "🛡️", glyph: "shield-check", tip: "Pauses invites and turns on slowmode while you stream.", fields: ["channel", "slow"] },
  { id: "golive", name: "Go Live", icon: "⚡", glyph: "radio", tip: "Live Indicator, Stream Safe and your Go Live post in one press.", fields: ["liveChannel", "game", "safeChannel", "slow", "embed", "channel", "ping"] },
  { id: "liveind", name: "Live Indicator", icon: "🔴", glyph: "circle-dot", tip: "Renames a channel to 🔴 LIVE while you stream.", fields: ["channel", "game"] },
  { id: "post", name: "Go Live Post", icon: "📢", glyph: "megaphone", tip: "Posts a saved embed with a role ping.", fields: ["embed", "channel", "ping"] },
  { id: "bump", name: "Bump Timer", icon: "⏰", glyph: "timer", tip: "Live countdown. Press to send the bump message.", fields: [] },
  { id: "lock", name: "Lock Channel", icon: "🔒", glyph: "lock", tip: "Locks or unlocks a channel.", fields: ["channel"] },
  { id: "slow", name: "Slowmode", icon: "🐢", glyph: "hourglass", tip: "Off, 5s, 10s, 30s, 1m.", fields: ["channel"] },
  { id: "module", name: "Module Switch", icon: "🧩", glyph: "puzzle", tip: "Turns a module on or off.", fields: ["module"] },
  { id: "role", name: "My Role", icon: "🎭", glyph: "badge-check", tip: "Gives you a role or takes it away.", fields: ["role"] },
  { id: "squadlock", name: "Lock My Squad", icon: "🔊", glyph: "lock-keyhole", tip: "Locks the voice channel you're in.", fields: [] },
  { id: "mute", name: "Mute Squad", icon: "🔇", glyph: "mic-off", tip: "Mutes everyone in your voice channel but you.", fields: [] },
  { id: "pull", name: "Pull My Squad", icon: "🎧", glyph: "users", tip: "Moves everyone from a lobby into your channel.", fields: ["voice"] },
  { id: "newsquad", name: "New Squad", icon: "➕", glyph: "circle-plus", tip: "Makes a temp squad for a game and moves you in.", fields: ["game"] },
  { id: "online", name: "Online", icon: "📊", glyph: "activity", tip: "Live online count.", fields: [] },
  { id: "tickets", name: "Open Tickets", icon: "🎟️", glyph: "ticket", tip: "Count. Press to open the Tickets page.", fields: [] },
  { id: "claim", name: "Claim Ticket", icon: "🙋", glyph: "hand", tip: "Claims the oldest waiting ticket.", fields: [] },
  { id: "apps", name: "Applications", icon: "✅", glyph: "clipboard-check", tip: "Count. Press to open them.", fields: [] },
  { id: "giveaway", name: "Giveaway", icon: "🎁", glyph: "gift", tip: "Starts a giveaway and counts down.", fields: ["prize", "minutes", "channel"] },
  { id: "purge", name: "Clear Chat", icon: "🧹", glyph: "eraser", tip: "Deletes the last few messages.", fields: ["channel", "count"], confirm: true },
  { id: "poll", name: "Quick Poll", icon: "🗳️", glyph: "vote", tip: "Posts a 👍 / 👎 poll.", fields: ["question", "channel"] },
  { id: "say", name: "Say", icon: "💬", glyph: "message-square", tip: "Posts a message as Spartacus.", fields: ["text", "channel"] },
  { id: "shout", name: "Shoutout", icon: "📣", glyph: "sparkles", tip: "Posts a shoutout card for a streamer.", fields: ["streamer", "link", "note", "channel"] },
  { id: "event", name: "Start Event", icon: "📅", glyph: "calendar-days", tip: "Starts your next event and pings sign-ups.", fields: [] },
  { id: "sticky", name: "Resend Sticky", icon: "📌", glyph: "pin", tip: "Moves a sticky back to the bottom.", fields: ["channel"] },
  { id: "status", name: "My Status", icon: "🟢", glyph: "radio-tower", tip: "Live, Be right back, Offline.", fields: ["channel", "note"] },
  { id: "money", name: "Money Counter", icon: "💰", glyph: "circle-dollar-sign", tip: "Adds the amount to your money counter on stream (a minus amount takes away), or sets it.", fields: ["amount", "moneyMode"] },
  { id: "kd", name: "Kill / Death", icon: "🎯", glyph: "crosshair", tip: "Adds to your kills or deaths on stream (a minus amount takes away), or sets them. Pick Both and Set with 0 for a reset key.", fields: ["stat", "amount", "moneyMode"] },
  { id: "ovgame", name: "Game", icon: "🎮", glyph: "gamepad-2", tip: "Shows this game on your Game overlay. Make one key per game.", fields: ["gameName"] },
  { id: "chatcmd", name: "Chat Command", icon: "⌨️", glyph: "terminal", tip: "Runs one of your chat commands as if you typed it: replies in your Kick or Twitch chat, plays its sound and pop-up.", fields: ["cmdName"] },
  { id: "ovmsg", name: "Message Box", icon: "🪧", glyph: "message-square-text", tip: "Changes your Message box: next or last message, need 1 more or less, squad full, replay, cycle on or off, or show a message you type.", fields: ["msgOp", "msgText"] },
  { id: "ovwl", name: "Win / Loss", icon: "🏆", glyph: "trophy", tip: "Adds to your wins or losses on stream, or sets them. Pick Both and Set with 0 for a reset key.", fields: ["wlStat", "amount", "moneyMode"] },
  { id: "ovtimer", name: "Timer", icon: "⏱️", glyph: "timer-reset", tip: "Starts or pauses your Timer overlay, restarts it, or adds minutes (a minus takes away).", fields: ["timerOp", "amount"] },
  { id: "ovgoal", name: "Goal Bar", icon: "📈", glyph: "chart-no-axes-column-increasing", tip: "Moves your Goal bar on stream by the amount, or sets it.", fields: ["amount", "moneyMode"] },
  { id: "ovchal", name: "Challenge", icon: "🏋️", glyph: "dumbbell", tip: "Adds to your Challenge counter (a minus takes away), or sets it.", fields: ["amount", "moneyMode"] },
  { id: "server", name: "Switch Server", icon: "🔁", glyph: "arrow-left-right", tip: "Shows which server your Spartacus keys control. Press to switch to the next server you've connected.", fields: [] },
  { id: "ovshow", name: "Show / Hide Overlay", icon: "👁", glyph: "eye", tip: "Shows or hides one of your overlays on stream. The key shows if it is on stream right now.", fields: ["overlayId"] },
  { id: "clipit", name: "Clip It", icon: "📌", glyph: "clapperboard", tip: "Saves this moment so you can find it later (and shows CLIPPED! if your Clip marker overlay is on).", fields: [] },
  { id: "tool", name: "Overlay Tool", icon: "🧰", glyph: "wand-sparkles", tip: "Runs one of your stream tools: clip it, spin the wheel, roll dice, flip a coin, polls, predictions and more.", fields: ["toolCmd"] },
  { id: "sampler", name: "Sampler", icon: "🎙️", glyph: "audio-lines", tip: "Press an empty key and talk, then press again to stop. After that it plays what you said. Works on this PC only, without a connection key.", fields: ["sampler", "sampdevs"] },
  { id: "sampclear", name: "Clear Sample", icon: "🧽", glyph: "eraser", tip: "Press this, then press the Sampler key you want to empty. Press it again to cancel.", fields: ["sampdevs"] },
  { id: "sampstop", name: "Stop All Samples", icon: "⏹️", glyph: "circle-stop", tip: "Stops every sample that is playing, reverb and echo too.", fields: ["sampdevs"] },
  { id: "vpower", name: "Voice On / Off", icon: "🎚️", glyph: "mic", tip: "Starts the live voice changer. Pick your mic and a spare Wave Link channel here first. While it's on, your plain mic is muted in every mix that gets the changed voice, and comes back when you turn it off.", fields: ["vox"] },
  { id: "vpreset", name: "Voice Preset", icon: "🗣️", glyph: "sparkles", tip: "One of your 6 voices: reverb, echo, pitch, gender and effects together. Changes are saved to the preset.", fields: ["vox"] },
  { id: "vmega", name: "Megaphone", icon: "📣", glyph: "megaphone", tip: "Makes your voice sound like a megaphone. Saved in the preset you're using.", fields: ["vox"] },
  { id: "vrobot", name: "Robot", icon: "🤖", glyph: "bot", tip: "Turns your voice into one machine-like note. Saved in the preset you're using.", fields: ["vox"] },
  { id: "vhard", name: "HardTune", icon: "🎵", glyph: "music", tip: "Snaps your voice to the nearest note, like Auto-Tune. Saved in the preset you're using.", fields: ["vox"] },
  { id: "vfx", name: "Voice FX", icon: "✨", glyph: "wand-sparkles", tip: "Turns every voice effect on or off. Your preset stays picked.", fields: ["vox"] },
  { id: "vbleep", name: "Bleep", icon: "🤬", glyph: "ban", tip: "Hold it to cover your mic with a censor beep.", fields: ["vox"] },
  { id: "vcough", name: "Cough", icon: "🤧", glyph: "mic-off", tip: "Turns your mic off while you hold it, or press on and off.", fields: ["vox"] },
  { id: "vmute", name: "Channel Mute", icon: "🔈", glyph: "volume-2", tip: "Tap to mute a Wave Link channel, for everyone or in one mix. Hold to mute it for everyone. Press again to bring it back.", fields: ["vox"] },
  { id: "vhear", name: "Hear Me", icon: "👂", glyph: "headphones", tip: "Plays your changed voice in your own headphones. Your stream and Discord aren't affected.", fields: ["vox"] },
  { id: "vbank", name: "Sample Bank", icon: "🅰️", glyph: "layers", tip: "Switches every Sampler key that has Banks on to bank A, B or C.", fields: ["vox"] },
  { id: "vdials", name: "Faders / Knobs", icon: "🔃", glyph: "sliders-horizontal", tip: "Switches your Voice Dials between volume faders and effect knobs.", fields: ["vox"] },
  { id: "botstat", name: "Bot Status", icon: "💚", glyph: "heart-pulse", tip: "Is Spartacus online, and its ping.", fields: [] },
];

export const DIALS: ActionDef[] = [
  { id: "dslow", name: "Slowmode Dial", icon: "🐢", glyph: "hourglass", tip: "Turn for seconds. Press to turn it off.", fields: ["channel"], dial: { rotate: "Slowmode seconds", push: "Turn it off" } },
  { id: "dlimit", name: "Squad Limit Dial", icon: "👥", glyph: "users", tip: "Turn for your voice channel's limit. Press to lock.", fields: [], dial: { rotate: "User limit", push: "Lock or unlock" } },
  { id: "dlock", name: "Channel Lock Dial", icon: "🔀", glyph: "shuffle", tip: "Turn to pick a channel. Press to lock or unlock it.", fields: [], dial: { rotate: "Pick a channel", push: "Lock or unlock" } },
  { id: "dstats", name: "Live Stats Dial", icon: "📊", glyph: "chart-column", tip: "Turn to flip between live counts.", fields: [], dial: { rotate: "Next stat", push: "Refresh", touch: "Next stat" } },
  { id: "dtimer", name: "Quick Timer Dial", icon: "⏱️", glyph: "alarm-clock", tip: "Turn for minutes, tap for giveaway or poll, press to start.", fields: ["prize", "question", "channel"], dial: { rotate: "Minutes", push: "Start", touch: "Giveaway or poll" } },
  { id: "dxp", name: "XP Boost Dial", icon: "⭐", glyph: "star", tip: "Turn 1x to 3x. Press for an hour of boosted XP.", fields: ["channel"], dial: { rotate: "1x to 3x", push: "Start an hour" } },
  { id: "dpurge", name: "Clear Chat Dial", icon: "🧹", glyph: "eraser", tip: "Turn for how many. Press twice to clear.", fields: ["channel"], dial: { rotate: "How many", push: "Clear (press twice)" }, confirm: true },
  { id: "dmoney", name: "Money Dial", icon: "💰", glyph: "circle-dollar-sign", tip: "Turn to add or take away the amount per click. Press twice to reset to 0.", fields: ["amount"], dial: { rotate: "Add or take away", push: "Reset to 0 (press twice)" }, confirm: true },
  { id: "dkd", name: "Kill / Death Dial", icon: "🎯", glyph: "crosshair", tip: "Turn to add or take away kills. Press for +1 death.", fields: [], dial: { rotate: "Kills", push: "+1 death" } },
  { id: "vdial", name: "Voice Dial", icon: "🎚️", glyph: "sliders-vertical", tip: "A volume fader for one channel, or a Reverb, Echo, Pitch or Gender knob. Tap the screen to switch all of them.", fields: ["vox"], dial: { rotate: "Volume or effect", push: "Mute, or effect back to normal", touch: "Faders or knobs" } },
  { id: "dmm", name: "Matchmaking Dial", icon: "🎮", glyph: "gamepad-2", tip: "Press to open or close matchmaking.", fields: [], dial: { rotate: "—", push: "Open or close" } },
];

export const PLUGIN_UUID = "com.spartacus.streamdeck";
export const ALL = [...KEYS, ...DIALS];
export const idFromUuid = (uuid: string) => uuid.replace(`${PLUGIN_UUID}.`, "");

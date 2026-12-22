import { AuditLogEvent, EmbedBuilder, Events, type Guild, type GuildAuditLogsEntry } from "discord.js";
import type { LogToggle } from "./logSink";
import { describeChanges, overwriteDiff, type AuditChange } from "../../lib/auditFormat";
import { ChannelType } from "discord.js";
import { isIgnoredChannel, loggingConfig, postLog } from "./logSink";
import { restoreButtonRow, savedFor } from "../security/restore";
import { lockdownBusy } from "../security/lockdown";

// Everything an admin or mod does in the server shows up in Discord's audit
// log with who did it and each setting's old and new value. This posts each
// entry to the log channel with those details. Messages, joins and leaves,
// voice and profile changes have no audit entry and are logged in logger.ts.

export const name = Events.GuildAuditLogEntryCreate;

type Toggle = LogToggle;
const RED = 0xef4444;
const GREEN = 0x22c55e;
const BLUE = 0x5865f2;
const CYAN = 0x00e5ff;
const AMBER = 0xf59e0b;

const A = AuditLogEvent;
const TOGGLES: Partial<Record<AuditLogEvent, Toggle>> = {
  [A.GuildUpdate]: "logServerEdited",
  [A.OnboardingCreate]: "logServerEdited",
  [A.OnboardingUpdate]: "logServerEdited",
  [A.OnboardingPromptCreate]: "logServerEdited",
  [A.OnboardingPromptUpdate]: "logServerEdited",
  [A.OnboardingPromptDelete]: "logServerEdited",
  [A.HomeSettingsCreate]: "logServerEdited",
  [A.HomeSettingsUpdate]: "logServerEdited",
  [A.ApplicationCommandPermissionUpdate]: "logServerEdited",
  [A.ChannelCreate]: "logChannelCreated",
  [A.ChannelUpdate]: "logChannelUpdated",
  [A.ChannelDelete]: "logChannelDeleted",
  [A.ChannelOverwriteCreate]: "logChannelUpdated",
  [A.ChannelOverwriteUpdate]: "logChannelUpdated",
  [A.ChannelOverwriteDelete]: "logChannelUpdated",
  [A.VoiceChannelStatusCreate]: "logChannelUpdated",
  [A.VoiceChannelStatusDelete]: "logChannelUpdated",
  [A.MemberKick]: "logKicks",
  [A.MemberPrune]: "logKicks",
  [A.MemberBanAdd]: "logMemberBanned",
  [A.MemberBanRemove]: "logMemberUnbanned",
  [A.MemberRoleUpdate]: "logMemberRolesChanged",
  [A.MemberMove]: "logVoice",
  [A.MemberDisconnect]: "logVoice",
  [A.BotAdd]: "logIntegrations",
  [A.IntegrationCreate]: "logIntegrations",
  [A.IntegrationUpdate]: "logIntegrations",
  [A.IntegrationDelete]: "logIntegrations",
  [A.RoleCreate]: "logRoleCreated",
  [A.RoleUpdate]: "logRoleUpdated",
  [A.RoleDelete]: "logRoleDeleted",
  [A.InviteCreate]: "logInvitePosted",
  [A.InviteUpdate]: "logInvitePosted",
  [A.InviteDelete]: "logInvitePosted",
  [A.WebhookCreate]: "logWebhooks",
  [A.WebhookUpdate]: "logWebhooks",
  [A.WebhookDelete]: "logWebhooks",
  [A.EmojiCreate]: "logEmojisUpdated",
  [A.EmojiUpdate]: "logEmojisUpdated",
  [A.EmojiDelete]: "logEmojisUpdated",
  [A.StickerCreate]: "logEmojisUpdated",
  [A.StickerUpdate]: "logEmojisUpdated",
  [A.StickerDelete]: "logEmojisUpdated",
  [A.SoundboardSoundCreate]: "logEmojisUpdated",
  [A.SoundboardSoundUpdate]: "logEmojisUpdated",
  [A.SoundboardSoundDelete]: "logEmojisUpdated",
  [A.MessagePin]: "logPins",
  [A.MessageUnpin]: "logPins",
  [A.ThreadCreate]: "logThreads",
  [A.ThreadUpdate]: "logThreads",
  [A.ThreadDelete]: "logThreads",
  [A.StageInstanceCreate]: "logScheduledEvents",
  [A.StageInstanceUpdate]: "logScheduledEvents",
  [A.StageInstanceDelete]: "logScheduledEvents",
  [A.GuildScheduledEventCreate]: "logScheduledEvents",
  [A.GuildScheduledEventUpdate]: "logScheduledEvents",
  [A.GuildScheduledEventDelete]: "logScheduledEvents",
  [A.AutoModerationRuleCreate]: "logAutoMod",
  [A.AutoModerationRuleUpdate]: "logAutoMod",
  [A.AutoModerationRuleDelete]: "logAutoMod",
  [A.AutoModerationBlockMessage]: "logAutoMod",
  [A.AutoModerationFlagToChannel]: "logAutoMod",
  [A.AutoModerationUserCommunicationDisabled]: "logAutoMod",
  [A.AutoModerationQuarantineUser]: "logAutoMod",
};

const TITLES: Partial<Record<AuditLogEvent, [string, number]>> = {
  [A.GuildUpdate]: ["Server settings updated", CYAN],
  [A.OnboardingCreate]: ["Onboarding set up", CYAN],
  [A.OnboardingUpdate]: ["Onboarding changed", CYAN],
  [A.OnboardingPromptCreate]: ["Onboarding question added", CYAN],
  [A.OnboardingPromptUpdate]: ["Onboarding question changed", CYAN],
  [A.OnboardingPromptDelete]: ["Onboarding question removed", CYAN],
  [A.HomeSettingsCreate]: ["Server Guide set up", CYAN],
  [A.HomeSettingsUpdate]: ["Server Guide changed", CYAN],
  [A.ApplicationCommandPermissionUpdate]: ["App command permissions changed", AMBER],
  [A.ChannelCreate]: ["Channel created", GREEN],
  [A.ChannelUpdate]: ["Channel updated", CYAN],
  [A.ChannelDelete]: ["Channel deleted", RED],
  [A.ChannelOverwriteCreate]: ["Channel permissions changed", AMBER],
  [A.ChannelOverwriteUpdate]: ["Channel permissions changed", AMBER],
  [A.ChannelOverwriteDelete]: ["Channel permissions changed", AMBER],
  [A.VoiceChannelStatusCreate]: ["Voice channel status set", CYAN],
  [A.VoiceChannelStatusDelete]: ["Voice channel status cleared", CYAN],
  [A.MemberKick]: ["Kicked", RED],
  [A.MemberPrune]: ["Members pruned", RED],
  [A.MemberBanAdd]: ["Banned", RED],
  [A.MemberBanRemove]: ["Unbanned", GREEN],
  [A.MemberRoleUpdate]: ["Roles changed", BLUE],
  [A.MemberMove]: ["Moved out of voice", BLUE],
  [A.MemberDisconnect]: ["Disconnected from voice", BLUE],
  [A.BotAdd]: ["Bot added", RED],
  [A.IntegrationCreate]: ["App or integration added", AMBER],
  [A.IntegrationUpdate]: ["App or integration changed", AMBER],
  [A.IntegrationDelete]: ["App or integration removed", AMBER],
  [A.RoleCreate]: ["Role created", GREEN],
  [A.RoleUpdate]: ["Role updated", BLUE],
  [A.RoleDelete]: ["Role deleted", RED],
  [A.InviteCreate]: ["Invite created", CYAN],
  [A.InviteUpdate]: ["Invite changed", CYAN],
  [A.InviteDelete]: ["Invite deleted", CYAN],
  [A.WebhookCreate]: ["Webhook created", RED],
  [A.WebhookUpdate]: ["Webhook changed", AMBER],
  [A.WebhookDelete]: ["Webhook deleted", AMBER],
  [A.EmojiCreate]: ["Emoji added", GREEN],
  [A.EmojiUpdate]: ["Emoji updated", CYAN],
  [A.EmojiDelete]: ["Emoji removed", RED],
  [A.StickerCreate]: ["Sticker added", GREEN],
  [A.StickerUpdate]: ["Sticker updated", CYAN],
  [A.StickerDelete]: ["Sticker removed", RED],
  [A.SoundboardSoundCreate]: ["Soundboard sound added", GREEN],
  [A.SoundboardSoundUpdate]: ["Soundboard sound updated", CYAN],
  [A.SoundboardSoundDelete]: ["Soundboard sound removed", RED],
  [A.MessagePin]: ["Message pinned", AMBER],
  [A.MessageUnpin]: ["Message unpinned", AMBER],
  [A.ThreadCreate]: ["Thread created", GREEN],
  [A.ThreadUpdate]: ["Thread updated", CYAN],
  [A.ThreadDelete]: ["Thread deleted", RED],
  [A.StageInstanceCreate]: ["Stage started", GREEN],
  [A.StageInstanceUpdate]: ["Stage changed", CYAN],
  [A.StageInstanceDelete]: ["Stage ended", RED],
  [A.GuildScheduledEventCreate]: ["Event created", GREEN],
  [A.GuildScheduledEventUpdate]: ["Event changed", CYAN],
  [A.GuildScheduledEventDelete]: ["Event deleted", RED],
  [A.AutoModerationRuleCreate]: ["AutoMod rule created", GREEN],
  [A.AutoModerationRuleUpdate]: ["AutoMod rule changed", AMBER],
  [A.AutoModerationRuleDelete]: ["AutoMod rule deleted", RED],
  [A.AutoModerationBlockMessage]: ["AutoMod blocked a message", AMBER],
  [A.AutoModerationFlagToChannel]: ["AutoMod flagged a message", AMBER],
  [A.AutoModerationUserCommunicationDisabled]: ["AutoMod timed out a member", RED],
  [A.AutoModerationQuarantineUser]: ["AutoMod quarantined a member", RED],
};

const CREATES = new Set<AuditLogEvent>([A.ChannelCreate, A.RoleCreate, A.InviteCreate, A.WebhookCreate, A.EmojiCreate, A.StickerCreate, A.SoundboardSoundCreate, A.ThreadCreate, A.StageInstanceCreate, A.GuildScheduledEventCreate, A.AutoModerationRuleCreate, A.IntegrationCreate, A.OnboardingPromptCreate, A.OnboardingCreate, A.HomeSettingsCreate]);
const DELETES = new Set<AuditLogEvent>([A.ChannelDelete, A.RoleDelete, A.InviteDelete, A.WebhookDelete, A.EmojiDelete, A.StickerDelete, A.SoundboardSoundDelete, A.ThreadDelete, A.StageInstanceDelete, A.GuildScheduledEventDelete, A.AutoModerationRuleDelete, A.IntegrationDelete, A.OnboardingPromptDelete]);
const CHANNEL_TARGETS = new Set<AuditLogEvent>([A.ChannelCreate, A.ChannelUpdate, A.ChannelDelete, A.ChannelOverwriteCreate, A.ChannelOverwriteUpdate, A.ChannelOverwriteDelete, A.ThreadCreate, A.ThreadUpdate, A.ThreadDelete]);
const USER_TARGETS = new Set<AuditLogEvent>([A.MemberKick, A.MemberBanAdd, A.MemberBanRemove, A.MemberRoleUpdate, A.MemberUpdate, A.BotAdd, A.MessagePin, A.MessageUnpin, A.AutoModerationBlockMessage, A.AutoModerationFlagToChannel, A.AutoModerationUserCommunicationDisabled, A.AutoModerationQuarantineUser]);

function changeOf(changes: AuditChange[], key: string) {
  return changes.find((c) => c.key === key);
}

// The thing that changed, as a mention while it still exists, else its old name.
function targetLabel(entry: GuildAuditLogsEntry, guild: Guild, changes: AuditChange[]): string {
  const id = entry.targetId;
  const nameChange = changeOf(changes, "name") ?? changeOf(changes, "code");
  const plainName = (nameChange?.new ?? nameChange?.old) as string | undefined;
  if (USER_TARGETS.has(entry.action)) {
    const tag = (entry.target as { tag?: string } | null)?.tag;
    return id ? `<@${id}>${tag ? ` (${tag})` : ""}` : tag ?? "someone";
  }
  if (CHANNEL_TARGETS.has(entry.action)) {
    if (DELETES.has(entry.action) || !id || !guild.channels.cache.has(id)) return plainName ? `#${plainName}` : "a channel";
    return `<#${id}>`;
  }
  if (entry.action === A.RoleCreate || entry.action === A.RoleUpdate) return id ? `<@&${id}>` : plainName ?? "a role";
  if (entry.action === A.RoleDelete) return plainName ? `@${plainName}` : "a role";
  if (entry.action === A.EmojiCreate || entry.action === A.EmojiUpdate || entry.action === A.EmojiDelete) return plainName ? `:${plainName}:` : "an emoji";
  if (entry.action === A.GuildUpdate) return "";
  const t = entry.target as { name?: string; code?: string } | null;
  return plainName ?? t?.name ?? t?.code ?? "";
}

function who(id: string | null | undefined, guild: Guild) {
  if (!id) return "someone (Discord didn't say)";
  if (id === guild.client.user?.id) return "Spartacus";
  return `<@${id}>`;
}

// For channel permission rules: whose rule it is.
function overwriteTarget(entry: GuildAuditLogsEntry, guild: Guild) {
  const extra = entry.extra as { id?: string; type?: number | string } | null;
  const id = extra?.id;
  if (!id) return "someone";
  if (id === guild.id) return "@everyone";
  const isRole = guild.roles.cache.has(id) || extra?.type === 0 || extra?.type === "0" || extra?.type === "role";
  return isRole ? `<@&${id}>` : `<@${id}>`;
}

function overwriteLines(entry: GuildAuditLogsEntry, changes: AuditChange[]) {
  const allow = changeOf(changes, "allow");
  const deny = changeOf(changes, "deny");
  const d = overwriteDiff(allow?.old, deny?.old, allow?.new, deny?.new);
  const out: string[] = [];
  if (d.allowed.length) out.push(`✅ **Allowed:** ${d.allowed.map((p) => `+ ${p}`).join(", ")}`);
  if (d.denied.length) out.push(`⛔ **Denied:** ${d.denied.map((p) => `- ${p}`).join(", ")}`);
  if (d.reset.length) out.push(`↺ **Back to default:** ${d.reset.join(", ")}`);
  if (entry.action === A.ChannelOverwriteCreate && !out.length) out.push("Added a permission rule with nothing set yet.");
  if (entry.action === A.ChannelOverwriteDelete && !d.reset.length) out.push("Removed its permission rule.");
  return out;
}

function memberUpdate(entry: GuildAuditLogsEntry, changes: AuditChange[]): { toggle: Toggle; title: string; color: number } | null {
  const timeout = changeOf(changes, "communication_disabled_until");
  if (timeout) return timeout.new ? { toggle: "logMemberMuted", title: "Timed out", color: AMBER } : { toggle: "logMemberUnmuted", title: "Timeout removed", color: GREEN };
  if (changeOf(changes, "nick")) return { toggle: "logNicknameChanged", title: "Nickname changed", color: BLUE };
  if (changeOf(changes, "mute") || changeOf(changes, "deaf")) return { toggle: "logVoice", title: "Server mute / deafen changed", color: BLUE };
  return changes.length ? { toggle: "logNicknameChanged", title: "Member updated", color: BLUE } : null;
}

import { findAutoModHit, autoModHitLines } from "./automodHits";

export async function execute(entry: GuildAuditLogsEntry, guild: Guild) {
  const changes = (entry.changes ?? []) as AuditChange[];
  let toggle = TOGGLES[entry.action];
  let [title, color] = TITLES[entry.action] ?? ["", CYAN];
  if (entry.action === A.MemberUpdate) {
    const m = memberUpdate(entry, changes);
    if (!m) return;
    ({ toggle, title, color } = m);
  }
  if (!toggle || !title) return;

  const config = await loggingConfig(guild.id);
  if (!config?.[toggle]) return;
  // A lockdown changes every channel at once; it posts one log of its own instead.
  const overwrite = entry.action === A.ChannelOverwriteCreate || entry.action === A.ChannelOverwriteUpdate || entry.action === A.ChannelOverwriteDelete;
  if (overwrite && entry.executorId === guild.client.user?.id && lockdownBusy(guild.id)) return;
  // Forum posts are logged with their title, tags and text in logger.ts.
  if (entry.action === A.ThreadCreate && entry.targetId) {
    const parentType = guild.channels.cache.get(entry.targetId)?.parent?.type;
    if (parentType === ChannelType.GuildForum || parentType === ChannelType.GuildMedia) return;
  }
  const extra = entry.extra as { channel?: { id: string }; id?: string; count?: number; removed?: number; days?: number; messageId?: string; autoModerationRuleName?: string; autoModerationRuleTriggerType?: string } | null;
  const channelId = CHANNEL_TARGETS.has(entry.action) ? entry.targetId : extra?.channel?.id;
  if (isIgnoredChannel(config, channelId)) return;

  const target = targetLabel(entry, guild, changes);
  const lines: string[] = [];
  const created = CREATES.has(entry.action);
  const deleted = DELETES.has(entry.action);

  if (entry.action === A.ChannelOverwriteCreate || entry.action === A.ChannelOverwriteUpdate || entry.action === A.ChannelOverwriteDelete) {
    lines.push(`**For ${overwriteTarget(entry, guild)}:**`, ...overwriteLines(entry, changes));
  } else if (entry.action === A.MemberPrune) {
    lines.push(`**Removed:** ${extra?.removed ?? "?"} members`, `**Inactive for:** ${extra?.days ?? "?"} days`);
  } else if (entry.action === A.MemberMove) {
    lines.push(`**Moved to:** ${extra?.channel?.id ? `<#${extra.channel.id}>` : "another channel"}`, `**Members moved:** ${extra?.count ?? 1}`);
  } else if (entry.action === A.MemberDisconnect) {
    lines.push(`**Members disconnected:** ${extra?.count ?? 1}`);
  } else if (entry.action === A.MessagePin || entry.action === A.MessageUnpin) {
    const ch = extra?.channel?.id;
    if (ch) lines.push(`**Channel:** <#${ch}>`);
    const msg = ch && extra?.messageId ? await (guild.channels.cache.get(ch) as { messages?: { fetch: (id: string) => Promise<{ content: string; url: string }> } } | undefined)?.messages?.fetch(extra.messageId).catch(() => null) : null;
    if (msg) lines.push(`**Message:** ${msg.content ? msg.content.slice(0, 300) : "*(no text)*"}`, `[Jump to message](${msg.url})`);
  } else if (entry.action >= A.AutoModerationBlockMessage && entry.action <= A.AutoModerationQuarantineUser) {
    if (extra?.channel?.id) lines.push(`**Channel:** <#${extra.channel.id}>`);
    if (extra?.autoModerationRuleName) lines.push(`**Rule:** ${extra.autoModerationRuleName}`);
    const hit = entry.targetId ? await findAutoModHit(guild.id, entry.targetId, extra?.autoModerationRuleName, extra?.channel?.id) : null;
    if (hit) lines.push(...autoModHitLines(hit));
    else lines.push("**Word caught:** *(Discord didn't send it; Spartacus needs the Manage Server permission to see what AutoMod caught)*");
  } else if (entry.action === A.BotAdd) {
    lines.push("Check what it can do: bots added by someone you don't trust can wipe a server.");
  } else {
    lines.push(...describeChanges(changes, { created, deleted, guildId: guild.id }));
  }

  // Context that isn't in the changes.
  if (entry.action === A.ChannelCreate && entry.targetId) {
    const parent = guild.channels.cache.get(entry.targetId)?.parentId;
    if (parent && !changeOf(changes, "parent_id")) lines.push(`**Category:** <#${parent}>`);
  }
  if (entry.action === A.RoleUpdate && entry.targetId && changeOf(changes, "permissions")) {
    const count = guild.roles.cache.get(entry.targetId)?.members.size;
    if (count !== undefined) lines.push(`**Members with this role:** ${count}`);
  }
  if (entry.action === A.ChannelUpdate && !lines.length) return;

  const head = [
    target ? `**${title}:** ${target}` : `**${title}**`,
    `By ${who(entry.executorId, guild)}`,
    entry.reason ? `**Reason:** ${entry.reason}` : null,
  ].filter(Boolean);
  const body = [...head, "", ...lines].join("\n").slice(0, 4000);
  // Deleted roles and channels get a Restore button.
  let components: ReturnType<typeof restoreButtonRow>[] = [];
  if ((entry.action === A.RoleDelete || entry.action === A.ChannelDelete) && entry.targetId) {
    const saved = await savedFor(guild.id, entry.targetId).catch(() => null);
    if (saved && !saved.restoredAt) components = [restoreButtonRow(saved.id, saved.kind === "role" ? "role" : "channel")];
  }
  await postLog(guild.client, guild.id, toggle, new EmbedBuilder().setColor(color).setDescription(body).setTimestamp(entry.createdAt), { components });
}

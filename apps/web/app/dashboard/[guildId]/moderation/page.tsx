"use client";

import { useEffect, useState } from "react";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { DiscordEmoji } from "../../../../components/ui/DiscordInline";
import { EmojiPicker } from "../../../../components/ui/EmojiPicker";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";
import { Required } from "../../../../components/ui/Required";
import { FormError } from "../../../../components/ui/FormError";
import { AllCommands } from "../../../../components/commands/AllCommands";
import { LOG_GROUPS } from "@spartacus/shared";
import {
  api,
  type LogHistoryEntry,
  type AutomodConfig,
  type AutoPurgeConfigRow,
  type DiscordChannelOption,
  type DiscordRoleOption,
  type LoggingConfig,
} from "../../../../lib/api";

type Tab = "automod" | "admin" | "audit" | "history" | "autopurge" | "commands";

const DEFAULT_CONFIG: AutomodConfig = {
  bannedWordsEnabled: false,
  bannedWords: [],
  repeatedTextEnabled: false,
  serverInvitesEnabled: false,
  externalLinksEnabled: false,
  excessiveCapsEnabled: false,
  excessiveEmojisEnabled: false,
  excessiveSpoilersEnabled: false,
  excessiveMentionsEnabled: false,
  immuneRoleIds: [],
  zalgoEnabled: false,
  antiSpamEnabled: true,
};

const CHECKS: Array<{ key: keyof AutomodConfig; label: string; hint: string }> = [
  { key: "antiSpamEnabled", label: "Anti-Spam", hint: "Removes messages when a member posts too fast (5+ in 7 seconds)." },
  { key: "externalLinksEnabled", label: "External Links", hint: "Removes messages containing any http(s) link." },
  { key: "serverInvitesEnabled", label: "Server Invites", hint: "Removes discord.gg / discord.com/invite links specifically." },
  { key: "excessiveCapsEnabled", label: "Excessive Caps", hint: "Removes messages that are 70%+ uppercase (10+ letters)." },
  { key: "excessiveEmojisEnabled", label: "Excessive Emojis", hint: "Removes messages with more than 8 emojis." },
  { key: "excessiveSpoilersEnabled", label: "Excessive Spoilers", hint: "Removes messages with more than 3 ||spoiler|| tags." },
  { key: "excessiveMentionsEnabled", label: "Excessive Mentions", hint: "Removes messages that @-mention more than 5 users/roles." },
  { key: "repeatedTextEnabled", label: "Repeated Text", hint: "Removes messages with a character repeated 10+ times in a row." },
  {
    key: "zalgoEnabled",
    label: "Zalgo Text",
    hint: 'Removes "glitch" text stacked with combining accent marks, e.g. "h̸̢̡̛͕̹̟̤̝̉̓̇̈́͒̈͑̕e̶̮̅̈́̀̕l̴̬̇̈̓͂l̶̡͊̿̓ò̷̢̈" instead of plain "hello".',
  },
];

const TABS: Array<{ key: Tab; label: string }> = [
  { key: "automod", label: "Automod" },
  { key: "admin", label: "Admin" },
  { key: "audit", label: "Audit Log" },
  { key: "history", label: "Log History" },
  { key: "autopurge", label: "Auto Purge" },
  { key: "commands", label: "Commands" },
];

export default function ModerationPage({ params }: { params: { guildId: string } }) {
  const [tab, setTab] = useState<Tab>("automod");
  const [enabled, setEnabled] = useState(false);
  const [config, setConfig] = useState<AutomodConfig>(DEFAULT_CONFIG);
  const [bannedWordsInput, setBannedWordsInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [bannedWordsStatus, setBannedWordsStatus] = useState<"idle" | "saved" | "error">("idle");

  useEffect(() => {
    api.getModeration(params.guildId).then(({ enabled, config }) => {
      setEnabled(enabled);
      setConfig(config);
      setBannedWordsInput(config.bannedWords.join(", "));
    });
  }, [params.guildId]);

  async function toggleModule(next: boolean) {
    setEnabled(next);
    await api.setModule(params.guildId, "MODERATION", next);
  }

  async function persist(next: AutomodConfig) {
    setConfig(next);
    setSaving(true);
    await api.setModeration(params.guildId, next);
    setSaving(false);
  }

  function toggleCheck(key: keyof AutomodConfig, value: boolean) {
    persist({ ...config, [key]: value });
  }

  async function saveBannedWords() {
    const words = bannedWordsInput
      .split(",")
      .map((w) => w.trim())
      .filter(Boolean);
    setBannedWordsStatus("idle");
    try {
      await persist({ ...config, bannedWords: words });
      setBannedWordsStatus("saved");
    } catch {
      setBannedWordsStatus("error");
    }
    setTimeout(() => setBannedWordsStatus("idle"), 3000);
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-2xl font-bold">Moderator</h1>
          <p className="text-slate-400 mt-1">
            Automatic message filtering plus /kick /ban /mute /warn. {saving && <span className="text-slate-600">Saving…</span>}
          </p>
        </div>
        <ToggleSwitch enabled={enabled} onChange={toggleModule} label="Moderator module" />
      </div>

      <div className="flex gap-1 mb-4 border-b border-white/5">
        {TABS.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={[
              "px-4 py-2 text-sm border-b-2 transition-colors",
              tab === t.key ? "border-neon-blue text-neon-blue" : "border-transparent text-slate-500 hover:text-slate-300",
            ].join(" ")}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "automod" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <NeonCard>
            <p className="font-medium mb-4">Automod Checks</p>
            <div className="divide-y divide-white/5">
              {CHECKS.map((c) => (
                <div key={c.key} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                  <div className="pr-4">
                    <p className="text-sm text-slate-200">{c.label}</p>
                    <p className="text-xs text-slate-500">{c.hint}</p>
                  </div>
                  <ToggleSwitch enabled={Boolean(config[c.key])} onChange={(v) => toggleCheck(c.key, v)} label={c.label} />
                </div>
              ))}
              <div className="flex items-center justify-between py-2.5 last:pb-0">
                <div className="pr-4">
                  <p className="text-sm text-slate-200">Ignore Other Bots</p>
                  <p className="text-xs text-slate-500">Automod never acts on messages from other bots.</p>
                </div>
                <ToggleSwitch enabled disabled onChange={() => {}} label="Ignore other bots (always on)" />
              </div>
            </div>
          </NeonCard>

          <NeonCard>
            <div className="flex items-center justify-between mb-3">
              <p className="font-medium">Banned Words</p>
              <ToggleSwitch enabled={config.bannedWordsEnabled} onChange={(v) => toggleCheck("bannedWordsEnabled", v)} label="Banned words" />
            </div>
            <textarea
              className="w-full bg-base-950 border border-white/10 rounded-lg p-3 text-sm min-h-24 focus:outline-none focus:ring-1 focus:ring-neon-blue mb-1"
              placeholder="comma, separated, words"
              value={bannedWordsInput}
              onChange={(e) => setBannedWordsInput(e.target.value)}
              disabled={!config.bannedWordsEnabled}
            />
            <p className="text-xs text-slate-600 mb-3">Separate each word or phrase with a comma, e.g. "word1, word2, some phrase".</p>
            <div className="flex items-center gap-3">
              <button onClick={saveBannedWords} disabled={!config.bannedWordsEnabled} className="neon-button-sm disabled:opacity-40">
                Save word list
              </button>
              {bannedWordsStatus === "saved" && <span className="text-xs text-emerald-400">✓ Saved</span>}
              {bannedWordsStatus === "error" && <span className="text-xs text-red-400">⚠ Failed to save — try again</span>}
            </div>
            <p className="text-xs text-slate-500 mt-3">Messages containing any of these are removed automatically.</p>
          </NeonCard>
        </div>
      )}

      {tab === "admin" && <AdminTab guildId={params.guildId} config={config} onChange={persist} />}
      {tab === "audit" && <AuditLogTab guildId={params.guildId} />}
      {tab === "history" && <LogHistoryTab guildId={params.guildId} />}
      {tab === "autopurge" && <AutoPurgeTab guildId={params.guildId} />}
      {tab === "commands" && <CommandsTab guildId={params.guildId} />}
    </div>
  );
}

function AdminTab({ guildId, config, onChange }: { guildId: string; config: AutomodConfig; onChange: (next: AutomodConfig) => void }) {
  const [roles, setRoles] = useState<DiscordRoleOption[]>([]);

  useEffect(() => {
    api.getDiscordRoles(guildId).then(setRoles);
  }, [guildId]);

  function roleName(roleId: string) {
    return roles.find((r) => r.id === roleId)?.name ?? roleId;
  }

  return (
    <NeonCard className="max-w-lg">
      <p className="font-medium mb-1">Immunity Roles</p>
      <p className="text-xs text-slate-500 mb-3">
        Members with any of these roles are skipped by every Automod check — server owners, admins, and bot roles
        typically go here.
      </p>

      <RoleSelect
        guildId={guildId}
        value={null}
        onChange={(roleId) => {
          if (!config.immuneRoleIds.includes(roleId)) onChange({ ...config, immuneRoleIds: [...config.immuneRoleIds, roleId] });
        }}
        placeholder="Add an immune role…"
      />

      {config.immuneRoleIds.length === 0 && <p className="text-xs text-slate-600">No immune roles yet.</p>}
      <div className="flex flex-wrap gap-1.5">
        {config.immuneRoleIds.map((roleId) => (
          <span key={roleId} className="flex items-center gap-1.5 bg-base-800 border border-white/10 rounded-full px-2.5 py-1 text-xs">
            <span className="text-neon-blue">@{roleName(roleId)}</span>
            <button
              onClick={() => onChange({ ...config, immuneRoleIds: config.immuneRoleIds.filter((r) => r !== roleId) })}
              className="text-slate-500 hover:text-rose-400"
            >
              ×
            </button>
          </span>
        ))}
      </div>
    </NeonCard>
  );
}

const AUDIT_LOG_SECTIONS: Array<{ title: string; icon: string; items: Array<[keyof LoggingConfig, string, string]> }> = [
  {
    title: "Moderation Events",
    icon: "🔨",
    items: [
      ["logMemberMuted", "Member timed out", "Who timed them out, for how long, and why. From commands or Discord itself."],
      ["logMemberUnmuted", "Timeout removed", "Who took the timeout off."],
      ["logModerationBan", "Moderation ban", "Log when a member is banned via a mod command."],
      ["logModerationUnban", "Moderation unban", "Log when a member is unbanned via a mod command."],
      ["logKicks", "Kicked / pruned", "Who kicked them and why, or how many were pruned."],
      ["logAutoMod", "AutoMod", "AutoMod rules made, changed or deleted, and every message AutoMod blocks or flags, with the word it caught."],
      ["logReviews", "Reviews", "Every review from the Reviews page and from applications, with who wrote it (even anonymous ones) and a link to the post."],
      ["logGhostPings", "Ghost pings", "Someone pings people, then deletes the message or edits the ping out within 5 minutes: who did it and who got pinged."],
      ["logMassMentions", "@everyone and mass mentions", "Every @everyone, @here or ping of 5+ people or roles, even when Discord blocks it."],
      ["logTimeoutEnds", "Timeouts running out", "When a timeout ends on its own: who gave it, how long, and why."],
    ],
  },
  {
    title: "Message Events",
    icon: "✎",
    items: [
      ["logEdits", "Message updated", "Before and after, plus any pictures or files removed."],
      ["logDeletes", "Message deleted", "The message, its files, what it replied to, and who deleted it."],
      ["logBulkDeletes", "Messages bulk deleted", "Purges: who did it, whose messages, and a text file of everything deleted."],
      ["logPins", "Message pinned / unpinned", "Who pinned it and what it says."],
      ["logThreads", "Threads and forum posts", "Threads made, renamed, archived, locked or deleted, and new forum posts with their title, tags and text."],
      ["logPolls", "Polls", "Polls made, and the results when they end. Deleted polls show their answers."],
      ["logReactions", "Reactions", "Someone adding or removing a reaction, and mods clearing reactions, with whose message it was and what it said. Busy servers get a lot of these."],
      ["saveDeletedFiles", "Save deleted pictures and files", "Re-posts a deleted message's pictures and files with the log (up to 24 MB), before Discord removes them."],
      ["logInvitePosted", "Invites", "Invites made, changed or deleted: channel, max uses and when it expires."],
      ["logPollVotes", "Each poll vote", "Every vote and every vote taken back, with the totals. Busy polls make a lot of these."],
      ["logThreadActivity", "Thread activity", "Threads closing or reopening on their own, and members joining or leaving threads."],
      ["logAnnouncePublish", "Announcements published", "Posts in announcement channels sent out to the servers that follow them."],
    ],
  },
  {
    title: "Member Events",
    icon: "👤",
    items: [
      ["logNicknameChanged", "Nickname changed", "Old and new nickname, and who changed it."],
      ["logMemberBanned", "Member banned", "Who banned them and the reason (any source)."],
      ["logJoinsLeaves", "Joins, leaves and boosts", "Account age on join, roles they had on leave, and boosts started or stopped."],
      ["logMemberUnbanned", "Member unbanned", "Who unbanned them (any source)."],
      ["logUserUpdated", "Profile updated", "Old and new username, display name and avatar."],
      ["logJoinFlags", "Flagged new accounts", "On join: Discord marking the account as a likely spammer, quarantined, or let in without the rules check."],
      ["logJoinInvite", "How they joined", "On join: which invite they used and who made it."],
      ["logOnboarding", "Onboarding and rules", "Finishing onboarding (and the roles it gave them), and accepting the rules."],
      ["logServerProfiles", "Server profile changes", "Avatar, banner and server tag set just for this server."],
    ],
  },
  {
    title: "Role Events",
    icon: "🎭",
    items: [
      ["logRoleCreated", "Role created", "Who made it and the permissions it starts with."],
      ["logRoleUpdated", "Role updated", "Every change: name, color, settings, and each permission turned on or off."],
      ["logRoleDeleted", "Role deleted", "Who deleted it and what it had."],
      ["logMemberRolesChanged", "Member roles changed", "Roles given and taken, and who did it."],
    ],
  },
  {
    title: "Voice Events",
    icon: "🔊",
    items: [
      ["logVoice", "Voice activity", "Joins, leaves and moves, plus mods moving, disconnecting, muting or deafening members."],
      ["logVoiceDetails", "Voice details", "Members muting or deafening themselves, streaming, and turning cameras on or off. Very busy."],
      ["logVoiceTime", "Time spent in voice", "Adds how long they stayed to every voice leave and move."],
      ["logVoiceStatus", "Voice channel status", "Who set or cleared a voice channel's status, and what it said before and after."],
      ["logSoundboard", "Soundboard and effects", "Who played which sound or emoji effect, and where. Busy."],
    ],
  },
  {
    title: "Commands and Dashboard",
    icon: "⌨️",
    items: [
      ["logCommands", "Commands used", "Every slash command and app menu someone uses, with what they typed and where."],
      ["logDashboardChanges", "Dashboard changes", "Every change made in this dashboard: who, which page, and each setting's old and new value."],
    ],
  },
  {
    title: "Server Events",
    icon: "⚙️",
    items: [
      ["logServerEdited", "Server edited", "Every setting changed (name, icon, AFK, verification…), onboarding and Server Guide."],
      ["logEmojisUpdated", "Emojis, stickers and sounds", "Emojis, stickers and soundboard sounds added, changed or removed."],
      ["logWebhooks", "Webhooks", "Webhooks made, changed or deleted. Webhooks can post as anyone, so watch these."],
      ["logIntegrations", "Bots and apps", "Bots, apps and integrations added, changed or removed, and who added them."],
      ["logScheduledEvents", "Events and stages", "Scheduled events and stages made, changed or ended."],
      ["logEventInterest", "Event interest", "Who presses Interested on a server event, or takes it back."],
    ],
  },
  {
    title: "Channel Events",
    icon: "📺",
    items: [
      ["logChannelCreated", "Channel created", "Who made it, its type, category and permission rules."],
      ["logChannelUpdated", "Channel updated / moved", "Every change, each permission allowed or denied per role, and moves (before and after)."],
      ["logChannelDeleted", "Channel deleted", "Who deleted it and what it was."],
    ],
  },
];

function IgnoredChannelsPicker({
  guildId,
  value,
  onChange,
}: {
  guildId: string;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const [channels, setChannels] = useState<DiscordChannelOption[]>([]);
  const [pick, setPick] = useState("");

  useEffect(() => {
    api.getDiscordChannels(guildId).then((result) => setChannels(result.textChannels));
  }, [guildId]);

  const available = channels.filter((c) => !value.includes(c.id));

  return (
    <div>
      <div className="flex flex-wrap gap-2 mb-2">
        {value.map((id) => {
          const channel = channels.find((c) => c.id === id);
          return (
            <span
              key={id}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-base-800 border border-white/10 text-slate-300"
            >
              #{channel?.name ?? id}
              <button
                type="button"
                onClick={() => onChange(value.filter((v) => v !== id))}
                className="text-slate-500 hover:text-neon-blue"
              >
                ×
              </button>
            </span>
          );
        })}
        {value.length === 0 && <span className="text-xs text-slate-500">No ignored channels.</span>}
      </div>
      <select
        className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
        value={pick}
        onChange={(e) => {
          if (e.target.value) onChange([...value, e.target.value]);
          setPick("");
        }}
      >
        <option value="">Add a channel to ignore…</option>
        {available.map((c) => (
          <option key={c.id} value={c.id}>
            #{c.name}
          </option>
        ))}
      </select>
    </div>
  );
}

// **bold** parts of a log line, the rest plain.
function LogText({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <p className="text-sm text-slate-300 whitespace-pre-line break-words">
      {parts.map((p, i) => (i % 2 ? <strong key={i} className="text-white font-semibold">{p}</strong> : <span key={i}>{p}</span>))}
    </p>
  );
}

function LogHistoryTab({ guildId }: { guildId: string }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [entries, setEntries] = useState<LogHistoryEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [keptDays, setKeptDays] = useState(90);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function load(reset: boolean, search = q, g = group) {
    setLoading(true);
    setError("");
    try {
      const page = await api.getLogHistory(guildId, { q: search.trim(), group: g, cursor: reset ? null : cursor });
      setEntries((prev) => (reset ? page.entries : [...prev, ...page.entries]));
      setCursor(page.nextCursor);
      setKeptDays(page.keptDays);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load the log history.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(true, "", "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);

  const groupLabel = (id: string) => LOG_GROUPS.find((g) => g.id === id)?.label ?? id;

  return (
    <div className="space-y-4 pb-16 max-w-3xl">
      <NeonCard>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void load(true);
          }}
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search: a name, @member, #channel, role, word or ID"
            className="flex-1 min-w-[220px] min-h-[44px] bg-base-950 border border-white/10 rounded-lg px-3 text-base"
            aria-label="Search the logs"
          />
          <select
            value={group}
            onChange={(e) => {
              setGroup(e.target.value);
              void load(true, q, e.target.value);
            }}
            className="min-h-[44px] bg-base-950 border border-white/10 rounded-lg px-3 text-sm"
            aria-label="Kind of log"
          >
            <option value="">Every kind</option>
            {LOG_GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
          <button type="submit" className="min-h-[44px] px-5 rounded-lg bg-neon-blue/15 border border-neon-blue/40 text-sm font-semibold text-neon-blue hover:bg-neon-blue/25">
            Search
          </button>
        </form>
        <p className="text-xs text-slate-500 mt-2">Every log Spartacus posts is kept here for {keptDays} days, even after the Discord messages are gone. Logs from before this update aren&apos;t included.</p>
      </NeonCard>

      <FormError message={error} />

      {entries.length === 0 && !loading && !error && <p className="text-sm text-slate-500">{q || group ? "Nothing matches that search." : "No logs saved yet. They appear here as things happen."}</p>}

      <div className="space-y-2">
        {entries.map((e) => (
          <NeonCard key={e.id}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <span className="text-xs font-semibold text-neon-blue">{groupLabel(e.group)}</span>
              <span className="text-xs text-slate-500">{new Date(e.createdAt).toLocaleString()}</span>
            </div>
            <LogText text={e.text.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g, (iso) => new Date(iso).toLocaleString())} />
          </NeonCard>
        ))}
      </div>

      {cursor && (
        <button type="button" disabled={loading} onClick={() => void load(false)} className="w-full min-h-[44px] rounded-lg border border-white/10 text-sm text-slate-300 hover:text-neon-blue disabled:opacity-50">
          {loading ? "Loading…" : "Load older logs"}
        </button>
      )}
      {loading && !entries.length && <p className="text-slate-400">Loading…</p>}
    </div>
  );
}

type SaveStatus = "idle" | "saving" | "saved" | "error";

function AuditLogTab({ guildId }: { guildId: string }) {
  const [config, setConfig] = useState<LoggingConfig | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [status, setStatus] = useState<SaveStatus>("idle");

  useEffect(() => {
    api.getLogging(guildId).then((loaded) => {
      setConfig(loaded);
      // Collapse any section with nothing turned on so the page opens tidy;
      // sections that already have active toggles stay open and visible.
      const initialCollapsed: Record<string, boolean> = {};
      for (const section of AUDIT_LOG_SECTIONS) {
        initialCollapsed[section.title] = !section.items.some(([key]) => Boolean(loaded[key]));
      }
      setCollapsed(initialCollapsed);
    });
  }, [guildId]);

  async function persist(next: LoggingConfig) {
    setConfig(next);
    setStatus("saving");
    try {
      const saved = await api.setLogging(guildId, next);
      setConfig(saved);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  if (!config) return <p className="text-slate-400">Loading…</p>;

  return (
    <div className="space-y-4 pb-16">
      <NeonCard className="max-w-lg">
        <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Log Channel</label>
        <ChannelSelect guildId={guildId} value={config.logChannelId} onChange={(channelId) => persist({ ...config, logChannelId: channelId })} />
        <button
          type="button"
          onClick={() => {
            const next = { ...config };
            for (const section of AUDIT_LOG_SECTIONS) for (const [key] of section.items) (next as Record<string, unknown>)[key] = true;
            setCollapsed({});
            persist(next);
          }}
          className="mt-3 w-full min-h-[44px] rounded-lg bg-neon-blue/15 border border-neon-blue/40 text-sm font-semibold text-neon-blue hover:bg-neon-blue/25 transition-colors"
        >
          Log everything (turn every switch on)
        </button>
      </NeonCard>

      <NeonCard className="max-w-lg">
        <h3 className="text-sm font-semibold text-slate-300 mb-1">Where each kind goes</h3>
        <p className="text-xs text-slate-500 mb-3">Pick a channel for any kind of log. Kinds left on &quot;Main log channel&quot; post to the channel above.</p>
        <div className="space-y-4">
          {LOG_GROUPS.map((g) => {
            const picked = config.logChannels?.[g.id] ?? null;
            return (
              <div key={g.id}>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <p className="text-sm font-medium">{g.label}</p>
                  {picked ? (
                    <button
                      type="button"
                      className="text-xs text-slate-500 hover:text-neon-blue"
                      onClick={() => {
                        const next = { ...(config.logChannels ?? {}) };
                        delete next[g.id];
                        persist({ ...config, logChannels: next });
                      }}
                    >
                      Use main log channel
                    </button>
                  ) : (
                    <span className="text-xs text-slate-500">Main log channel</span>
                  )}
                </div>
                <p className="text-xs text-slate-500 mb-1.5">{g.hint}</p>
                <ChannelSelect
                  guildId={guildId}
                  value={picked}
                  onChange={(channelId) => {
                    const next = { ...(config.logChannels ?? {}) };
                    if (channelId) next[g.id] = channelId;
                    else delete next[g.id];
                    persist({ ...config, logChannels: next });
                  }}
                />
              </div>
            );
          })}
        </div>
      </NeonCard>

      {AUDIT_LOG_SECTIONS.map((section) => {
        const allOn = section.items.every(([key]) => Boolean(config[key]));
        const isCollapsed = collapsed[section.title];
        return (
          <NeonCard key={section.title} className="max-w-lg">
            <div className="flex items-center justify-between mb-1">
              <button
                type="button"
                onClick={() => setCollapsed((prev) => ({ ...prev, [section.title]: !prev[section.title] }))}
                className="flex items-center gap-2 text-sm font-semibold text-slate-300 hover:text-neon-blue transition-colors"
              >
                <span className={`inline-block text-slate-500 transition-transform ${isCollapsed ? "" : "rotate-90"}`}>▶</span>
                <span>{section.icon}</span>
                <span>{section.title}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = { ...config };
                  for (const [key] of section.items) (next as Record<string, unknown>)[key] = !allOn;
                  persist(next);
                }}
                className="text-xs text-slate-500 hover:text-neon-blue transition-colors"
              >
                {allOn ? "Disable all" : "Enable all"}
              </button>
            </div>
            {!isCollapsed &&
              section.items.map(([key, label, desc]) => (
                <div key={key} className="flex items-center justify-between py-3 border-b border-white/5 last:border-0">
                  <div>
                    <p className="text-sm font-medium">{label}</p>
                    <p className="text-xs text-slate-500">{desc}</p>
                  </div>
                  <ToggleSwitch enabled={Boolean(config[key])} onChange={(next) => persist({ ...config, [key]: next })} label={label} />
                </div>
              ))}
          </NeonCard>
        );
      })}

      <NeonCard className="max-w-lg">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-300 flex items-center gap-2">
              <span>📊</span>
              <span>Weekly mod report</span>
            </h3>
            <p className="text-xs text-slate-500 mt-1">One post a week with bans, kicks, timeouts, deleted messages and AutoMod blocks, what each mod did, the busiest day, and how it compares to the week before. Posts with the Moderation logs.</p>
          </div>
          <ToggleSwitch enabled={config.weeklyModReport} onChange={(v) => persist({ ...config, weeklyModReport: v })} label="Weekly mod report" />
        </div>
        {config.weeklyModReport && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
            <select aria-label="Day" className="bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm min-h-[44px]" value={config.reportDay} onChange={(e) => persist({ ...config, reportDay: Number(e.target.value) })}>
              {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => (
                <option key={d} value={i}>{d}</option>
              ))}
            </select>
            <select aria-label="Time" className="bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm min-h-[44px]" value={config.reportHour} onChange={(e) => persist({ ...config, reportHour: Number(e.target.value) })}>
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>{`${h % 12 || 12}:00 ${h < 12 ? "AM" : "PM"}`}</option>
              ))}
            </select>
            <select aria-label="Time zone" className="bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm min-h-[44px]" value={config.reportTimeZone} onChange={(e) => persist({ ...config, reportTimeZone: e.target.value })}>
              {["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Phoenix", "America/Anchorage", "Pacific/Honolulu", "Europe/London", "Europe/Berlin", "Australia/Sydney", "UTC"].map((z) => (
                <option key={z} value={z}>{z.replace("_", " ")}</option>
              ))}
            </select>
          </div>
        )}
      </NeonCard>

      <NeonCard className="max-w-lg">
        <h3 className="text-sm font-semibold text-slate-300 mb-3 flex items-center gap-2">
          <span>🚫</span>
          <span>Ignored</span>
        </h3>
        <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Ignored Channels</label>
        <IgnoredChannelsPicker
          guildId={guildId}
          value={config.ignoredChannelIds}
          onChange={(ids) => persist({ ...config, ignoredChannelIds: ids })}
        />

        <div className="flex items-center justify-between py-3 border-b border-white/5 mt-2">
          <div>
            <p className="text-sm font-medium">Don't log actions made by bots</p>
          </div>
          <ToggleSwitch enabled={config.ignoreBots} onChange={(v) => persist({ ...config, ignoreBots: v })} label="Ignore bots" />
        </div>
        <div className="flex items-center justify-between py-3">
          <div>
            <p className="text-sm font-medium">Don't display user thumbnails</p>
          </div>
          <ToggleSwitch enabled={config.hideThumbnails} onChange={(v) => persist({ ...config, hideThumbnails: v })} label="Hide thumbnails" />
        </div>
      </NeonCard>

      <div className="fixed bottom-0 left-0 right-0 sm:left-64 z-20 flex justify-end px-6 py-3 bg-base-950/90 backdrop-blur border-t border-white/5">
        <span className="text-xs text-slate-500 flex items-center gap-2">
          {status === "saving" && <>Saving…</>}
          {status === "saved" && <span className="text-neon-blue">✓ All changes saved</span>}
          {status === "error" && <span className="text-red-400">⚠ Failed to save — try again</span>}
          {status === "idle" && <>Changes save automatically</>}
        </span>
      </div>
    </div>
  );
}

const EMPTY_AUTOPURGE = {
  intervalSeconds: 3600,
  ignorePinned: true,
  ignoreImages: false,
  ignoreLinks: false,
  protectedEmojis: [] as string[],
};

function secondsToParts(total: number) {
  const clamped = Math.max(0, total);
  const days = Math.floor(clamped / 86400);
  const minutes = Math.floor((clamped % 86400) / 60);
  const seconds = clamped % 60;
  return { days, minutes, seconds };
}
function partsToSeconds(days: number, minutes: number, seconds: number) {
  return Math.max(0, days) * 86400 + Math.max(0, minutes) * 60 + Math.max(0, seconds);
}
function formatDuration(totalSeconds: number) {
  const { days, minutes, seconds } = secondsToParts(totalSeconds);
  const parts: string[] = [];
  if (days) parts.push(`${days}d`);
  if (minutes) parts.push(`${minutes}m`);
  if (seconds || parts.length === 0) parts.push(`${seconds}s`);
  return parts.join(" ");
}

function AutoPurgeTab({ guildId }: { guildId: string }) {
  const confirm = useConfirm();
  const [configs, setConfigs] = useState<AutoPurgeConfigRow[]>([]);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [channelOptions, setChannelOptions] = useState<DiscordChannelOption[]>([]);
  const [form, setForm] = useState(EMPTY_AUTOPURGE);
  const [emojiDraft, setEmojiDraft] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  function refresh() {
    api.getAutoPurgeConfigs(guildId).then(setConfigs);
    api.getDiscordChannels(guildId).then((r) => setChannelOptions([...r.textChannels, ...r.voiceChannels]));
  }
  useEffect(refresh, [guildId]);

  function channelLabel(id: string): string {
    const c = channelOptions.find((c) => c.id === id);
    if (!c) return `#${id}`;
    return c.categoryName ? `${c.categoryName} / #${c.name}` : `#${c.name}`;
  }

  // Polls the server every 15s so "last ran"/"next run" reflect reality
  // without a manual page refresh, and ticks a local clock every second so
  // the relative "next run in Xm" text keeps counting down smoothly between
  // those polls instead of jumping once every 15s.
  useEffect(() => {
    const poll = setInterval(refresh, 15_000);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [guildId]);

  function openAdd() {
    setEditingId(null);
    setChannelId(null);
    setForm(EMPTY_AUTOPURGE);
    setEmojiDraft("");
    setError(null);
    setShowForm(true);
  }

  function openEdit(row: AutoPurgeConfigRow) {
    setEditingId(row.id);
    setChannelId(row.channelId);
    setForm({
      intervalSeconds: row.intervalSeconds,
      ignorePinned: row.ignorePinned,
      ignoreImages: row.ignoreImages,
      ignoreLinks: row.ignoreLinks,
      protectedEmojis: row.protectedEmojis,
    });
    setEmojiDraft("");
    setError(null);
    setShowForm(true);
  }

  async function save() {
    if (!channelId) {
      setError("Select a channel before saving.");
      return;
    }
    setError(null);
    if (editingId) {
      await api.updateAutoPurgeConfig(guildId, editingId, form);
    } else {
      await api.addAutoPurgeConfig(guildId, { channelId, ...form });
    }
    setShowForm(false);
    setEditingId(null);
    refresh();
  }

  async function remove(row: AutoPurgeConfigRow) {
    if (!(await confirm(`Stop auto-purging ${channelLabel(row.channelId)}?`))) return;
    await api.deleteAutoPurgeConfig(guildId, row.id);
    refresh();
  }

  function runStatus(row: AutoPurgeConfigRow): string {
    if (!row.lastRunAt) return "not run yet";
    const lastRun = new Date(row.lastRunAt).getTime();
    const dueAt = lastRun + row.intervalSeconds * 1000;
    const secondsAgo = Math.max(0, Math.floor((now - lastRun) / 1000));
    if (dueAt <= now) return `last ran ${formatDuration(secondsAgo)} ago · due on the next check (every 1m)`;
    return `last ran ${formatDuration(secondsAgo)} ago · next in ~${formatDuration(Math.ceil((dueAt - now) / 1000))}`;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <p className="text-sm text-slate-400 max-w-2xl">
          Automatically deletes messages in the channels below on a schedule — everything eligible up to Discord's 14-day bulk-delete
          limit, minus whatever you choose to protect.
        </p>
        <button onClick={openAdd} className="neon-button-sm shrink-0">
          + Add channel
        </button>
      </div>

      {showForm && (
        <NeonCard className="max-w-lg">
          <div className="flex items-center justify-between mb-3">
            <p className="font-medium">{editingId ? "Edit Auto-Purge" : "Auto-Purge a Channel"}</p>
            <button
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
              className="text-slate-500 hover:text-slate-300 text-xs"
            >
              Close
            </button>
          </div>
          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
            Channel
            <Required />
          </label>
          {editingId ? (
            <p className="text-sm text-slate-300 bg-base-950 border border-white/10 rounded-lg p-2.5 mb-1">{channelLabel(channelId ?? "")}</p>
          ) : (
            <ChannelSelect guildId={guildId} value={channelId} onChange={setChannelId} />
          )}
          {editingId && <p className="text-xs text-slate-600 -mt-1 mb-4">Channel can't be changed once set — remove and re-add to purge a different one.</p>}

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Run every</label>
          {(() => {
            const { days, minutes, seconds } = secondsToParts(form.intervalSeconds);
            return (
              <div className="grid grid-cols-3 gap-2 mb-1">
                <div>
                  <input
                    type="number"
                    min={0}
                    className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                    value={days}
                    onChange={(e) => setForm({ ...form, intervalSeconds: partsToSeconds(Number(e.target.value), minutes, seconds) })}
                  />
                  <p className="text-[10px] text-slate-600 mt-1">Days</p>
                </div>
                <div>
                  <input
                    type="number"
                    min={0}
                    className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                    value={minutes}
                    onChange={(e) => setForm({ ...form, intervalSeconds: partsToSeconds(days, Number(e.target.value), seconds) })}
                  />
                  <p className="text-[10px] text-slate-600 mt-1">Minutes</p>
                </div>
                <div>
                  <input
                    type="number"
                    min={0}
                    className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                    value={seconds}
                    onChange={(e) => setForm({ ...form, intervalSeconds: partsToSeconds(days, minutes, Number(e.target.value)) })}
                  />
                  <p className="text-[10px] text-slate-600 mt-1">Seconds</p>
                </div>
              </div>
            );
          })()}
          <p className="text-xs text-slate-600 mb-4">Checked every minute, so anything shorter than that still only runs on the next check.</p>

          <div className="mb-4">
            {[
              ["Skip pinned messages", "Never delete a pinned message.", form.ignorePinned, (v: boolean) => setForm({ ...form, ignorePinned: v })],
              ["Skip images", "Never delete messages with an image attachment.", form.ignoreImages, (v: boolean) => setForm({ ...form, ignoreImages: v })],
              ["Skip links", "Never delete messages containing a URL.", form.ignoreLinks, (v: boolean) => setForm({ ...form, ignoreLinks: v })],
            ].map(([label, hint, enabled, onChange]) => (
              <div key={label as string} className="flex items-center justify-between py-2.5 border-b border-white/5 last:border-b-0">
                <div>
                  <p className="text-sm text-slate-200">{label as string}</p>
                  <p className="text-xs text-slate-500">{hint as string}</p>
                </div>
                <ToggleSwitch enabled={enabled as boolean} onChange={onChange as (v: boolean) => void} label={label as string} />
              </div>
            ))}
          </div>

          <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Skip messages reacted with</label>
          <div className="mb-2">
            <EmojiPicker
              guildId={guildId}
              value={emojiDraft}
              placeholder="＋ Add an emoji, e.g. ⭐"
              onChange={(emoji) => {
                if (emoji && !form.protectedEmojis.includes(emoji)) setForm({ ...form, protectedEmojis: [...form.protectedEmojis, emoji] });
                setEmojiDraft("");
              }}
            />
          </div>
          {form.protectedEmojis.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-4">
              {form.protectedEmojis.map((e) => (
                <span key={e} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs bg-base-800 border border-white/10">
                  <DiscordEmoji value={e} size={16} />
                  <button onClick={() => setForm({ ...form, protectedEmojis: form.protectedEmojis.filter((x) => x !== e) })} className="text-slate-500 hover:text-rose-400">
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex gap-2">
            <button onClick={save} disabled={!channelId} className="neon-button disabled:opacity-50">
              {editingId ? "Save Changes" : "Save"}
            </button>
            <button
              onClick={() => {
                setShowForm(false);
                setEditingId(null);
              }}
              className="px-4 py-2 text-sm text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>
          <FormError message={error} />
        </NeonCard>
      )}

      <NeonCard className="max-w-lg">
        {configs.length === 0 ? (
          <p className="text-sm text-slate-500">No channels are being auto-purged yet.</p>
        ) : (
          <div className="divide-y divide-white/5">
            {configs.map((c) => (
              <div key={c.id} className="flex items-center justify-between py-3 text-sm gap-3">
                <div className="min-w-0">
                  <p className="font-medium">{channelLabel(c.channelId)}</p>
                  <p className="text-xs text-slate-500">
                    every {formatDuration(c.intervalSeconds)}
                    {c.ignorePinned ? " · skips pinned" : ""}
                    {c.ignoreImages ? " · skips images" : ""}
                    {c.ignoreLinks ? " · skips links" : ""}
                    {c.protectedEmojis.length > 0 ? ` · protects ${c.protectedEmojis.join(" ")}` : ""}
                  </p>
                  <p className="text-xs text-neon-blue/80 mt-0.5">{runStatus(c)}</p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button onClick={() => openEdit(c)} className="text-slate-400 hover:text-slate-200 text-xs">
                    Edit
                  </button>
                  <button onClick={() => remove(c)} className="text-slate-500 hover:text-rose-400 text-xs">
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </NeonCard>
    </div>
  );
}

function CommandsTab({ guildId }: { guildId: string }) {
  return (
    <div className="space-y-4">
      <NeonCard>
        <p className="font-medium">Your own slash commands</p>
        <p className="text-xs text-slate-500 mt-1">
          They live in{" "}
          <a href={`/dashboard/${guildId}/commands`} className="text-neon-blue hover:underline">
            Custom Commands
          </a>{" "}
          now, with the Command Builder: name a /command and stack any steps, from replies to roles, channels, onboarding and moderation.
        </p>
      </NeonCard>

      <AllCommands guildId={guildId} />
    </div>
  );
}

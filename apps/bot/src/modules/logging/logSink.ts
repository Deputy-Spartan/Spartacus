import { AttachmentBuilder, EmbedBuilder, type ActionRowBuilder, type Client, type MessageActionRowComponentBuilder } from "discord.js";
import { createHash } from "node:crypto";
import type { LoggingConfig } from "@spartacus/db";
import { LOG_HISTORY_DAYS, logGroupOf } from "@spartacus/shared";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";
import { claimEvent, sweepEventClaims } from "../../lib/eventClaims";

// The one way every log is posted: checks its switch, saves it to the log
// history, and sends it to the channel picked for its kind (or the main
// log channel).

export type LogToggle = {
  [K in keyof LoggingConfig]: LoggingConfig[K] extends boolean ? K : never;
}[keyof LoggingConfig];

// Settings are read for every message, reaction and voice change, so they're
// kept for a few seconds instead of asked for every time.
const CONFIG_TTL_MS = 10_000;
const configCache = new Map<string, { at: number; config: LoggingConfig | null }>();

export async function loggingConfig(guildId: string): Promise<LoggingConfig | null> {
  const hit = configCache.get(guildId);
  if (hit && Date.now() - hit.at < CONFIG_TTL_MS) return hit.config;
  const enabled = await isModuleEnabled(guildId, "MODERATION");
  const config = enabled ? await prisma.loggingConfig.findUnique({ where: { guildId } }).catch(() => null) : null;
  if (configCache.size > 500) configCache.clear();
  configCache.set(guildId, { at: Date.now(), config });
  return config;
}

export function forgetLoggingConfig(guildId: string) {
  configCache.delete(guildId);
}

function ignored(config: LoggingConfig) {
  return Array.isArray(config.ignoredChannelIds) ? (config.ignoredChannelIds as string[]) : [];
}

export function isIgnoredChannel(config: LoggingConfig, channelId: string | null | undefined) {
  return !!channelId && ignored(config).includes(channelId);
}

// Whether a log of this kind would be posted at all, so callers can skip
// slow lookups (like the audit log) when it's switched off.
export async function wantsLog(guildId: string, toggle: LogToggle, aboutChannelId?: string | null) {
  const config = await loggingConfig(guildId);
  return !!config && !!config[toggle] && !isIgnoredChannel(config, aboutChannelId);
}

// During a deploy the old and new bot both run for a moment and both see
// every event. Whichever copy claims a log first posts it; the claim is
// keyed on what the log says, per 15 seconds, so it's only posted once.
async function firstToPost(guildId: string, text: string) {
  const hash = createHash("sha1").update(text).digest("hex").slice(0, 16);
  void sweepEventClaims();
  return claimEvent(`log:${guildId}:${hash}:${Math.floor(Date.now() / 15_000)}`).catch(() => true);
}

const ids = (text: string, re: RegExp) => [...new Set([...text.matchAll(re)].map((m) => m[1]))].slice(0, 50);

let lastPrune = 0;
async function pruneHistory() {
  if (Date.now() - lastPrune < 6 * 3600_000) return;
  lastPrune = Date.now();
  await prisma.logEntry.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - LOG_HISTORY_DAYS * 86_400_000) } } }).catch(() => null);
}

export interface PostLogOptions {
  aboutChannelId?: string | null; // skipped when this channel is on the ignore list
  authorIsBot?: boolean; // skipped when "Ignore bots" is on
  files?: AttachmentBuilder[];
  components?: ActionRowBuilder<MessageActionRowComponentBuilder>[]; // e.g. the Restore button
}

export async function postLog(client: Client, guildId: string, toggle: LogToggle, embed: EmbedBuilder, opts: PostLogOptions = {}) {
  const config = await loggingConfig(guildId);
  if (!config || !config[toggle]) return;
  if (isIgnoredChannel(config, opts.aboutChannelId)) return;
  if (opts.authorIsBot && config.ignoreBots) return;
  if (!embed.data.timestamp) embed.setTimestamp();

  const text = [embed.data.title, embed.data.description, ...(embed.data.fields ?? []).map((f) => `**${f.name}:** ${f.value}`)].filter(Boolean).join("\n");
  if (!(await firstToPost(guildId, text))) return;

  const group = logGroupOf(toggle);
  void prisma.logEntry
    .create({
      data: {
        guildId,
        group,
        kind: toggle,
        text: text.slice(0, 6000),
        userIds: ids(text, /<@!?(\d{15,21})>/g),
        channelIds: ids(text, /<#(\d{15,21})>/g),
      },
    })
    .catch(() => null);
  void pruneHistory();

  const perGroup = (config.logChannels ?? {}) as Record<string, string | undefined>;
  const channelId = perGroup[group] || config.logChannelId;
  if (!channelId || ignored(config).includes(channelId)) return;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!isSendableChannel(channel)) return;
  const components = opts.components ?? [];
  await channel.send({ embeds: [embed], files: opts.files ?? [], components, allowedMentions: { parse: [] } }).catch(async () => {
    // Files too big for the channel: post the log without them.
    if (opts.files?.length) await channel.send({ embeds: [embed], components, allowedMentions: { parse: [] } }).catch(() => null);
  });
}

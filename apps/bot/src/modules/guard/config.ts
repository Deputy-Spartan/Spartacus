import type { Client, EmbedBuilder, ActionRowBuilder, MessageActionRowComponentBuilder } from "discord.js";
import type { ServerGuardConfig } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";

// Server Guard settings, read on every message and join, so kept for a few seconds.
const TTL = 15_000;
const cache = new Map<string, { at: number; row: ServerGuardConfig | null }>();

export async function guardConfig(guildId: string): Promise<ServerGuardConfig | null> {
  const hit = cache.get(guildId);
  if (hit && Date.now() - hit.at < TTL) return hit.row;
  const row = await prisma.serverGuardConfig.findUnique({ where: { guildId } }).catch(() => null);
  if (cache.size > 500) cache.clear();
  cache.set(guildId, { at: Date.now(), row });
  return row;
}

export function forgetGuardConfig(guildId: string) {
  cache.delete(guildId);
}

// Sends to the staff alert channel picked on the Server Guard page.
export async function sendStaffAlert(
  client: Client,
  config: ServerGuardConfig | null,
  body: { content?: string; embeds: EmbedBuilder[]; components?: ActionRowBuilder<MessageActionRowComponentBuilder>[] },
) {
  if (!config?.staffChannelId) return null;
  const ch = await client.channels.fetch(config.staffChannelId).catch(() => null);
  if (!isSendableChannel(ch)) return null;
  return ch.send({ ...body, allowedMentions: { parse: [] } }).catch(() => null);
}

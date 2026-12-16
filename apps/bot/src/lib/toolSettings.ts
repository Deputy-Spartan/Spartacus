import type { Prisma } from "@spartacus/db";
import { cleanTool, type ToolKey, type ToolValue } from "@spartacus/shared";
import { prisma } from "./prisma";

// Reads the "100 server tools" settings (and their saved state), cached a
// few seconds because some are checked on every message.
const TTL = 15_000;
const cache = new Map<string, { at: number; value: unknown }>();

export async function tool<K extends ToolKey>(guildId: string, key: K): Promise<ToolValue<K>> {
  const k = `${guildId}:${key}`;
  const hit = cache.get(k);
  if (hit && Date.now() - hit.at < TTL) return hit.value as ToolValue<K>;
  const row = await prisma.toolSetting.findUnique({ where: { guildId_key: { guildId, key } } }).catch(() => null);
  const value = cleanTool(key, row?.value);
  if (cache.size > 5000) cache.clear();
  cache.set(k, { at: Date.now(), value });
  return value;
}

export function forgetTool(guildId: string, key: string) {
  cache.delete(`${guildId}:${key}`);
}

// Every server that has a tool switched on (for the timed jobs).
export async function guildsWith<K extends ToolKey>(key: K): Promise<{ guildId: string; value: ToolValue<K> }[]> {
  const rows = await prisma.toolSetting.findMany({ where: { key } }).catch(() => []);
  return rows
    .map((r) => ({ guildId: r.guildId, value: cleanTool(key, r.value) }))
    .filter((r) => (r.value as { enabled?: boolean }).enabled !== false);
}

// Saved state that isn't a setting (what was archived, the saved layout…).
export async function readState<T>(guildId: string, key: string, fallback: T): Promise<T> {
  const row = await prisma.toolSetting.findUnique({ where: { guildId_key: { guildId, key: `state:${key}` } } }).catch(() => null);
  return (row?.value as T | undefined) ?? fallback;
}

export async function writeState(guildId: string, key: string, value: unknown) {
  const k = `state:${key}`;
  const json = value as Prisma.InputJsonValue;
  await prisma.toolSetting.upsert({ where: { guildId_key: { guildId, key: k } }, create: { guildId, key: k, value: json }, update: { value: json } });
}

export async function saveTool<K extends ToolKey>(guildId: string, key: K, value: unknown): Promise<ToolValue<K>> {
  const clean = cleanTool(key, value);
  const json = clean as unknown as Prisma.InputJsonValue;
  await prisma.toolSetting.upsert({ where: { guildId_key: { guildId, key } }, create: { guildId, key, value: json }, update: { value: json } });
  forgetTool(guildId, key);
  return clean;
}

export async function deleteState(guildId: string, key: string) {
  await prisma.toolSetting.deleteMany({ where: { guildId, key: `state:${key}` } }).catch(() => null);
}

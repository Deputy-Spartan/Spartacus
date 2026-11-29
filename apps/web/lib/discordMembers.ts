"use client";

import { useEffect, useState } from "react";
import { api, type DiscordMemberOption } from "./api";

// One shared lookup of Discord members (name + avatar) for the whole
// dashboard: ids asked for in the same moment go out in one call, and each
// member is only looked up once per visit.

export function discordAvatarUrl(userId: string, avatar: string | null | undefined, size = 64): string {
  if (avatar) return `https://cdn.discordapp.com/avatars/${userId}/${avatar}.${avatar.startsWith("a_") ? "gif" : "png"}?size=${size}`;
  let n = 0;
  try {
    n = Number((BigInt(userId) >> 22n) % 6n);
  } catch {
    n = 0;
  }
  return `https://cdn.discordapp.com/embed/avatars/${n}.png`;
}

export const isDiscordId = (s: string | null | undefined): s is string => !!s && /^\d{15,25}$/.test(s);

type Entry = DiscordMemberOption | null; // null = not in the server
const cache = new Map<string, Entry>();
const waiting = new Map<string, Set<string>>(); // guildId → ids to fetch
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

function flush() {
  timer = null;
  const jobs = [...waiting.entries()];
  waiting.clear();
  for (const [guildId, set] of jobs) {
    const ids = [...set];
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = ids.slice(i, i + 50);
      api
        .getDiscordMembers(guildId, chunk)
        .then((rows) => {
          for (const id of chunk) {
            const row = rows.find((r) => r.id === id);
            // The API answers a missing member with their id as the name.
            cache.set(`${guildId}:${id}`, row && !(row.username === id && !row.avatar) ? row : null);
          }
        })
        .catch(() => {
          for (const id of chunk) cache.set(`${guildId}:${id}`, null);
        })
        .finally(() => listeners.forEach((l) => l()));
    }
  }
}

function want(guildId: string, ids: string[]) {
  let added = false;
  for (const id of ids) {
    if (!isDiscordId(id) || cache.has(`${guildId}:${id}`)) continue;
    const set = waiting.get(guildId) ?? new Set<string>();
    if (!set.has(id)) {
      set.add(id);
      added = true;
    }
    waiting.set(guildId, set);
  }
  if (added && !timer) timer = setTimeout(flush, 25);
}

// The members for these ids, filled in as they arrive.
export function useDiscordMembers(guildId: string | undefined, ids: Array<string | null | undefined>): Record<string, DiscordMemberOption | null> {
  const key = ids.filter(isDiscordId).join(",");
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  useEffect(() => {
    if (guildId && key) want(guildId, key.split(","));
  }, [guildId, key]);
  const out: Record<string, DiscordMemberOption | null> = {};
  if (guildId) for (const id of key ? key.split(",") : []) if (cache.has(`${guildId}:${id}`)) out[id] = cache.get(`${guildId}:${id}`) ?? null;
  return out;
}

export function memberLabel(m: DiscordMemberOption | null | undefined, fallback: string): string {
  if (!m) return fallback;
  return m.nickname && m.nickname !== m.username ? `${m.nickname} (${m.username})` : m.username;
}

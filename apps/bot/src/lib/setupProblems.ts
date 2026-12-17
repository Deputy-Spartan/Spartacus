import { DiscordAPIError, type Client } from "discord.js";
import { logSetupProblem } from "@spartacus/db";
import { describeSetupProblem } from "@spartacus/shared";

// Every request Spartacus makes to Discord goes through client.rest.request.
// When one fails because of how the server is set up (a missing permission,
// a deleted channel or role, a Discord limit), this logs it in plain words
// with how to fix it, even where the feature itself quietly carries on.
// The error is always passed on unchanged.

const REPEAT_MS = 60 * 60 * 1000; // the same problem is logged once an hour
const seen = new Map<string, number>();

function guildFor(client: Client, path: string): string | null {
  const g = path.match(/^\/guilds\/(\d{15,21})/);
  if (g) return g[1];
  const c = path.match(/^\/channels\/(\d{15,21})/);
  if (c) {
    const ch = client.channels.cache.get(c[1]);
    return ch && "guildId" in ch ? (ch.guildId as string) : null;
  }
  return null;
}

export function watchSetupProblems(client: Client) {
  const rest = client.rest;
  const original = rest.request.bind(rest);
  rest.request = async (options) => {
    try {
      return await original(options);
    } catch (err) {
      try {
        if (err instanceof DiscordAPIError && typeof err.code === "number") report(client, err);
      } catch {
        /* never let logging change what the caller sees */
      }
      throw err;
    }
  };
}

function report(client: Client, err: DiscordAPIError) {
  const path = new URL(err.url).pathname.replace(/^\/api\/v\d+/, "");
  const guildId = guildFor(client, path);
  if (!guildId) return;
  const guild = client.guilds.cache.get(guildId);
  const problem = describeSetupProblem(err.code as number, err.method.toUpperCase(), path, err.message, {
    channel: (id) => {
      const ch = client.channels.cache.get(id);
      return ch && "name" in ch && ch.name ? `#${ch.name}` : null;
    },
    role: (id) => {
      const r = guild?.roles.cache.get(id);
      return r ? `@${r.name}` : null;
    },
  });
  if (!problem) return;
  const key = `${guildId}:${problem.message}`;
  const now = Date.now();
  if (now - (seen.get(key) ?? 0) < REPEAT_MS) return;
  seen.set(key, now);
  if (seen.size > 2000) for (const [k, at] of seen) if (now - at > REPEAT_MS) seen.delete(k);
  void logSetupProblem(guildId, problem.message, problem.fix);
}

import { lastChangeTime, logError } from "@spartacus/db";

// Jobs that post things made on the dashboard (polls, role panels, events,
// match panels…) try again on their next turn when a post fails. If it keeps
// failing (the bot can't see or post in that channel, or the channel is gone)
// that would be a failed Discord request every few seconds forever, and Discord
// blocks bots that send too many failed requests. So each stuck post waits
// longer between tries: 1 minute, then 5, then 10. Saving anything on the
// dashboard, moving it to another channel, or a bot restart tries straight away.
const WAITS_MS = [60_000, 5 * 60_000, 10 * 60_000];

const stuck = new Map<string, { fails: number; nextAt: number; failedAt: number; mark: string }>();

// `mark` is anything that changes when the post is saved again (like its
// updatedAt or channel), so an edit on the dashboard skips the wait.
export function canTryPost(key: string, mark = "", now = Date.now()): boolean {
  const s = stuck.get(key);
  if (!s) return true;
  if (s.mark !== mark) {
    stuck.delete(key);
    return true;
  }
  // Something was saved on the dashboard since it failed (maybe the fix): try again, but
  // no more than every 15 seconds (Stream Deck presses count as saves too).
  if (now - s.failedAt >= 15_000 && lastChangeTime() > s.failedAt) return true;
  return now >= s.nextAt;
}

export function postWorked(key: string) {
  stuck.delete(key);
}

// Counts a failure and, the first time, says why on the dashboard's error list.
export function postFailed(key: string, opts: { guildId: string; what: string; channelId?: string | null; err?: unknown; mark?: string; why?: string }, now = Date.now()) {
  const prev = stuck.get(key);
  const fails = (prev?.fails ?? 0) + 1;
  stuck.set(key, { fails, nextAt: now + WAITS_MS[Math.min(fails, WAITS_MS.length) - 1], failedAt: now, mark: opts.mark ?? prev?.mark ?? "" });
  if (fails > 1) return;
  const code = (opts.err as { code?: number } | undefined)?.code;
  const where = opts.channelId ? ` in <#${opts.channelId}> (${opts.channelId})` : "";
  const why =
    opts.why ??
    (code === 50001 || code === 50013
      ? "Spartacus can't see or post in that channel. Give it View Channel, Send Messages and Embed Links there"
      : code === 10003 || !opts.err
        ? "the channel is gone or Spartacus can't see it. Pick the channel again on the dashboard"
        : "Discord refused it");
  logError("bot", new Error(`Couldn't post the ${opts.what}${where}: ${why}. It tries again in 1, 5, then every 10 minutes.`), opts.guildId);
}

// For tests.
export const _stuckCount = () => stuck.size;
export const _resetStuck = () => stuck.clear();

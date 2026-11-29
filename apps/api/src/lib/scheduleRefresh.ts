import { getBotClient } from "./botClient";

// Updating the Discord schedule posts and events can take a while (several
// posts, many events, Discord rate limits), so dashboard saves don't wait for
// it. Quick changes in a row (auto-save) are rolled into one update, and any
// problem is kept to show the next time the page loads.
const timers = new Map<string, NodeJS.Timeout>();
const notes = new Map<string, string | null>();

async function runNow(guildId: string): Promise<string | null> {
  const client = getBotClient();
  if (!client) return null;
  const { updateSchedule } = await import("@spartacus/bot");
  const r = await updateSchedule(client, guildId, true);
  return r.message.ok ? r.eventProblem : (r.message.error ?? null);
}

/** Update the schedule posts a moment from now, in the background. */
export function refreshScheduleSoon(guildId: string, delayMs = 1500) {
  clearTimeout(timers.get(guildId));
  timers.set(
    guildId,
    setTimeout(() => {
      timers.delete(guildId);
      runNow(guildId)
        .then((note) => notes.set(guildId, note))
        .catch((err) => {
          console.error("[schedule] background update failed:", err instanceof Error ? err.message : err);
          notes.set(guildId, "Discord didn't take the last schedule update. It tries again within 10 minutes.");
        });
    }, delayMs)
  );
}

/** The last background update's problem, if any (for the page to show). */
export const lastScheduleNote = (guildId: string) => notes.get(guildId) ?? null;

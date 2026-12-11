// This browser's last answer to "can I open this server's dashboard?", so
// the dashboard frame (sidebar, top bar, tabs) shows straight away when it
// reloads, instead of a full "Opening your dashboard" screen every time.
// The server is still asked every time; a "no" from it still sends you away.

export interface RememberedGuild {
  id: string;
  name: string;
  icon: string | null;
  botInstalled: boolean;
}

interface Saved {
  at: number;
  isOwner: boolean;
  guilds: RememberedGuild[];
}

const KEY = "spartacus:dashboard-access";
const MAX_AGE = 12 * 60 * 60 * 1000;

/** The remembered answer, only if it allows this server and isn't too old. */
export function readAccess(guildId: string): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    if (!v || typeof v.at !== "number" || Date.now() - v.at > MAX_AGE || !Array.isArray(v.guilds)) return null;
    return v.guilds.some((g) => g?.id === guildId && g.botInstalled) ? v : null;
  } catch {
    return null;
  }
}

/** The remembered server list, if it isn't too old (for the server picker). */
export function readRememberedGuilds(): RememberedGuild[] | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    return v && typeof v.at === "number" && Date.now() - v.at <= MAX_AGE && Array.isArray(v.guilds) ? v.guilds : null;
  } catch {
    return null;
  }
}

export function rememberAccess(isOwner: boolean, guilds: RememberedGuild[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), isOwner, guilds: guilds.map(({ id, name, icon, botInstalled }) => ({ id, name, icon, botInstalled })) }));
  } catch {
    // private window: it just asks every time
  }
}

export function forgetAccess() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

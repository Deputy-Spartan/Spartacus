import type { ChatCommandsConfig, ChatCommandsState, CycleMode, OverlayCycle, RsvpOption, TempGameChoice, TextOverrides, ToolKey, ToolValue, ImportedMessage } from "@spartacus/shared";
import type { EmbedExtra } from "./embedExtra";
import { cacheable, cachedGet, clearApiCache, forgetArea } from "./apiCache";
import { forgetAccess } from "./dashboardAccess";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
const TOKEN_KEY = "spartacus_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  clearApiCache();
  forgetAccess();
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  clearApiCache();
  forgetAccess();
  localStorage.removeItem(TOKEN_KEY);
}

// Loads go through the shared memory in apiCache, so pages you've opened show
// their values straight away. Saves, creates and deletes go straight to the
// API and make the memory forget that part of the dashboard.
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  if (method === "GET" && cacheable(path)) return cachedGet<T>(path, () => send(path, init).then((res) => res.text()));
  const res = await send(path, init);
  if (method !== "GET") {
    forgetArea(path);
    // Tells anything showing derived state (setup badges, the health score)
    // that a setting just changed, so it reloads instead of going stale.
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("spartacus:saved", { detail: { path } }));
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

// The API sleeps when nobody has used it for a while and takes up to a minute
// to wake. Instead of failing (which used to log people out), loads wait and
// try again, and the "Waking up Spartacus" card shows meanwhile.
const WAKE_DELAYS = [2000, 3000, 5000, 8000, 10000, 15000];
let waking = 0;

function wakeEvent(name: "spartacus:waking" | "spartacus:awake", detail?: { attempt: number; max: number }) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(name, { detail }));
}

async function fetchWithWake(url: string, init: RequestInit): Promise<Response> {
  const isGet = (init.method ?? "GET").toUpperCase() === "GET";
  for (let attempt = 0; ; attempt++) {
    let res: Response | null = null;
    let err: unknown = null;
    try {
      res = await fetch(url, init);
    } catch (e) {
      err = e;
    }
    // 502/503/504 come from the host before the API itself saw anything, so
    // trying again is safe for saves too. A network failure is only retried
    // for loads, since a save might have gone through.
    // Our own API answers errors in JSON ("Discord said no: ..."); the host's
    // sleep page doesn't. A JSON answer means the API is awake, so show its
    // reason instead of retrying behind "Waking up".
    const fromApi = !!res && (res.headers.get("content-type") ?? "").includes("application/json");
    const asleep = res ? [502, 503, 504].includes(res.status) && !fromApi : isGet;
    if (!asleep || attempt >= WAKE_DELAYS.length || typeof window === "undefined") {
      if (attempt > 0 && --waking === 0) wakeEvent("spartacus:awake");
      if (res) return res;
      throw err;
    }
    if (attempt === 0) waking++;
    wakeEvent("spartacus:waking", { attempt: attempt + 1, max: WAKE_DELAYS.length });
    await new Promise((r) => setTimeout(r, WAKE_DELAYS[attempt]));
  }
}

// About once a day while you use the dashboard, swap the token for a fresh
// 30-day one, so you only have to sign in again after a month away.
let refreshing = false;
export async function refreshSessionIfOld() {
  const token = getToken();
  if (!token || refreshing) return;
  try {
    const { iat } = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))) as { iat?: number };
    if (!iat || Date.now() / 1000 - iat < 12 * 60 * 60) return;
    refreshing = true;
    const res = await send("/auth/refresh", { method: "POST" });
    const { token: fresh } = (await res.json()) as { token?: string };
    // Swap only if nobody signed out or in meanwhile.
    if (fresh && getToken() === token) localStorage.setItem(TOKEN_KEY, fresh);
  } catch {
    // keep the current token; it's still good
  } finally {
    refreshing = false;
  }
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  const token = getToken();
  const res = await fetchWithWake(`${API_URL}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });

  // A single choke point for "your session is no longer valid" — expired
  // (24h token lifetime) or revoked (owner pulled your dashboard access) —
  // so every page gets a clean redirect to a real login screen instead of
  // each one needing its own 401 handling (previously inconsistent: some
  // pages caught it, most didn't).
  if (res.status === 401) {
    clearToken();
    if (typeof window !== "undefined" && window.location.pathname !== "/" && window.location.pathname !== "/app") {
      // The phone app has its own sign-in screen.
      const inApp = window.location.pathname.startsWith("/app/") || /SpartacusApp/.test(navigator.userAgent);
      window.location.href = inApp ? "/app" : "/?expired=1";
    }
    throw new Error("Session expired");
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && typeof body.error === "string" && body.error) || `API ${path} failed: ${res.status}`);
  }
  return res;
}

// Separate from request() because a file upload must let the browser set
// its own multipart boundary in Content-Type — request() always forces
// application/json.
async function uploadFile(path: string, file: File): Promise<{ url: string }> {
  const token = getToken();
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    credentials: "include",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: form,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error((body && typeof body.error === "string" && body.error) || `Upload failed: ${res.status}`);
  }
  return res.json();
}

export interface ModuleState {
  enabled: boolean;
  config: Record<string, unknown> | null;
}

export interface DashboardActivityEntry {
  id: string;
  userId: string;
  username: string;
  method: string;
  path: string;
  createdAt: string;
}

export interface WelcomeConfig {
  guildId: string;
  channelId: string | null;
  leaveChannelId?: string | null;
  pingAboveEmbed?: boolean;
  welcomeText: string;
  goodbyeText: string;
  embedColor: string;
  embedEnabled: boolean;
  embedTitle: string | null;
  buttons: StickyButton[];
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
  goodbyeSavedEmbedId?: string | null;
  leaveEnabled?: boolean;
  waveLabel?: string | null;
  wavePost?: boolean;
  waveCount?: boolean;
  waveDm?: boolean;
  waveReact?: boolean;
}

export interface WelcomeGreetingRow {
  id: string;
  text: string;
  buttonLabel: string;
  enabled: boolean;
  sortOrder: number;
}

export interface AutomodConfig {
  bannedWordsEnabled: boolean;
  bannedWords: string[];
  repeatedTextEnabled: boolean;
  serverInvitesEnabled: boolean;
  externalLinksEnabled: boolean;
  excessiveCapsEnabled: boolean;
  excessiveEmojisEnabled: boolean;
  excessiveSpoilersEnabled: boolean;
  excessiveMentionsEnabled: boolean;
  immuneRoleIds: string[];
  zalgoEnabled: boolean;
  antiSpamEnabled: boolean;
}

export interface CustomCommand {
  id: string;
  trigger: string;
  response: string;
  embedEnabled: boolean;
  embedTitle: string | null;
  embedColor: string | null;
  buttons: StickyButton[];
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
}

export interface StreamSubscription {
  id: string;
  platform: "twitch" | "youtube" | "kick" | "tiktok" | "other";
  channelName: string;
  announceChannelId: string;
  isLive: boolean;
  displayName?: string | null;
  platformName?: string | null;
  discordUserId?: string | null;
  pingRoleId?: string | null;
  pingEnabled?: boolean;
  liveStartedAt?: string | null;
  lastTitle?: string | null;
  lastGame?: string | null;
  lastAvatar?: string | null;
  peakViewers?: number;
  lastError?: string | null;
  lastNotifiedAt?: string | null;
  alertOverrides?: Record<string, string> | null;
}
export interface StreamAlertSettingsRow {
  guildId?: string;
  defaultChannelId?: string | null;
  pingRoleId?: string | null;
  liveRoleId?: string | null;
  selfServeRoleId?: string | null;
  contentTemplate?: string | null;
  embedTitle?: string | null;
  embedDescription?: string | null;
  embedColor?: string | null;
  buttonLabel?: string | null;
  buttonEmoji?: string | null;
  embedExtra?: import("./embedExtra").EmbedExtra | null;
  showThumbnail?: boolean;
  showGame?: boolean;
  showViewers?: boolean;
  endedTitle?: string | null;
  endedDescription?: string | null;
  endedColor?: string | null;
  savedEmbedId?: string | null; // Use a saved embed instead of the alert designed in steps 2-4
  updateWhileLive?: boolean;
  endAction?: "EDIT" | "DELETE" | "KEEP";
  cooldownMinutes?: number;
}
export interface StreamExtrasConfigRow {
  guildId?: string;
  clipsEnabled: boolean;
  clipsChannelId?: string | null;
  clipsMinViews: number;
  clipsWeekly: boolean;
  clipsWeeklyDay: number;
  scheduleChannelId?: string | null;
  scheduleTimezone: string;
  scheduleCreateEvents: boolean;
  scheduleEmbedId?: string | null;
  scheduleWeekAhead?: boolean;
  scheduleWeeksAhead?: number; // 0 = this week only … 4 = a month out
  rewardsEnabled: boolean;
  rewardCoins: number;
  rewardXp: number;
  rewardIntervalMin: number;
  rewardDailyCoinCap: number;
}
export interface CommandListSettingsRow {
  channelId: string | null;
  staffChannelId: string | null; // staff commands go here (a staff-only channel); null = in the main list
  staffPosted: boolean;
  style: "EMBED" | "PLAIN";
  autoUpdate: boolean;
  includeStaff: boolean;
  includeCustom: boolean;
  onlyEnabled: boolean;
  posted: boolean;
  // Each category: turned off, or posted in its own channel (unset = the main channel).
  sections: Record<string, { on?: boolean; channelId?: string | null }>;
  sectionList?: Array<{ emoji: string; name: string; count?: number; staffCount?: number }>;
  pending?: boolean;
}
export interface StreamSlotRow {
  id: string;
  streamer: string;
  userId?: string | null;
  title?: string | null; // what they're playing
  link?: string | null;
  dayOfWeek: number;
  startMinutes: number;
  durationMin: number;
  repeat?: import("@spartacus/shared").ScheduleRepeat;
  startDate?: string | null;
  streamTitle?: string | null;
  message?: string | null;
  platforms?: import("@spartacus/shared").SlotPlatform[];
  streamerId?: string | null;
  skipDates?: string[];
}
// Stream Schedule module
export interface ScheduleStreamerRow {
  id: string;
  name: string;
  color: string;
  userId: string | null;
  socials: import("@spartacus/shared").StreamerSocial[];
  game: string | null;
  title: string | null;
  startMinutes: number;
  durationMin: number;
}
export interface ScheduleRecentRow {
  id: string;
  streamerId: string;
  game: string | null;
  title: string | null;
  startMinutes: number;
  durationMin: number;
  lastDate: string;
}
export interface StreamScheduleData {
  config: { scheduleChannelId: string | null; scheduleTimezone: string; scheduleCreateEvents: boolean; scheduleWeeksAhead: number; scheduleEmbedId: string | null; schedulePostStyle: "calendar" | "clean" | "classic";
    scheduleCalendar: boolean;
    scheduleCalendarLayout: import("@spartacus/shared").CalendarLayout;
    scheduleCalendarLook: import("@spartacus/shared").CalendarLook;
    scheduleDayPicker: import("@spartacus/shared").DayPicker;
    scheduleAddButton: boolean;
    scheduleCalendarPlace: import("@spartacus/shared").CalendarPlace;
    schedulePin: boolean;
    scheduleEventsMode: import("@spartacus/shared").ScheduleEventMode;
    scheduleLook: import("@spartacus/shared").ScheduleLook;
    pageUrl: string;
  };
  streamers: ScheduleStreamerRow[];
  slots: StreamSlotRow[];
  games: string[];
  recent: ScheduleRecentRow[];
  note?: string | null; // a problem from the last Discord update, if any
  goingLive: Array<{ platform: string; name: string; url: string; userId: string | null }>;
}
export type ScheduleStreamerInput = Omit<ScheduleStreamerRow, "id">;
export interface PlanStreamsInput {
  streamerId: string;
  dates: string[];
  startMinutes: number;
  durationMin: number;
  game: string | null;
  title: string | null;
  repeat: import("@spartacus/shared").ScheduleRepeat;
}
export interface StreamClipRow {
  id: string;
  title: string;
  url: string;
  creator?: string | null;
  streamer?: string | null;
  views: number;
  votes: number;
  clippedAt: string;
}
export interface StreamLinkRow {
  id: string;
  userId: string;
  name?: string | null;
  handle: string;
  verified: boolean;
  createdAt: string;
}
export interface StreamExtrasData {
  config: StreamExtrasConfigRow;
  slots: StreamSlotRow[];
  clips: StreamClipRow[];
  links: StreamLinkRow[];
  twitchStreamers: number;
  twitchKeys: boolean;
}
export interface StreamGrowthConfigRow {
  guildId?: string;
  countdownEnabled: boolean;
  countdownChannelId?: string | null;
  pingRoleId?: string | null;
  countdownHour: boolean;
  countdownSoon: boolean;
  raidChannelId?: string | null;
  friendAlerts: boolean;
  raidListOnEnd: boolean;
  boardChannelId?: string | null;
  recapEnabled: boolean;
  recapChannelId?: string | null;
  recapLinkedOnly: boolean;
  votwEnabled: boolean;
  votwChannelId?: string | null;
  votwRoleId?: string | null;
  votwDay: number;
  gameNightChannelId?: string | null;
  gameNightRoleId?: string | null;
  checklist: string[];
  clipSubmitChannelId?: string | null;
}
export interface StreamFriendRow {
  id: string;
  platform: string;
  handle: string;
  displayName?: string | null;
  isLive: boolean;
  lastTitle?: string | null;
  lastGame?: string | null;
  lastViewers?: number | null;
}
export interface StreamAccountRow {
  id: string;
  platform: "twitch" | "kick";
  login: string;
  displayName?: string | null;
  owner?: string | null;
  mine: boolean;
}
export interface StreamGrowthData {
  config: StreamGrowthConfigRow;
  friends: StreamFriendRow[];
  accounts: StreamAccountRow[];
  scheduledStreams: number;
  timezone: string;
  gameNights: Array<{ id: string; game: string; startAt: string; host: string; players: number; teamSize: number }>;
  topViewers: Array<{ userId: string; name: string | null; messages: number }>;
  keys: { twitch: boolean; kick: boolean };
  urls: { twitch: string; kick: string; kickWebhook: string };
  ranks: { createdAt: string | null; icons: boolean | null; levelingOn: boolean };
}
export interface RankSetupResult {
  created: string[];
  reused: string[];
  skippedLevels: string[];
  icons: boolean;
  promoted: number;
  error?: string;
}
export interface LiveCheckResult {
  live?: boolean;
  title?: string | null;
  game?: string | null;
  viewers?: number | null;
  name?: string | null;
  error?: string;
}

export type RsvpRole = "TANK" | "DPS" | "HEALER" | "ATTENDING" | "ABSENT";

export interface EventRow {
  id: string;
  title: string;
  description: string | null;
  channelId: string;
  startTime: string;
  status: string;
  reminderMinutesBefore: number;
  embedEnabled: boolean;
  embedColor: string | null;
  buttons: StickyButton[];
  enabledRoles: RsvpRole[];
  rsvpOptions?: RsvpOption[];
  signups: Array<{ userId: string; role: string; choice?: string | null }>;
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
  vcEnabled?: boolean;
  vcCategoryId?: string | null;
  vcChannelId?: string | null;
  vcCreatedAt?: string | null;
  vcClosedAt?: string | null;
}
export interface EventInput {
  title: string;
  description: string;
  channelId: string;
  startTime: string;
  reminderMinutesBefore: number;
  embedEnabled: boolean;
  embedColor: string;
  buttons: StickyButton[];
  enabledRoles: RsvpRole[];
  rsvpOptions: RsvpOption[];
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
  vcEnabled?: boolean;
  vcCategoryId?: string | null;
}

export interface EventTemplateRow {
  id: string;
  name: string;
  title: string;
  description: string | null;
  reminderMinutesBefore: number;
  embedEnabled: boolean;
  embedColor: string | null;
  buttons: StickyButton[];
  enabledRoles: RsvpRole[];
  embedExtra?: EmbedExtra;
}
export interface EventTemplateInput {
  name: string;
  title: string;
  description: string;
  reminderMinutesBefore: number;
  embedEnabled: boolean;
  embedColor: string;
  buttons: StickyButton[];
  enabledRoles: RsvpRole[];
  embedExtra?: EmbedExtra;
}

export interface EventSettingsRow {
  guildId: string;
  defaultChannelId: string | null;
  defaultReminder: number;
  mentionRoleId: string | null;
}

export interface ButtonPresetRow {
  id: string;
  name: string;
  buttons: StickyButton[];
}

export interface SavedEmbedRow {
  id: string;
  name: string;
  content: string | null;
  embedEnabled: boolean;
  embedTitle: string | null;
  embedDescription: string | null;
  embedColor: string | null;
  buttons: StickyButton[];
  embedExtra?: EmbedExtra;
}
export interface SavedEmbedInput {
  name: string;
  content: string;
  embedEnabled: boolean;
  embedTitle: string;
  embedDescription: string;
  embedColor: string;
  buttons: StickyButton[];
  embedExtra?: EmbedExtra;
}

export interface StatChannelRow {
  id: string;
  channelId: string;
  statType: "MEMBER_COUNT" | "BOOST_COUNT" | "CHANNEL_COUNT";
  format: string;
}

export interface StatusChannelRow {
  id: string;
  channelId: string;
}

export interface ActivityInsights {
  hours: number[]; // 24 totals, by UTC hour
  channels: Array<{ id: string; name: string | null; count: number }>;
  days: number;
  total: number;
}

export interface GrowthSnapshotRow {
  id: string;
  guildId: string;
  memberCount: number;
  messageCount: number;
  createdAt: string;
}

export interface AiConfigRow {
  guildId: string;
  chatChannelId: string | null;
  chatRequireMention: boolean; // in the AI channel: only answer @mentions
  chatSystemPrompt: string | null;
  moderationEnabled: boolean;
  chatLimit: number; // questions per member per window; 0 = no limit
  chatLimitWindow: number; // seconds
  chatStaffExempt: boolean;
  chatSlowmode: number; // seconds of Discord slowmode on chatChannelId
  chatModel: "smart" | "fast";
  chatWebSearch: boolean;
  chatMaxSearches: number;
  slowmodeError?: string | null;
}

// AI Usage (owner only). Money is in micro-dollars ($1 = 1,000,000).
export interface AiUsageSettingsRow {
  budgetCents: number;
  alert75: boolean;
  alert90: boolean;
  onEmpty: "keep" | "fast" | "pause";
  keepDays: number;
}
export interface AiUsageSummary {
  period: "today" | "7" | "month";
  settings: AiUsageSettingsRow;
  month: string;
  monthSpentMicros: number;
  real:
    | { configured: false }
    | { configured: true; ok: false; error: string }
    | { configured: true; ok: true; month: string; monthMicros: number; searchMicros: number; days: Array<{ day: string; micros: number }>; checkedAt: string };
  dayOfMonth: number;
  daysInMonth: number;
  totals: {
    spentMicros: number;
    asked: number;
    failed: number;
    searches: number;
    chatMicros: number;
    searchMicros: number;
    modChecks: number;
    modFlagged: number;
    modMicros: number;
  };
  chart: Array<{ day: string; asked: number; answerMicros: number; searchMicros: number; modMicros: number }>;
  byModel: Array<{ model: string; costMicros: number; count: number }>;
  topAskers: Array<{ userId: string | null; userName: string | null; costMicros: number; count: number }>;
  byServer: Array<{ guildId: string; name: string; costMicros: number }>;
}
export type AiUsageLogRow =
  | {
      kind: "chat";
      id: string;
      guildName: string;
      userName: string | null;
      channelName: string | null;
      question: string | null;
      model: string;
      searches: number;
      costMicros: number;
      fail: string | null;
      createdAt: string;
    }
  | { kind: "mod"; id: string; day: string; guildName: string; checks: number; flagged: number; inputTokens: number; outputTokens: number; costMicros: number };
export interface AiUsageEntry {
  id: string;
  guildName: string;
  userName: string | null;
  channelName: string | null;
  question: string | null;
  answer: string | null;
  sources: Array<{ url: string; title: string }> | null;
  model: string;
  searches: number;
  inputTokens: number;
  outputTokens: number;
  costMicros: number;
  fail: string | null;
  createdAt: string;
}

export interface ServerBackupRow {
  id: string;
  name: string;
  createdAt: string;
  roleCount: number;
  channelCount: number;
}

export interface CommandToggleRow {
  name: string;
  description: string;
  moduleKey: string | null;
  enabled: boolean;
  section?: { emoji: string; name: string };
  subs?: string[];
  staff?: boolean;
  minRoleId?: string | null;
  roleIds?: string[];
}

export type LfgMode = "plain" | "embed";

export interface LfgCategoryRow {
  id: string;
  name: string;
  channelId: string;
  roleId: string | null;
  message: string | null;
  sortOrder: number;
}
export interface LfgCategoryInput {
  name: string;
  roleId?: string | null;
  message?: string | null;
}

export interface LfgCommandRow {
  id: string;
  trigger: string;
  description: string;
  channelId: string;
  roleId: string | null;
  includeSender: boolean;
  enabled: boolean;
  mode: LfgMode;
  message: string | null;
  embedTitle: string | null;
  embedDescription: string | null;
  embedColor: string | null;
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
  errorMessage: string;
  wrongChannelMessage: string;
  categories: LfgCategoryRow[];
}
export interface LfgCommandInput {
  trigger: string;
  description?: string;
  channelId: string;
  roleId?: string | null;
  includeSender?: boolean;
  enabled?: boolean;
  mode?: LfgMode;
  message?: string | null;
  embedTitle?: string | null;
  embedDescription?: string | null;
  embedColor?: string | null;
  embedExtra?: EmbedExtra | null;
  savedEmbedId?: string | null;
  errorMessage?: string;
  wrongChannelMessage?: string;
}

// ---- Embed Creator ----
export interface EmbedCreatorField {
  name: string;
  value: string;
  inline?: boolean;
}
export interface EmbedCreatorEmbed {
  id: string;
  authorName?: string;
  authorIconUrl?: string;
  authorUrl?: string;
  title?: string;
  titleUrl?: string;
  description?: string;
  color?: string;
  thumbnailUrl?: string;
  imageUrl?: string;
  fields: EmbedCreatorField[];
  footerText?: string;
  footerIconUrl?: string;
  timestamp?: boolean;
}
export type EmbedActionType = "none" | "give_role" | "remove_role" | "toggle_role" | "add_currency" | "send_message" | "post_embed" | "self_role" | "send_embed_to_channel" | "open_form";
export interface EmbedActionConfig {
  type: EmbedActionType;
  roleId?: string;
  currencyAmount?: number;
  messageText?: string;
  embedPresetId?: string;
  ephemeral?: boolean;
  formTitle?: string;
  formQuestions?: string[];
  formChannelId?: string;
}
export type EmbedCreatorButtonItem =
  | { id: string; kind: "button"; label: string; style: "primary" | "secondary" | "success" | "danger"; action?: EmbedActionConfig; emoji?: string }
  | { id: string; kind: "link"; label: string; url: string; emoji?: string };
export interface EmbedSelectOption {
  id: string;
  label: string;
  value: string;
  action?: EmbedActionConfig;
}
export interface EmbedCreatorComponentRow {
  id: string;
  type: "buttons" | "string" | "user" | "role" | "user_role" | "channel" | null;
  placeholder?: string;
  items: EmbedCreatorButtonItem[];
  options?: EmbedSelectOption[]; // string select's configurable choices
  action?: EmbedActionConfig; // user/role/channel/user_role select's single action
  defaultValueId?: string; // pre-selects a role/channel/user in the picker
}
export interface EmbedCreatorState {
  content: string;
  deliveryMode: "bot" | "webhook";
  channelId: string;
  webhookUrl: string;
  profileName: string;
  profileAvatar: string;
  embeds: EmbedCreatorEmbed[];
  components: EmbedCreatorComponentRow[];
}
export interface EmojiReport {
  since: number | null;
  emojis: { id: string; name: string; url: string; animated: boolean; uses: number; lastUsed: number | null }[];
  stickers: { id: string; name: string; url: string; description: string }[];
}
export interface InviteRow {
  code: string;
  channelName: string | null;
  inviter: string | null;
  uses: number;
  maxUses: number;
  createdAt: string | null;
  expiresAt: string | null;
}
export interface OnboardingView {
  enabled: boolean;
  defaultChannelIds: string[];
  prompts: {
    id: string;
    title: string;
    singleSelect: boolean;
    required: boolean;
    inOnboarding: boolean;
    options: { id: string; title: string; description: string; emoji: string; roleIds: string[]; channelIds: string[] }[];
  }[];
}
export interface PollHistoryRow {
  id: string;
  kind: string;
  question: string;
  channelName: string | null;
  createdAt: string;
  closed: boolean;
  anonymous: boolean;
  voters: number;
  options: { label: string; votes: number }[];
  outcome: string | null;
}
export interface EmbedCreatorPresetRow {
  id: string;
  name: string;
  data: EmbedCreatorState;
  lastSentMode: "bot" | "webhook" | null;
  lastSentChannelId: string | null;
  lastSentWebhookUrl: string | null;
  lastSentMessageId: string | null;
  createdAt: string;
  // present on the save response: which live Discord messages were refreshed
  sync?: { updated: number; failed: number; places: string[]; failures?: string[] };
}
export interface EmbedCreatorSendInput {
  mode: "bot" | "webhook";
  channelId?: string;
  webhookUrl?: string;
  profileName?: string;
  profileAvatar?: string;
  content?: string;
  embeds: EmbedCreatorEmbed[];
  components: EmbedCreatorComponentRow[];
  presetId?: string;
}
export interface EmbedCreatorFetchResult {
  channelId: string;
  messageId: string;
  content: string;
  embeds: EmbedCreatorEmbed[];
}

export interface CustomSlashCommandRow extends Omit<import("@spartacus/shared").CommandDraft, "logChannelId"> {
  id: string;
  logChannelId: string | null;
  discordCommandId: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface CustomCommandRunRow {
  id: string;
  commandId: string | null;
  commandName: string;
  userId: string;
  userName: string;
  inputs: Record<string, string>;
  result: "OK" | "PARTIAL" | "FAILED" | "DENIED" | "CANCELED";
  details: string[];
  createdAt: string;
}

export interface SendMessageInput {
  channelId: string;
  content: string;
  embedEnabled: boolean;
  embedTitle: string;
  embedDescription: string;
  embedColor: string;
  buttons: StickyButton[];
  embedExtra?: EmbedExtra;
}

export interface LeaderboardRow {
  userId: string;
  xp: number;
  level: number;
  username: string | null;
  nickname: string | null;
  avatar?: string | null;
}

export interface DiscordChannelOption {
  id: string;
  name: string;
  categoryName: string | null;
}
export interface DiscordChannels {
  categories: Array<{ id: string; name: string }>;
  textChannels: DiscordChannelOption[];
  voiceChannels: DiscordChannelOption[];
}
export interface DiscordRoleOption {
  id: string;
  name: string;
  color: number;
}
export type LockdownView =
  | { locked: false }
  | { locked: true; by: string; reason: string; at: string; scope: "server" | "channels"; channelIds: string[]; channelCount: number; pausedInvites: boolean };

export interface DeletedThingRow {
  id: string;
  kind: string; // "role" | "channel"
  name: string;
  channelType: number | null;
  color: string | null;
  holders: number;
  deletedAt: string;
  restoredAt: string | null;
  restoredBy: string | null;
}

export interface MemberFileData {
  user: { id: string; username: string; displayName: string; avatar: string; bot: boolean; createdAt: string };
  inServer: boolean;
  banned: boolean;
  joinedAt: string | null;
  joinCount: number;
  invitedBy: string | null;
  inviteCode: string | null;
  timeoutUntil: string | null;
  inVoice: string | null;
  roles: { id: string; name: string; color: string | null }[];
  pastNames: string[];
  flags: string[];
  level: { level: number; xp: number; prestige: number } | null;
  voiceMinutes: number;
  counts: { tickets: number; openTickets: number; reportsOn: number; reportsBy: number; appeals: number; applications: number };
  cases: { id: string; number: number; action: string; reason: string | null; moderatorId: string; createdAt: string }[];
  notes: { id: string; text: string; authorId: string; createdAt: string }[];
  history: { id: string; kind: string; group: string; text: string; createdAt: string }[];
  names: Record<string, string>;
  channels: Record<string, string>;
  roleNames: Record<string, string>;
}
export interface RoleOrderRow {
  id: string;
  name: string;
  color: string;
  members: number;
  managed: boolean;
  movable: boolean;
}
export interface ForumTagView {
  id?: string;
  name: string;
  emoji: string | null;
  moderated: boolean;
}
export interface ForumView {
  id: string;
  name: string;
  manageable: boolean;
  tags: ForumTagView[];
  canDelete?: boolean;
  posts?: { id: string; name: string; pinned: boolean; byBot: boolean }[];
}
export interface ArchivedAnnouncement {
  id: string;
  channelId: string;
  channelName: string | null;
  messageId: string;
  authorName: string;
  content: string;
  embeds: { title: string | null; description: string | null; url: string | null; image: string | null }[];
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
}
export interface BotMessageEmbed {
  title: string;
  description: string;
  color: string;
  footer: string;
  image: string;
  url: string;
}
export interface BotMessageView {
  channelId: string;
  channelName: string;
  messageId: string;
  content: string;
  embed: BotMessageEmbed | null;
  moreEmbeds: number;
  copies: number;
}
export interface SoundboardSoundView {
  id: string;
  name: string;
  volume: number;
  emoji: string | null;
  url: string;
  by: string | null;
  available: boolean;
}
export interface ChannelToolsView {
  archived: { channelId: string; name: string; at: string; lastMessageAt: string }[];
  wouldArchive: { channelId: string; name: string; lastMessageAt: string }[];
  layoutSavedAt: string | null;
  layoutCount: number;
}
export interface ServerGuardSettings {
  staffChannelId: string | null;
  altAlerts: boolean;
  scamBlock: boolean;
  scamTimeoutMinutes: number;
  nameCleanup: boolean;
  nameFixSymbols: boolean;
  nameFixFancy: boolean;
  nameBlockedWords: string[];
  sharedBanGuildIds: string[];
  shareUnbans: boolean;
  staffBoardChannelId: string | null;
  inactiveExemptRoleIds: string[];
}

export interface ServerGuardView {
  settings: ServerGuardSettings;
  linkable: { id: string; name: string; icon: string | null; members: number | null }[];
  botMissing: boolean;
  tempBans: { id: string; userId: string; name: string; by: string; reason: string | null; until: string; dmInvite: boolean }[];
}

export interface InactiveView {
  members: { id: string; name: string; avatar: string; lastSeen: string | null; joinedAt: string | null }[];
  skipped: number;
  unknown: number;
  trackingSince: string | null;
  total: number;
}

export interface StaffBoardRow {
  userId: string;
  name: string;
  tickets: number;
  warns: number;
  cases: number;
  reports: number;
  apps: number;
  lastAction: string | null;
  lastSeen: string | null;
  quiet: boolean;
}
export interface DiscordMemberOption {
  id: string;
  username: string;
  nickname: string | null;
  avatar: string | null;
}

export interface LogHistoryEntry {
  id: string;
  group: string;
  kind: string;
  createdAt: string;
  text: string;
}

export interface LogHistoryPage {
  entries: LogHistoryEntry[];
  nextCursor: string | null;
  keptDays: number;
}

export interface LoggingConfig {
  guildId: string;
  logChannelId: string | null;

  // Moderation Events
  logMemberMuted: boolean;
  logMemberUnmuted: boolean;
  logModerationBan: boolean;
  logModerationUnban: boolean;

  // Message Events
  logEdits: boolean;
  logDeletes: boolean;
  logInvitePosted: boolean;

  // Member Events
  logNicknameChanged: boolean;
  logMemberBanned: boolean;
  logJoinsLeaves: boolean;
  logMemberUnbanned: boolean;
  logUserUpdated: boolean;

  // Role Events
  logRoleCreated: boolean;
  logRoleUpdated: boolean;
  logRoleDeleted: boolean;
  logMemberRolesChanged: boolean;

  // Voice Events
  logVoice: boolean;

  // Server Events
  logServerEdited: boolean;
  logEmojisUpdated: boolean;

  // Channel Events
  logChannelCreated: boolean;
  logChannelUpdated: boolean;
  logChannelDeleted: boolean;

  // From the audit log
  logKicks: boolean;
  logBulkDeletes: boolean;
  logPins: boolean;
  logThreads: boolean;
  logWebhooks: boolean;
  logIntegrations: boolean;
  logScheduledEvents: boolean;
  logAutoMod: boolean;
  logDashboardChanges: boolean;
  logGhostPings: boolean;
  logReviews: boolean;
  logMassMentions: boolean;
  logJoinFlags: boolean;
  logTimeoutEnds: boolean;
  logJoinInvite: boolean;
  logOnboarding: boolean;
  logServerProfiles: boolean;
  logVoiceTime: boolean;
  logSoundboard: boolean;
  logVoiceStatus: boolean;
  logPollVotes: boolean;
  logEventInterest: boolean;
  logThreadActivity: boolean;
  logAnnouncePublish: boolean;
  weeklyModReport: boolean;
  reportDay: number;
  reportHour: number;
  reportTimeZone: string;
  logCommands: boolean;
  logPolls: boolean;
  logReactions: boolean;
  logVoiceDetails: boolean;
  saveDeletedFiles: boolean;
  logChannels: Record<string, string>;

  // Ignored / Additional settings
  ignoredChannelIds: string[];
  ignoreBots: boolean;
  hideThumbnails: boolean;
}

export interface AntiRaidConfig {
  guildId: string;
  alertChannelId: string | null;
  joinRateLimit: number;
  joinRateWindowSec: number;
  minAccountAgeDays: number;
  autoLockdown: boolean;
}

export type NotifyMode = "PRIVATE" | "DM" | "NONE";

export interface ReactionRoleOption {
  id: string;
  emoji: string;
  roleId: string;
  extraRoleIds?: string[];
  channelIds?: string[];
  note?: string | null;
}
export interface DiscordEmojiOption {
  id: string;
  name: string;
  animated: boolean;
  token: string;
}
export interface MatchSetupInput {
  name: string;
  game: string;
  enabled: boolean;
  teamSize: number;
  balance: "BALANCED" | "CAPTAINS" | "RANDOM";
  captainRule: "TOP" | "RANDOM";
  team1Name: string;
  team2Name: string;
  useRanks: boolean;
  ranks: string[];
  scoreName: string;
  useMaps: boolean;
  mapWord: string;
  maps: string[];
  mapMethod: "VOTE" | "RANDOM" | "BANS";
  mapChoices: number;
  voteSeconds: number;
  skipRecent: number;
  checkIn: boolean;
  checkInSeconds: number;
  autoMove: boolean;
  reportBy: "BOTH" | "CAPTAIN" | "STAFF";
  lobbyVoiceId: string | null;
  voiceCategoryId: string | null;
  rewardsEnabled: boolean;
  joinMode: "ASSIGN" | "PICK";
  rosterView: "PUBLIC" | "HIDDEN";
  startMode: "MANUAL" | "SCHEDULED" | "FULL";
  startAt: string | null;
  useTimers: boolean;
  teamNaming: "SET" | "CAPTAIN";
  autoStartSeconds: number;
  reportMinutes: number;
  noReportAction: "CANCEL" | "ALERT";
  signupMinutes: number;
  winCoins: number;
  lossCoins: number;
  pingRoleId: string | null;
  staffRoleId: string | null;
  panelChannelId: string;
  resultsChannelId: string;
}

export type MatchPresetInput = Omit<MatchPresetRow, "id">;

export interface MatchPresetRow {
  id: string;
  game: string;
  teamSize: number;
  useRanks: boolean;
  ranks: string[];
  useMaps: boolean;
  maps: string[];
  mapWord: string;
  scoreName: string;
}

export interface MatchSetupRow extends MatchSetupInput {
  id: string;
  season: number;
  livePhase: string | null;
  liveNumber: number | null;
}

export interface MatchmakingConfigRow {
  panelParts: string[];
  boardChannelId: string | null;
  boardGames: string[];
  boardStyle: "COMBINED" | "SEPARATE";
  enabled: boolean;
  channelId: string | null;
  activityChannelId: string | null;
  lobbyVoiceId: string | null;
  duelCategoryId: string | null;
  teamCategoryId: string | null;
  createVoice: boolean;
  requireLobby: boolean;
  voiceSource: "LOBBY" | "ANY";
  voiceReturn: boolean;
  voicePrivate: boolean;
  voiceLimit: "TEAM" | "EXTRA" | "NONE";
  voiceExtra: number;
  voiceNumberPad: number;
  duelVoiceName: string;
  teamVoiceName: string;
  textRooms: boolean;
  textRoomName: string;
  textRoomView: "PLAYERS" | "ALL";
  roomCloseSeconds: number;
  texts: TextOverrides;
  gameTexts: Record<string, TextOverrides>;
  ranked: boolean;
  games: string[];
  challengeMinutes: number;
  queueMinutes: number;
  reportHours: number;
  staffRoleId: string | null;
}

export interface MatchRoomRow {
  id: string;
  game: string;
  aName: string;
  bName: string;
  status: string;
}

export interface MatchTeamRow {
  id: string;
  game: string;
  name: string;
  players: string[];
}

export interface MatchmakingOverview {
  config: MatchmakingConfigRow;
  rooms: MatchRoomRow[];
  teams: MatchTeamRow[];
  results: MatchResultRow[];
}

export interface MatchResultRow {
  id: string;
  number: number;
  map: string | null;
  winnerName: string;
  loserName: string;
  winnerScore: number;
  loserScore: number;
  voided: boolean;
  createdAt: string;
}

export interface ReactionRolePanelRow {
  id: string;
  channelId: string;
  messageId: string | null;
  title: string | null;
  description: string | null;
  embedEnabled: boolean;
  embedColor: string | null;
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
  notifyMode?: NotifyMode;
  options: ReactionRoleOption[];
}
export interface ReactionRolePanelInput {
  channelId: string;
  title?: string;
  description?: string;
  embedEnabled?: boolean;
  embedColor?: string;
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
  notifyMode?: NotifyMode;
  options: Array<{ emoji: string; roleIds: string[]; channelIds: string[] }>;
}

export interface JoinRoleRow {
  id: string;
  roleId: string;
}

// The picture picker: each list is { name, url } with a link Discord can show.
export interface PictureLibrary {
  server: Array<{ name: string; url: string }>;
  uploads: Array<{ name: string; url: string }>;
  used: Array<{ name: string; url: string }>;
  emojis: Array<{ name: string; url: string }>;
  stickers: Array<{ name: string; url: string }>;
}
export interface StickyButton {
  label: string;
  url: string;
}
export interface StickyMessageRow {
  id: string;
  channelId: string;
  label?: string | null;
  content: string;
  embedEnabled: boolean;
  embedTitle: string | null;
  embedDescription: string | null;
  embedColor: string | null;
  buttons: StickyButton[];
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
  repostAfter?: number;
  stopAt?: string | null;
}
export interface StickyMessageInput {
  label?: string | null;
  // Messages to wait for before reposting (1 = every message).
  repostAfter?: number;
  // When the sticky stops and is removed (UTC ISO); null = never.
  stopAt?: string | null;
  content: string;
  embedEnabled: boolean;
  embedTitle: string | null;
  embedDescription: string | null;
  embedColor: string | null;
  buttons: StickyButton[];
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
}

export interface StarboardConfig {
  guildId: string;
  channelId: string | null;
  threshold: number;
}

export interface TempChannelLobbyRow {
  id: string;
  name: string;
  lobbyChannelId: string;
  categoryId: string | null;
  squadPlacement: "UNDER_LOBBY" | "TOP" | "BOTTOM" | "AFTER";
  placeAfterChannelId: string | null;
  nameFormat: string;
  userLimit: number;
  bitrate: number;
  deleteAfterEmptySec: number;
  pairTextChannel: boolean;
  hideTextFromNonMembers: boolean;
  joinToCreate: boolean;
  gamePicker: boolean;
  gameCategories: boolean;
  panelChannelId: string | null;
  panelMessageId: string | null;
  panelTitle: string;
  panelText: string;
  panelColor: number;
  controlsWhere: "VOICE" | "THREAD";
  controlsChannelId: string | null;
  guideButton: boolean;
  panelGuide: string | null;
  panelEmbedId?: string | null;
  guideEmbedId?: string | null;
  gameChoices: TempGameChoice[];
}

export type RolePanelLayout = "BUTTONS" | "DROPDOWN";

export interface RolePanelOption {
  roleId?: string; // legacy single-role shape
  roleIds?: string[];
  channelIds?: string[];
  label: string;
  emoji?: string;
  note?: string;
}

export interface RolePanelRow {
  id: string;
  name: string;
  channelId: string;
  description: string | null;
  layout: RolePanelLayout;
  options: RolePanelOption[];
  messageId: string | null;
  embedEnabled: boolean;
  embedColor: string | null;
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
  notifyMode?: NotifyMode;
}

export interface AnnouncementRow {
  id: string;
  channelId: string;
  content: string | null;
  embedEnabled: boolean;
  embedTitle: string | null;
  embedDescription: string | null;
  embedColor: string | null;
  buttons: StickyButton[];
  scheduledFor: string | null;
  sentAt: string | null;
  messageId: string | null;
  createdAt: string;
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
  creatorData?: Pick<EmbedCreatorState, "content" | "embeds" | "components"> | null;
}
// Squad Sign-ups (Events page).
export interface SquadInput {
  channelId: string;
  creatorData: Pick<EmbedCreatorState, "content" | "embeds" | "components">;
  savedEmbedId: string | null;
  rsvpOptions: RsvpOption[];
  maxSignups: number | null;
  startsAt: string | null;
  vcEnabled: boolean;
  vcCategoryId: string | null;
}
export interface SquadRow extends SquadInput {
  id: string;
  messageId: string | null;
  vcChannelId: string | null;
  vcCreatedAt: string | null;
  vcClosedAt: string | null;
  createdAt: string;
  signups: Array<{ userId: string; choice: string }>;
}
// What the Embed Creator-style composer saves.
export interface AnnouncementComposeInput {
  channelId: string;
  creatorData: Pick<EmbedCreatorState, "content" | "embeds" | "components">;
  savedEmbedId: string | null;
  scheduledFor: string | null;
}
export interface AnnouncementInput {
  channelId: string;
  content: string;
  embedEnabled: boolean;
  embedTitle: string;
  embedDescription: string;
  embedColor: string;
  buttons: StickyButton[];
  scheduledFor: string | null;
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
}

export interface AutoPurgeConfigRow {
  id: string;
  channelId: string;
  intervalSeconds: number;
  ignorePinned: boolean;
  ignoreImages: boolean;
  ignoreLinks: boolean;
  protectedEmojis: string[];
  lastRunAt: string | null;
}

export interface SlowModeChannelRow {
  id: string;
  name: string;
  rateLimitPerUser: number;
}

export interface BirthdayConfigRow {
  guildId: string;
  channelId: string | null;
  embedTitle: string | null;
  embedMessage: string | null;
  embedColor: string | null;
  pingRoleId: string | null;
  useButton: boolean;
  buttonChannelId: string | null;
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
}

// ---- Quote of the Day / Question of the Day ----
export type DailyPostFeedKind = "QUOTE" | "QUESTION";
export type DailyPostCreatorData = Pick<EmbedCreatorState, "content" | "embeds" | "components">;
export interface DailyPostConfigRow {
  guildId: string;
  kind: DailyPostFeedKind;
  enabled: boolean;
  channelId: string | null;
  pingRoleId: string | null;
  postTime: string; // HH:MM on a clock in timeZone
  timeZone: string;
  days: number[]; // 0 = Sunday .. 6 = Saturday
  order: "RANDOM" | "IN_ORDER";
  useBuiltIn: boolean;
  useInternet: boolean;
  createThread: boolean;
  creatorData: DailyPostCreatorData | null;
  savedEmbedId: string | null;
  lastPostedOn: string | null;
  postCount: number;
}
export interface DailyPostEntryRow {
  id: string;
  text: string;
  author: string | null;
  usedAt: string | null;
  createdAt: string;
}
export interface DailyPostFeed {
  config: DailyPostConfigRow;
  entries: DailyPostEntryRow[];
  builtInCount: number;
}

export interface BirthdayRow {
  id: string;
  userId: string;
  month: number;
  day: number;
}

export type ApplicationPanelLayout = "BUTTONS" | "DROPDOWN";

// Applications › Join links: an invite for one application type.
export interface ApplicationJoinLinkRow {
  id: string;
  typeId: string;
  code: string;
  url: string;
  channelId: string;
  label: string;
  roleIds: string[];
  sendApp: boolean;
  uses: number;
  createdAt: string;
}

export interface ApplicationPanelRow {
  id: string;
  name: string;
  channelId: string;
  description: string | null;
  layout: ApplicationPanelLayout;
  typeIds: string[];
  messageId: string | null;
  paused: boolean;
  closedTypeIds: string[];
  savedEmbedId: string | null;
}

export type ApplicationQuestion = import("@spartacus/shared").AppQuestion;

export interface ApplicationCustomResponse {
  label: string;
  message: string;
}

export interface ApplicationTypeRow {
  id: string;
  name: string;
  emoji: string | null;
  description: string | null;
  reviewChannelId: string | null;
  staffRoleIds: string[];
  questions: ApplicationQuestion[];
  introMessage: string | null;
  submittedMessage: string | null;
  acceptMessage: string | null;
  denyMessage: string | null;
  customResponses: ApplicationCustomResponse[];
  enabled: boolean;
  flow: import("@spartacus/shared").AppFlow | null;
  acceptRoleIds: string[];
  removeRoleIds: string[];
  /** Offered in /apply's application list. */
  slashCommand?: boolean;
  /** The review step after Accept / Deny. */
  review?: import("@spartacus/shared").AppReviewSetup | null;
  /** Who can accept / deny, trial calls and reasons. */
  decide?: import("@spartacus/shared").AppDecide | null;
}
export type TrialCallRow = import("@spartacus/shared").AppCall & {
  applicationId: string;
  applicant: string;
  type: string;
  final: "accept" | "deny" | null;
  finalBy: string | null;
  finalReason: string | null;
};

/** A copy of the DM Spartacus sent, shown after "Send to DMs". */
export interface ApplicationDmPreview {
  content: string;
  embeds: Array<{ color: number | null; author: string | null; title: string | null; description: string | null; footer: string | null }>;
  buttons: Array<{ label: string; style: number }>;
}

export interface ApplicationProgress {
  open: Array<{ id: string; userId: string; name: string; type: string; direct: boolean; answered: number; total: number; started: boolean; sentAt: string }>;
  finished: Array<{ id: string; userId: string; name: string; type: string; status: ApplicationStatus; direct: boolean; at: string }>;
}

export type ApplicationStatus ="PENDING" | "ACCEPTED" | "DENIED";

export interface ApplicationRow {
  id: string;
  panelId: string;
  typeId: string | null;
  userId: string;
  answers: Array<{ label: string; answer: string }>;
  status: ApplicationStatus;
  reviewedBy: string | null;
  createdAt: string;
}

export interface ApplicationCounts {
  pending: number;
  accepted: number;
  denied: number;
}

export interface ApplicationSettingsRow {
  guildId: string;
  logChannelId: string | null;
  supportRoleIds: string[];
}

export type SupportQuestionMode = "TEXT" | "CHOICE";

export interface SupportQuestionRow {
  id: string;
  flowId: string;
  prompt: string;
  mode: SupportQuestionMode;
  choices: string[];
  sortOrder: number;
}

export interface SupportFlowRow {
  id: string;
  guildId: string;
  label: string;
  color: string | null;
  categoryId: string | null;
  roleId: string | null;
  enabled: boolean;
  sortOrder: number;
  questions: SupportQuestionRow[];
}

export type SupportTicketStatus = "DRAFT" | "OPEN" | "CLAIMED" | "CLOSED";

export interface SupportTranscriptEntry {
  from: "member" | "staff" | "system";
  authorTag: string;
  content: string;
  at: string;
}

export interface SupportTicketRow {
  id: string;
  flowId: string;
  userId: string;
  channelId: string | null;
  answers: Array<{ prompt: string; answer: string }>;
  transcript: SupportTranscriptEntry[];
  status: SupportTicketStatus;
  claimedById: string | null;
  createdAt: string;
  closedAt: string | null;
  flow?: { label: string };
}

export interface SupportSettingsRow {
  guildId: string;
  introMessage: string | null;
  noFlowsMessage: string | null;
  alreadyOpenMessage: string | null;
  ticketOpenedMessage: string | null;
  ticketClaimedMessage: string | null;
  ticketClosedMessage: string | null;
  introEmbedId?: string | null;
}

export type TicketPanelLayout = "BUTTONS" | "DROPDOWN";

export interface TicketPanelRow {
  id: string;
  name: string;
  channelId: string;
  layout: TicketPanelLayout;
  typeIds: string[];
  description: string | null;
  paused: boolean;
  messageId: string | null;
  categoryId: string | null;
  buttonLabel: string;
  supportRoleId: string | null;
  savedEmbedId: string | null;
}

export interface TicketModalField {
  label: string;
  placeholder?: string;
  required?: boolean;
  style?: "SHORT" | "PARAGRAPH";
}

export type TicketCloseBehavior = "DELETE_AND_DM" | "POST_ONLY";

export interface TicketTypeRow {
  id: string;
  name: string;
  emoji: string | null;
  description: string | null;
  categoryId: string | null;
  staffRoleIds: string[];
  openMessage: string | null;
  savedEmbedId?: string | null;
  modalFields: TicketModalField[];
  autoCloseHours: number | null;
  slaMinutes: number | null;
  enabled: boolean;
  transcriptChannelId: string | null;
  closeBehavior: TicketCloseBehavior | null;
}

export type TicketStatus = "OPEN" | "CLAIMED" | "CLOSED";

export interface TicketRow {
  id: string;
  panelId: string;
  typeId: string | null;
  ticketNumber: number;
  channelId: string;
  userId: string;
  status: TicketStatus;
  claimedById: string | null;
  priority: string | null;
  tags: string[];
  closeReason: string | null;
  transcriptUrl: string | null;
  feedbackRating: number | null;
  createdAt: string;
  closedAt: string | null;
}

export interface TicketCounts {
  open: number;
  claimed: number;
  closed: number;
  archived: number;
}

export interface TicketTagRow {
  id: string;
  name: string;
  color: string;
}

export interface TicketCannedResponseRow {
  id: string;
  title: string;
  content: string;
}

export interface TicketKnowledgeBaseRow {
  id: string;
  name: string;
  content: string;
}

export interface TicketSettingsRow {
  guildId: string;
  logChannelId: string | null;
  transcriptChannelId: string | null;
  closeBehavior: TicketCloseBehavior;
  channelNameFormat: string;
  ticketCap: number;
  requireCloseReason: boolean;
  supportRoleIds: string[];
  blacklistUserIds: string[];
  blacklistRoleIds: string[];
}

export interface TicketAnalytics {
  opened: number;
  closed: number;
  currentlyOpen: number;
  avgFirstResponseMs: number | null;
  avgResolutionMs: number | null;
  byType: Array<{ typeId: string; name: string; count: number }>;
  staffLeaderboard: Array<{ userId: string; count: number }>;
  avgFeedback: number | null;
  feedbackCount: number;
}

export interface GiveawayRow {
  id: string;
  channelId: string;
  prize: string;
  description: string | null;
  embedColor: string | null;
  imageUrl: string | null;
  buttons: StickyButton[];
  winnerCount: number;
  endsAt: string;
  ended: boolean;
  entries: Array<{ userId: string }>;
  embedExtra?: EmbedExtra;
  savedEmbedId?: string | null;
}
export interface GiveawayInput {
  channelId: string;
  prize: string;
  description?: string;
  embedColor?: string;
  imageUrl?: string;
  embedExtra?: EmbedExtra;
  buttons?: StickyButton[];
  winnerCount: number;
  endsAt: string;
  savedEmbedId?: string | null;
}

export type PollDurationMode = "TIMER" | "MANUAL";
export type PollResultsStyle = "BARS" | "SIMPLE";
export type PollBarStyle = "CLASSIC" | "SOLID";

export interface PollRow {
  id: string;
  channelId: string;
  messageId: string | null;
  question: string;
  options: string[];
  emojis: string[];
  allowMultiselect: boolean;
  color: string | null;
  barColor: string | null;
  barColorSecondary: string | null;
  resultsStyle: PollResultsStyle;
  barStyle: PollBarStyle;
  isPrivate: boolean;
  durationMode: PollDurationMode;
  endsAt: string | null;
  closed: boolean;
  closedAt: string | null;
  allowWriteIn: boolean;
  allowLockIn: boolean;
  createdAt: string;
  votes: Array<{ userId: string; emoji: string }>;
  writeIns: Array<{ id: string; userId: string; text: string; createdAt: string }>;
  submissions: Array<{ userId: string; submittedAt: string }>;
}

export interface PollInput {
  channelId: string;
  question: string;
  options: string[];
  emojis: string[];
  allowMultiselect?: boolean;
  color?: string;
  barColor?: string;
  barColorSecondary?: string;
  resultsStyle?: PollResultsStyle;
  barStyle?: PollBarStyle;
  isPrivate?: boolean;
  durationMode: PollDurationMode;
  hours?: number;
  minutes?: number;
  allowWriteIn?: boolean;
  allowLockIn?: boolean;
}

export interface EconomyMultiplier {
  channelId?: string;
  roleId?: string;
  multiplier: number;
}

export interface EconomyConfig {
  guildId: string;
  currencyName: string;
  currencyIcon: string;
  embedColor: string;
  maxBalance: number;
  earnOnMessages: boolean;
  messageEarnMin: number;
  messageEarnMax: number;
  messageCooldownSec: number;
  minMessageLength: number;
  dailyEnabled: boolean;
  dailyAmount: number;
  streakBonusPerDay: number;
  streakCapDays: number;
  transfersEnabled: boolean;
  transferMinAmount: number;
  transferTaxPercent: number;
  channelMultipliers: EconomyMultiplier[];
  roleMultipliers: EconomyMultiplier[];
  maxBet: number;
}
export interface EconomyBalanceRow {
  userId: string;
  balance: number;
  totalEarned: number;
  totalSpent: number;
}
export interface EconomyAnalytics {
  totalHeld: number;
  activeMembers: number;
  earned: number;
  removed: number;
  concentration: { top5: number; top10: number; top50: number };
  topEarners: Array<{ userId: string; totalEarned: number; balance: number }>;
}
export interface VerificationConfig {
  guildId: string;
  verifiedRoleId: string | null;
  minAccountAgeDays: number;
  panelChannelId: string | null;
  panelMessageId?: string | null;
  savedEmbedId: string | null;
  defaultEmbedTitle?: string | null;
  defaultEmbedDescription?: string | null;
  embedColor?: string | null;
  buttonLabel?: string | null;
  buttonEmoji?: string | null;
  method?: "BUTTON" | "CAPTCHA";
  requireAvatar?: boolean;
  accountTooNewMessage?: string | null;
  noAvatarMessage?: string | null;
  maxFailures?: number;
  failAction?: "NONE" | "KICK";
  unverifiedRoleId?: string | null;
  giveUnverifiedOnJoin?: boolean;
  logChannelId?: string | null;
  dmConfirmEnabled?: boolean;
  dmConfirmMessage?: string | null;
  reminderEnabled?: boolean;
  reminderDelayHours?: number;
  reminderMessage?: string | null;
  kickEnabled?: boolean;
  kickAfterHours?: number;
  kickMessage?: string | null;
  verifiedReply?: string | null;
  alreadyVerifiedReply?: string | null;
  noRoleReply?: string | null;
  captchaPrompt?: string | null;
  captchaWrongReply?: string | null;
  pendingCount?: number;
}
export interface VerificationLogRow {
  id: string;
  userId: string;
  username: string;
  result: "VERIFIED" | "FAILED" | "TOO_NEW" | "NO_AVATAR" | "KICKED";
  detail: string | null;
  createdAt: string;
}
export interface AntiNukeConfig {
  guildId: string;
  alertChannelId: string | null;
  maxBansPerMinute: number;
  maxChannelDeletesPerMinute: number;
  stripRolesOnTrigger: boolean;
}
export interface HoneypotConfig {
  guildId: string;
  channelId: string | null;
  action: "BAN" | "SOFTBAN" | "KICK" | "TIMEOUT";
  timeoutMinutes: number;
  deleteMessage: boolean;
  messageEnabled: boolean;
  messageId?: string | null;
  creatorData: DailyPostCreatorData | null;
  savedEmbedId: string | null;
  showCounter: boolean;
  counterScope: "SERVER" | "WEEK" | "GLOBAL";
  showStatsButton: boolean;
  // only on the save response: why the channel's message couldn't be posted
  messageError?: string | null;
}
export interface HoneypotStatsRow {
  server: number;
  week: number;
  global: number;
  servers: number;
  recent: Array<{ id: string; userId: string; action: string; createdAt: string }>;
  byAction: Record<string, number>;
}
export interface LevelRoleRow {
  id: string;
  level: number;
  roleId: string;
}
export interface ChannelLockRow {
  id: string;
  channelId: string;
  allowImages: boolean;
  allowLinks: boolean;
  allowFiles: boolean;
  allowMessages: boolean;
  slashCommandsOnly: boolean;
  allowedCommands: string[];
  requiredPrefixes: string[];
  bannedWords: string[];
  textRule?: import("@spartacus/shared").LockTextRule | null;
  imageRule?: import("@spartacus/shared").LockImageRule | null;
  imageSources?: Record<string, string> | null;
  noticeSeconds?: number;
  useAutomod?: boolean;
  automodNote?: string;
  allowedUserIds: string[];
  allowedRoleIds: string[];
  notifyEnabled: boolean;
  notifyContent: string | null;
  savedEmbedId?: string | null;
  automodError?: string | null;
  automodRuleId?: string | null;
}
export interface ChannelLockInput {
  allowImages: boolean;
  allowLinks: boolean;
  allowFiles: boolean;
  allowMessages: boolean;
  slashCommandsOnly: boolean;
  allowedCommands: string[];
  requiredPrefixes: string[];
  bannedWords: string[];
  textRule?: import("@spartacus/shared").LockTextRule | null;
  imageRule?: import("@spartacus/shared").LockImageRule | null;
  imageSources?: Record<string, string> | null;
  noticeSeconds?: number;
  useAutomod?: boolean;
  automodNote?: string;
  allowedUserIds: string[];
  allowedRoleIds: string[];
  notifyEnabled: boolean;
  notifyContent: string | null;
  savedEmbedId?: string | null;
}

export function buildBotInviteUrl(clientId: string, guildId?: string) {
  const params = new URLSearchParams({
    client_id: clientId,
    scope: "bot applications.commands",
    permissions: "8", // Administrator — simplest option given how many modules touch roles/channels/messages
  });
  if (guildId) params.set("guild_id", guildId);
  return `https://discord.com/oauth2/authorize?${params.toString()}`;
}

export interface BotConfigRow {
  id: string;
  clientId: string | null;
  username: string | null;
  avatarUrl: string | null;
  description: string | null;
  statusType: "online" | "idle" | "dnd" | "invisible";
  activityType: "PLAYING" | "WATCHING" | "LISTENING" | "COMPETING" | "CUSTOM";
  activityText: string | null;
  manualStatusOverride: "ONLINE" | "OFFLINE" | "MAINTENANCE" | null;
  manualStatusMessage: string | null;
  supportServerPickerMessage: string | null;
}
export interface BotConfigInput {
  username?: string;
  avatarDataUri?: string;
  description?: string;
  statusType?: string;
  activityType?: string;
  activityText?: string;
  manualStatusOverride?: "ONLINE" | "OFFLINE" | "MAINTENANCE" | null;
  manualStatusMessage?: string | null;
  supportServerPickerMessage?: string | null;
}

export interface BotStatusRow {
  online: boolean;
  updating: boolean;
  manual: boolean;
  message: string | null;
  lastHeartbeatAt: string | null;
  lastError: { message: string; source: string; createdAt: string } | null;
  dashboardDeployingSince?: string | null; // set while a new dashboard version is building on Vercel
}

export interface AlertSettingsRow {
  errorChannelId: string | null;
  errorPingRoleId: string | null;
  errorPingUserId: string | null;
  deployChannelId: string | null;
  uptimeChannelId: string | null;
  botUpdatesChannelId: string | null;
}

export interface WarnEscalationSettingsRow {
  warnThreshold: number;
  warnWindowDays: number;
  action: "TIMEOUT" | "KICK" | "BAN";
  timeoutMinutes: number;
  scaleDuration: boolean;
}

export interface PrestigeSettingsRow {
  maxLevel: number;
  roleId: string | null;
}

export interface BumpReminderSettingsRow {
  channelId: string | null;
  mentionRoleId: string | null;
  nextReminderAt: string | null;
  lastBumpAt?: string | null;
  lastBumpedById?: string | null;
  missedAlertEnabled?: boolean;
  missedAfterMin?: number;
  missedAlerts?: number;
  bumpCount?: number;
  bumpMessages?: import("@spartacus/shared").BumpMessages;
  dmUsers?: Array<{ id: string; name: string }>;
  removeDmUserId?: string;
}

export interface RulesGateSettingsRow {
  channelId: string | null;
  roleId: string | null;
  savedEmbedId: string | null;
  roleToRemoveId: string | null;
  logChannelId: string | null;
  dmConfirmEnabled: boolean;
  dmConfirmMessage: string | null;
  agreeReplyMessage: string | null;
  alreadyAgreedMessage: string | null;
  noRoleConfiguredMessage: string | null;
  rulesVersion: number;
  minAccountAgeDays: number | null;
  accountTooNewMessage: string | null;
  declineEnabled: boolean;
  declineAction: "NONE" | "KICK" | "CHANNEL";
  declineChannelId: string | null;
  declineReplyMessage: string | null;
  reminderEnabled: boolean;
  reminderDelayHours: number;
  reminderMessage: string | null;
  reminderRepeatEnabled: boolean;
  reminderRepeatWeekday: number | null;
  reminderRepeatHour: number | null;
  defaultEmbedTitle: string | null;
  defaultEmbedDescription: string | null;
}

export interface RulesGateAgreementRow {
  id: string;
  userId: string;
  username: string;
  roleId: string | null;
  agreedAt: string;
  version: number;
  sectionId: string | null;
}

export interface RulesGateSectionRow {
  id: string;
  label: string;
  roleId: string;
  sortOrder: number;
}

export interface SuggestionAnalyticsSettingsRow {
  channelId: string | null;
}

export interface ConfessionSettingsRow {
  channelId: string | null;
  nextNumber: number;
}

export interface MilestoneSettingsRow {
  channelId: string | null;
}

// Streaming › Socials Overlay: the lower third with your platform names.
export type SocialsPlatformId = "twitch" | "kick" | "youtube" | "tiktok" | "x" | "discord" | "instagram";
export interface SocialsOverlaySettings {
  // on = shown on stream, post = in the Discord post
  // url = your own link; empty means it's built from the name
  platforms: Array<{ id: SocialsPlatformId; on: boolean; post: boolean; name: string; url?: string }>;
  style: "sticker" | "gold";
  pos: "left" | "center" | "right";
  size: number;
  hold: number;
  every: number;
  // Dragged on the preview, % of the canvas: x, y for wide, tx, ty for tall.
  // zt = its size on the tall link (0 = same as size).
  // cw x ch = the wide link's canvas, tw x th = the tall link's.
  // vs, vp, vh: the Tall link's own style, spot on screen and time up ("" / -1 = same as Wide).
  move?: { x: number; y: number; tx: number; ty: number; zt?: number; cw?: number; ch?: number; tw?: number; th?: number; vs?: string; vp?: string; vh?: number; von?: string[] | null };
  postChannelId: string | null;
  postStyle: "embed" | "plain";
  postTitle: string | null;
  postText: string | null;
  posted?: { channelId: string; messageId: string } | null;
  updatedAt?: string | null;
}

// Streaming › Money Counter: the TOTAL MONEY box for OBS.
export type MoneyCounterSettings = import("@spartacus/shared").MoneyCounter;
// Streaming › K/D Counter: KILLS / DEATHS for OBS.
export type KdCounterSettings = import("@spartacus/shared").KdCounter;
// Streaming › Overlays: Game, Win/Loss, Timer, Goal, Challenge, Discord, Latest.
export type OverlaySettings = import("@spartacus/shared").OverlayState;
// Streaming › Overlays › stream tools (Alerts, Chat box, Scenes, … Welcome).
export type ToolRowData = import("@spartacus/shared").ToolRow;

export interface AppealSettingsRow {
  appealChannelId: string | null;
}

export interface AppealRow {
  id: string;
  guildId: string;
  userId: string;
  caseId: string | null;
  reason: string;
  status: "PENDING" | "APPROVED" | "DENIED";
  messageId: string | null;
  resolvedBy: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ReportSettingsRow {
  staffRoleId: string | null;
  categoryId: string | null;
  channelNameFormat: string;
  panelChannelId: string | null;
  savedEmbedId: string | null;
  dmCreateEnabled: boolean;
  dmCreateMessage: string | null;
  dmClaimEnabled: boolean;
  dmClaimMessage: string | null;
  dmCloseEnabled: boolean;
  dmCloseMessage: string | null;
}

export interface ModDigestSettingsRow {
  channelId: string | null;
  frequency: "DAILY" | "WEEKLY";
  dayOfWeek: number;
  hourUtc: number;
  staffRoleIds: string[];
  lastSentAt: string | null;
}

export interface WeeklyRecapSettingsRow {
  channelId: string | null;
}

export interface ErrorLogRow {
  id: string;
  guildId: string | null; // null: not tied to a server (only the bot's owner sees these)
  source: string; // bot | api | dashboard | setup
  message: string;
  stack: string | null;
  createdAt: string;
}

export interface CountingGameConfig {
  guildId: string;
  channelId: string | null;
  currentCount: number;
  resetOnMistake: boolean;
  highScore: number;
}

export interface VoiceActivityRow {
  id: string;
  userId: string;
  totalMinutes: number;
}

export interface AchievementRow {
  id: string;
  userId: string;
  type: string;
  channelId: string | null;
  awardedAt: string;
}

export interface LevelingSettingsRow {
  guildId: string;
  channelId: string | null;
  levelUpMessage: string;
  savedEmbedId?: string | null;
}

export interface ChangelogEntryRow {
  id: string;
  title: string;
  description: string;
  createdAt: string;
}

export interface AchievementSettingsRow {
  guildId: string;
  channelId: string | null;
}

export type CustomAchievementTrigger = "LEVEL" | "VOICE_HOURS" | "DAILY_STREAK";

export interface CustomAchievementRow {
  id: string;
  name: string;
  emoji: string;
  triggerType: CustomAchievementTrigger;
  threshold: number;
  createdAt: string;
}
export interface CustomAchievementInput {
  name: string;
  emoji?: string;
  triggerType: CustomAchievementTrigger;
  threshold: number;
}

export interface CurrentUser {
  id: string;
  username: string;
  avatar: string | null;
}

export type DashboardTheme = "studio" | "glass" | "daylight" | "steel" | "midnight" | "dusk" | "jackpot" | "clean" | "frost" | (string & {}); // plus the Forged themes (lib/themeScript FORGED)

export interface LiveStrip {
  memberCount: number | null;
  onlineCount: number | null;
  memberChange: number | null; // since about a day ago
  liveNow: Array<{ name: string; platform: string; friend: boolean }>;
}

export interface UserPrefs {
  theme: DashboardTheme;
  accent: string | null; // #rrggbb, or null for the theme's own
  compact: boolean;
  reduceMotion: boolean;
  displayName: string | null;
  glow?: "off" | "normal" | "strong"; // how much the Forged themes glow
  texture?: boolean; // brushed-metal texture on Forged themes
  paid?: boolean; // read-only: has a paid subscription, so paid themes can be picked
}

export interface AccessStatus {
  status: "owner" | "approved" | "pending" | "none";
  plan: "FREE" | "PAID" | null;
  message: string | null;
}

// ROB RUN Tool desktop app users (owner turns each one on or off).
export interface CcUserRow {
  plan?: "FREE" | "PAID";
  id: string;
  discordUserId: string;
  username: string;
  avatar: string | null;
  approved: boolean;
  requestedAt: string;
  approvedAt: string | null;
  lastSeenAt: string | null;
  appVersion: string | null;
  owner: boolean;
  totalMinutes?: number;
  totalScans?: number;
  note?: string | null;
  lastStats?: { at: string; readMs: number | null; openMs: number | null; ramMb: number; cpu: number; os: string | null; screen: string | null; scanOn: boolean; game: boolean } | null;
}
export interface CcHubUser extends CcUserRow {
  month: { minutes: number; scans: number; days: number; readMs: number | null; openMs: number | null; ramMb: number; cpu: number; errors: number } | null;
}
export interface CcHubDay { day: string; people: number; minutes: number; scans: number; readMs: number | null; openMs: number | null; errors: number; downloads: number }
export interface CcSharedItem { id: string; name: string; size: string; sell: number; cat: string; type: string; rarity: number; hash: string; png: string; createdAt: string; updatedAt: string }
export interface CcHubSettings {
  paused: boolean; pauseText: string | null; message: string | null; minVersion: string | null;
  announceOn: boolean; announceGuildId: string | null; announceChannelId: string | null; announcePingRoleId: string | null; suggestChannelId: string | null;
  whatsNew: string | null; lastNotes: string | null; lastAnnounced: string | null; lastAnnouncedAt: string | null; announceNow: boolean; announceError: string | null; announcePin: boolean; lastPostId: string | null; announcePostLink: string | null; announceNoReplies: boolean; announceReplyDm: boolean;
}
export interface CcHub {
  summary: { signedIn: number; approved: number; waiting: number; onlineNow: number; today: number; week: number; month: number; downloadsTotal: number; downloads30: number; minutes30: number; scans30: number; errors30: number };
  github: { exe: number; updatedAt: string | null; version: string | null } | null;
  latestVersion: string | null;
  versions: Record<string, number>;
  daily: CcHubDay[];
  users: CcHubUser[];
  events: Array<{ id: string; discordUserId: string; username: string; at: string; kind: string; text: string; version: string | null }>;
  settings: CcHubSettings;
}

export interface AccessRequestRow {
  id: string;
  discordUserId: string;
  username: string;
  message: string | null;
  requestedAt: string;
}

export interface DashboardAccessRow {
  id: string;
  discordUserId: string;
  username: string;
  plan: "FREE" | "PAID";
  grantedAt: string;
}

export interface AccessAuditEntryRow {
  id: string;
  discordUserId: string;
  username: string;
  action: "APPROVED" | "DENIED" | "GRANTED" | "REVOKED" | "PLAN_CHANGED" | "REVOKED_ALL";
  detail: string | null;
  createdAt: string;
}

export interface RoleManagerRole {
  id: string;
  name: string;
  color: string | null;
  managed: boolean;
  powerful: boolean;
  blocked: string | null; // why it can't be changed here, or null
}
export interface RoleManagerInfo {
  config: { staffRoleIds: string[]; logChannelId: string | null; hiddenRoleIds: string[] };
  roles: RoleManagerRole[];
  isOwner: boolean;
}
export interface GameStatsSettingsRow {
  enabled: boolean;
  approvePrison: boolean;
  approvalChannelId: string | null;
  proofKillThreshold: number;
}
export interface ProfileGameRow {
  id: string;
  name: string;
  type: import("@spartacus/shared").GameStatType;
  stats: import("@spartacus/shared").GameStatKey[];
}
export interface StatLogRow {
  id: string;
  userId: string;
  gameId: string;
  kind: import("@spartacus/shared").StatLogKind;
  data: unknown;
  imageUrl: string | null;
  status: import("@spartacus/shared").StatLogStatus;
  reviewedBy: string | null;
  createdAt: string;
  text: string;
}
export interface GameStatsView {
  settings: GameStatsSettingsRow;
  games: ProfileGameRow[];
  pending: StatLogRow[];
  players: Array<{ userId: string; entries: number; lastAt: string | null }>;
}

export interface RoleManagerMember {
  id: string;
  displayName: string;
  username: string;
  avatar: string;
  bot: boolean;
  joinedAt: string | null;
  roleIds: string[];
  timed?: Array<{ roleId: string; expiresAt: string }>;
}
export interface BulkRoleFilter {
  who: "everyone" | "has" | "missing";
  filterRoleId?: string | null;
  joinedWithinDays?: number | null;
  includeBots?: boolean;
  userIds?: string[] | null; // just these members (ticked), instead of the filters above
  minutes?: number | null; // give it for this long (a timed role)
}
export interface BulkRoleJobRow {
  filter?: BulkRoleFilter;
  id: string;
  roleId: string;
  action: "GIVE" | "TAKE";
  total: number;
  done: number;
  failed: number;
  status: "RUNNING" | "DONE" | "UNDOING" | "UNDONE" | "STOPPED";
  changedCount: number;
  byName: string;
  createdAt: string;
  finishedAt: string | null;
}
export interface TimedRoleRow {
  id: string;
  userId: string;
  displayName: string;
  roleId: string;
  expiresAt: string;
}
export interface RoleChangeRow {
  id: string;
  userId: string;
  username: string;
  roleId: string;
  roleName: string;
  action: "GIVE" | "TAKE" | "EXPIRED";
  source: "DASHBOARD" | "DISCORD" | "BULK" | "TIMER" | "UNDO";
  detail: string | null;
  byName: string | null;
  createdAt: string;
}

export interface ShopItemRow {
  id: string;
  emoji: string;
  name: string;
  description: string;
  price: number;
  type: import("@spartacus/shared").ShopItemType;
  roleId: string | null;
  durationDays: number | null;
  boostMult: number | null;
  boostMinutes: number | null;
  crateRarity: string | null;
  stock: number | null;
  enabled: boolean;
}
export interface TournamentEntryRow {
  id: string;
  teamId: string | null;
  name: string;
  captainId: string;
  players: string[];
  seed: number | null;
  checkedIn: boolean;
  out: boolean;
}
export interface TournamentRow extends Omit<import("@spartacus/shared").TournamentInput, "rules"> {
  id: string;
  status: import("@spartacus/shared").TournamentStatus;
  rules: string | null;
  messageId: string | null;
  checkInEndsAt: string | null;
  solo: string[];
  soloReady: string[];
  bracket: import("@spartacus/shared").TournamentBracket;
  championEntryId: string | null;
  runnerUpEntryId: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  entries: TournamentEntryRow[];
}
export interface TournamentsView {
  games: Array<{ game: string; teamSize: number }>;
  defaultChannelId: string | null;
  championRoleId: string | null;
  matchmakingReady: boolean;
  rooms: Array<{ id: string; threadId: string | null; status: string }>;
  names: Record<string, string>;
  tournaments: TournamentRow[];
}
export interface TimerRow extends Omit<import("@spartacus/shared").TimerInput, "endsAt" | "startsAt"> {
  id: string;
  messageId: string | null;
  startsAt: string | null;
  endsAt: string;
  status: "running" | "done" | "stopped";
  createdAt: string;
}
export interface TimersView {
  timers: TimerRow[];
}
// Posts & Stats › Multi-part Polls.
export interface MultiPollVoteRow {
  id: string;
  userId: string;
  name: string;
  answers: import("@spartacus/shared").MpAnswer[];
  at: string;
}
export interface MultiPollRow {
  id: string;
  channelId: string;
  messageId: string | null;
  title: string;
  intro: string;
  color: string;
  parts: import("@spartacus/shared").MpPart[];
  results: import("@spartacus/shared").MpResults;
  change: boolean;
  names: boolean;
  open: boolean;
  closesAt: string | null;
  createdAt: string;
  votes: MultiPollVoteRow[];
}
export interface MultiPollView {
  polls: MultiPollRow[];
  warning?: string;
  id?: string;
}

// Support › Reviews.
export interface ReviewPanelRow {
  id: string;
  kind: string;
  name: string;
  emoji: string;
  questions: import("@spartacus/shared").ReviewQuestion[];
  forumId: string | null;
  tagStars: boolean;
  anon: boolean;
  replies: boolean;
  once: boolean;
  staffLog: boolean;
  title: string;
  text: string;
  buttonLabel: string;
  color: string;
  channelId: string | null;
  messageId: string | null;
  count: number;
  average: number | null;
}
export type ReviewPanelInput = Omit<ReviewPanelRow, "id" | "messageId" | "count" | "average">;
export interface ReviewRow {
  id: string;
  userId: string;
  name: string;
  stars: number;
  answers: Array<{ label: string; answer: string }>;
  result: string | null;
  threadId: string | null;
  what: string;
  at: string;
}
export interface ReviewsView {
  panels: ReviewPanelRow[];
  latest: ReviewRow[];
}
type ReviewSaveResult = ReviewPanelRow & { result: { ok: boolean; message: string } };

// Posts & Stats › Questionnaires.
export interface QnAnswer {
  id: string;
  userId: string;
  name: string;
  texts: string[];
  edited: boolean;
  at: string;
}
export type QnRow = import("@spartacus/shared").QnInput & {
  id: string;
  open: boolean;
  messageId: string | null;
  createdAt: string;
  answers: QnAnswer[];
};
export interface QnView {
  questionnaires: QnRow[];
  warning?: string;
  id?: string;
}
// Posts & Stats › Write-in Polls.
export interface WipVote {
  id: string;
  userId: string;
  name: string;
  key: string;
  label: string;
  zone: string | null;
  at: string;
}
export type WipRow = import("@spartacus/shared").WipInput & {
  id: string;
  open: boolean;
  messageId: string | null;
  merges: Record<string, string>;
  createdAt: string;
  votes: WipVote[];
};
export interface WipView {
  polls: WipRow[];
  warning?: string;
  id?: string;
}
export type InfoPostRow = import("@spartacus/shared").InfoPostInput & {
  id: string;
  messageId: string | null;
  updatedAt: string;
};
export interface InfoPostsView {
  posts: InfoPostRow[];
  error?: string | null;
}

export interface GameIntelView {
  settings: import("@spartacus/shared").GameIntelSettings;
  posted: boolean; // the ROB RUN server board
  panels: Record<string, boolean>; // game id → panel posted
  panelError: string | null;
  players: number | null;
  heists: Array<{ name: string; slug: string }>;
}
export interface MemberToolsView {
  settings: import("@spartacus/shared").MemberToolsSettings;
  posted: boolean;
  panelError: string | null;
}
export interface StaffNoteRow {
  id: string;
  userId: string;
  authorId: string;
  text: string;
  createdAt: string;
}
export interface StaffToolsView {
  settings: import("@spartacus/shared").StaffToolsSettings;
  posted: boolean;
  panelError: string | null;
  noteCount: number;
  notes: StaffNoteRow[];
  names: Record<string, string>;
}
export interface RunStatsView {
  top: import("@spartacus/shared").RunCount[];
  names: Record<string, string>;
  alerts: number;
  snoozed: number;
}
export interface RaidAlertsView {
  settings: import("@spartacus/shared").RaidAlertSettings;
  panelId: string | null; // null = no panel saved yet
  panels: Array<{ id: string; name: string; posted: boolean }>;
  posted: boolean;
  panelError: string | null;
  recent: number;
}

export interface PlayingNowView {
  settings: import("@spartacus/shared").PlayingNowSettings;
  posted: boolean;
  panelError: string | null;
  active: Array<{ userId: string; name: string; mode: string; need: number; joined: number; note: string | null; endsAt: string }>;
}

export interface EconomyHubView {
  settings: import("@spartacus/shared").EconomyPlusSettings;
  panel: { channelId: string | null; posted?: boolean; title: string; text: string; embedId?: string | null; error?: string | null };
  items: ShopItemRow[];
  purchases: Array<{ id: string; userId: string; itemName: string; price: number; createdAt: string }>;
  levelRoles: Array<{ level: number; roleId: string }>;
}

export interface ProfileCardSettingsRow {
  stats: import("@spartacus/shared").ProfileStatKey[];
  allowBios: boolean;
  panelChannelId: string | null;
  panelPosted?: boolean;
  panelTitle: string;
  panelText: string;
  panelColor: string;
  panelPublic: boolean;
  panelError?: string | null;
}

export interface QuickLinksStatus {
  bot: "online" | "updating" | "offline";
  botMessage: string | null;
  lastHeartbeatAt: string | null;
  dashboardDeploying: boolean;
}
export interface QuickLinksResponse {
  groups: import("@spartacus/shared").QuickLinkGroup[];
  status: QuickLinksStatus | null;
}

export interface StreamDeckKeyRow {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt?: string | null;
  key?: string; // only right after it's made
}
export interface StreamDeckLogRow {
  id: string;
  action: string;
  ok: boolean;
  message: string;
  createdAt: string;
}

export interface ChatCommandsData {
  config: ChatCommandsConfig;
  state: ChatCommandsState;
  accounts: Array<{ id: string; platform: "twitch" | "kick"; login: string; displayName?: string | null; canChat: boolean }>;
  overlayOpened: boolean;
}
// ---- Invite Tracker ----
export type InviteSubKey = "me" | "user" | "leaderboard" | "link";
export interface InviteTrackerSettings {
  commandName: string;
  commandDesc: string;
  discordCommandId: string | null;
  subs: Record<InviteSubKey, boolean>;
  lockChannelId: string | null;
  linkChannelId: string | null;
  whoCanUse: "everyone" | "roles" | "staff";
  useRoleIds: string[];
  staffRoleIds: string[];
  leaderboardAccess: "everyone" | "staff";
  replyPrivate: boolean;
  cooldownSec: number;
  replyText: string;
  minAccountDays: number;
  countLeft: boolean;
  countRejoins: boolean;
  staffReview: boolean;
  logChannelId: string | null;
  announceChannelId: string | null;
}
export interface InviteGoalRow {
  id: string;
  name: string;
  count: number;
  stayDays: number;
  repeat: boolean;
  roleId: string | null;
  coins: number;
  entries: number;
  giveawayId: string | null;
  dm: boolean;
  enabled: boolean;
}
export interface InviteTallyRow {
  joins: number;
  counts: number;
  waiting: number;
  left: number;
  fake: number;
  rejoins: number;
}
export interface SocialFeedRow {
  id: string;
  platform: "youtube" | "tiktok";
  sourceId: string;
  name: string;
  avatar: string | null;
  channelId: string;
  message: string;
  pingRoleIds: string[];
  enabled: boolean;
  shorts: boolean;
  checkedAt: string | null;
  lastError: string | null;
  createdAt: string;
}
export interface SocialPostRow { id: string; feedId: string | null; site: string; link: string; title: string | null; channelId: string; messageId: string | null; postedBy: string | null; createdAt: string }
export interface SocialShareSettings { channelId: string | null; message: string; pingRoleIds: string[] }
export interface SocialPreview { site: string; link: string; title?: string | null; thumb?: string | null; author?: string | null; short?: boolean }
export interface NewPostsView { feeds: SocialFeedRow[]; share: SocialShareSettings; posts: SocialPostRow[]; tiktok: { ready: boolean; redirect: string } }
export type InviteWho = { name: string; avatar: string | null; inServer: boolean };
export interface InviteJoinsPage {
  total: number;
  found: number;
  more: boolean;
  stayDays: number;
  rows: Array<{ id: string; memberId: string; member: InviteWho; inviterId: string | null; inviter: InviteWho | null; code: string | null; joinedAt: string; leftAt: string | null; status: "counts" | "waiting" | "left" | "fake" | "rejoin"; countsAt: string | null }>;
}
export interface InviteTrackerData {
  on: boolean;
  commandNote: string | null;
  config: InviteTrackerSettings;
  goals: InviteGoalRow[];
  reached: Record<string, number>;
  stayDays: number;
  totals: InviteTallyRow;
  unknownJoins: number;
  leaderboard: Array<InviteTallyRow & { userId: string; next: { goalId: string; name: string; have: number; need: number } | null }>;
  joins: Array<{ id: string; memberId: string; memberName: string | null; inviterId: string | null; code: string | null; joinedAt: string; leftAt: string | null; status: "counts" | "waiting" | "left" | "fake" | "rejoin" }>;
  uses: Array<{ id: string; userId: string; sub: string; target: string | null; channelId: string | null; allowed: boolean; createdAt: string }>;
  rewards: Array<{ id: string; goalId: string; inviterId: string; round: number; status: string; entriesWaiting: number; createdAt: string }>;
  giveaways: Array<{ id: string; prize: string; endsAt: string; ended: boolean }>;
}
export const api = {
  getTournaments: (guildId: string) => request<TournamentsView>(`/guilds/${guildId}/tournaments`),
  createTournament: (guildId: string, t: import("@spartacus/shared").TournamentInput) => request<TournamentsView>(`/guilds/${guildId}/tournaments`, { method: "POST", body: JSON.stringify(t) }),
  updateTournament: (guildId: string, id: string, t: import("@spartacus/shared").TournamentInput) => request<TournamentsView>(`/guilds/${guildId}/tournaments/${id}`, { method: "PUT", body: JSON.stringify(t) }),
  tournamentAction: (guildId: string, id: string, action: "open" | "checkin" | "start" | "cancel" | "duplicate") => request<TournamentsView>(`/guilds/${guildId}/tournaments/${id}/${action}`, { method: "POST", body: "{}" }),
  setTournamentTieWinner: (guildId: string, id: string, round: number, index: number, side: "a" | "b") =>
    request<TournamentsView>(`/guilds/${guildId}/tournaments/${id}/tie`, { method: "POST", body: JSON.stringify({ round, index, side }) }),
  removeTournamentEntry: (guildId: string, id: string, entryId: string) => request<TournamentsView>(`/guilds/${guildId}/tournaments/${id}/entries/${entryId}/remove`, { method: "POST", body: "{}" }),
  deleteTournament: (guildId: string, id: string) => request<TournamentsView>(`/guilds/${guildId}/tournaments/${id}`, { method: "DELETE" }),
  getPlayingNow: (guildId: string) => request<PlayingNowView>(`/guilds/${guildId}/playing-now`),
  getGameIntel: (guildId: string) => request<GameIntelView>(`/guilds/${guildId}/game-intel`),
  saveGameIntel: (guildId: string, s: import("@spartacus/shared").GameIntelSettings) => request<GameIntelView>(`/guilds/${guildId}/game-intel`, { method: "PUT", body: JSON.stringify(s) }),
  postIntelPanel: (guildId: string, game: string) => request<GameIntelView>(`/guilds/${guildId}/game-intel/panel/${encodeURIComponent(game)}`, { method: "POST", body: "{}" }),
  postRobRunBoard: (guildId: string) => request<GameIntelView>(`/guilds/${guildId}/game-intel/post`, { method: "POST", body: "{}" }),
  robRunServerList: (guildId: string, region: "eu" | "na") =>
    request<{ region: string; servers: Array<{ id: number; name: string; occupancy: number; startTs: number; vet: boolean }>; error: string | null }>(`/guilds/${guildId}/game-intel/servers?region=${region}`),
  robRunServerPing: (guildId: string, what: "test" | "optin") => request<GameIntelView>(`/guilds/${guildId}/game-intel/server-pings/${what}`, { method: "POST", body: "{}" }),
  robRunPlayers: (guildId: string, make = false) => request<GameIntelView>(`/guilds/${guildId}/game-intel/players${make ? "?make=1" : ""}`, { method: "POST", body: "{}" }),
  getMemberTools: (guildId: string) => request<MemberToolsView>(`/guilds/${guildId}/member-tools`),
  saveMemberTools: (guildId: string, s: import("@spartacus/shared").MemberToolsSettings) => request<MemberToolsView>(`/guilds/${guildId}/member-tools`, { method: "PUT", body: JSON.stringify(s) }),
  postFindPanel: (guildId: string) => request<MemberToolsView>(`/guilds/${guildId}/member-tools/post`, { method: "POST", body: "{}" }),
  getStaffTools: (guildId: string) => request<StaffToolsView>(`/guilds/${guildId}/staff-tools`),
  saveStaffTools: (guildId: string, s: import("@spartacus/shared").StaffToolsSettings) => request<StaffToolsView>(`/guilds/${guildId}/staff-tools`, { method: "PUT", body: JSON.stringify(s) }),
  postStaffInbox: (guildId: string) => request<StaffToolsView>(`/guilds/${guildId}/staff-tools/post`, { method: "POST", body: "{}" }),
  deleteStaffNote: (guildId: string, id: string) => request<StaffToolsView>(`/guilds/${guildId}/staff-tools/notes/${encodeURIComponent(id)}`, { method: "DELETE" }),
  getRunStats: (guildId: string) => request<RunStatsView>(`/guilds/${guildId}/raid-alerts/run-stats`),
  getRaidAlerts: (guildId: string, panel?: string | null) => request<RaidAlertsView>(`/guilds/${guildId}/raid-alerts${panel ? `?panel=${encodeURIComponent(panel)}` : ""}`),
  createRaidAlertPanel: (guildId: string, name: string) => request<RaidAlertsView>(`/guilds/${guildId}/raid-alerts/panels`, { method: "POST", body: JSON.stringify({ name }) }),
  deleteRaidAlertPanel: (guildId: string, panel: string) => request<RaidAlertsView>(`/guilds/${guildId}/raid-alerts/panels/${encodeURIComponent(panel)}`, { method: "DELETE" }),
  getTimers: (guildId: string) => request<TimersView>(`/guilds/${guildId}/timers`),
  getMultiPolls: (guildId: string) => request<MultiPollView>(`/guilds/${guildId}/multi-polls`),
  postMultiPoll: (guildId: string, p: import("@spartacus/shared").MpInput) => request<MultiPollView>(`/guilds/${guildId}/multi-polls`, { method: "POST", body: JSON.stringify(p) }),
  changeMultiPoll: (guildId: string, id: string, p: { open?: boolean; change?: boolean; names?: boolean; results?: import("@spartacus/shared").MpResults }) =>
    request<MultiPollView>(`/guilds/${guildId}/multi-polls/${id}`, { method: "PATCH", body: JSON.stringify(p) }),
  removeMultiPollVote: (guildId: string, id: string, voteId: string) => request<MultiPollView>(`/guilds/${guildId}/multi-polls/${id}/votes/${voteId}`, { method: "DELETE" }),
  deleteMultiPoll: (guildId: string, id: string) => request<MultiPollView>(`/guilds/${guildId}/multi-polls/${id}`, { method: "DELETE" }),
  getApplicationTrialReport: (guildId: string) => request<{ calls: TrialCallRow[] }>(`/guilds/${guildId}/application-trial-report`),
  getReviews: (guildId: string) => request<ReviewsView>(`/guilds/${guildId}/review-panels`),
  addReviewPanel: (guildId: string, p: ReviewPanelInput) => request<ReviewSaveResult>(`/guilds/${guildId}/review-panels`, { method: "POST", body: JSON.stringify(p) }),
  updateReviewPanel: (guildId: string, id: string, p: Partial<ReviewPanelInput>) =>
    request<ReviewSaveResult>(`/guilds/${guildId}/review-panels/${id}`, { method: "PATCH", body: JSON.stringify(p) }),
  repostReviewPanel: (guildId: string, id: string) => request<{ message: string }>(`/guilds/${guildId}/review-panels/${id}/repost`, { method: "POST" }),
  deleteReviewPanel: (guildId: string, id: string) => request(`/guilds/${guildId}/review-panels/${id}`, { method: "DELETE" }),
  getQuestionnaires: (guildId: string) => request<QnView>(`/guilds/${guildId}/questionnaires`),
  postQuestionnaire: (guildId: string, q: import("@spartacus/shared").QnInput) => request<QnView>(`/guilds/${guildId}/questionnaires`, { method: "POST", body: JSON.stringify(q) }),
  changeQuestionnaire: (guildId: string, id: string, p: { show?: "everyone" | "hidden"; locked?: boolean; open?: boolean; live?: boolean }) =>
    request<QnView>(`/guilds/${guildId}/questionnaires/${id}`, { method: "PATCH", body: JSON.stringify(p) }),
  removeQuestionnaireAnswer: (guildId: string, id: string, answerId: string) => request<QnView>(`/guilds/${guildId}/questionnaires/${id}/answers/${answerId}`, { method: "DELETE" }),
  deleteQuestionnaire: (guildId: string, id: string) => request<QnView>(`/guilds/${guildId}/questionnaires/${id}`, { method: "DELETE" }),
  getWriteInPolls: (guildId: string) => request<WipView>(`/guilds/${guildId}/write-in-polls`),
  postWriteInPoll: (guildId: string, p: import("@spartacus/shared").WipInput) => request<WipView>(`/guilds/${guildId}/write-in-polls`, { method: "POST", body: JSON.stringify(p) }),
  changeWriteInPoll: (guildId: string, id: string, p: { open?: boolean; hideResults?: boolean; live?: boolean; names?: boolean; top?: number }) =>
    request<WipView>(`/guilds/${guildId}/write-in-polls/${id}`, { method: "PATCH", body: JSON.stringify(p) }),
  mergeWriteInAnswers: (guildId: string, id: string, keys: string[]) => request<WipView>(`/guilds/${guildId}/write-in-polls/${id}/merge`, { method: "POST", body: JSON.stringify({ keys }) }),
  unmergeWriteInAnswers: (guildId: string, id: string) => request<WipView>(`/guilds/${guildId}/write-in-polls/${id}/merge`, { method: "DELETE" }),
  removeWriteInVote: (guildId: string, id: string, voteId: string) => request<WipView>(`/guilds/${guildId}/write-in-polls/${id}/votes/${voteId}`, { method: "DELETE" }),
  deleteWriteInPoll: (guildId: string, id: string) => request<WipView>(`/guilds/${guildId}/write-in-polls/${id}`, { method: "DELETE" }),
  postTimer: (guildId: string, t: import("@spartacus/shared").TimerInput) => request<TimersView>(`/guilds/${guildId}/timers`, { method: "POST", body: JSON.stringify(t) }),
  extendTimer: (guildId: string, id: string, minutes: number) => request<TimersView>(`/guilds/${guildId}/timers/${id}/extend`, { method: "POST", body: JSON.stringify({ minutes }) }),
  stopTimer: (guildId: string, id: string) => request<TimersView>(`/guilds/${guildId}/timers/${id}/stop`, { method: "POST", body: "{}" }),
  removeTimer: (guildId: string, id: string) => request<TimersView>(`/guilds/${guildId}/timers/${id}`, { method: "DELETE" }),
  getInfoPosts: (guildId: string) => request<InfoPostsView>(`/guilds/${guildId}/info-posts`),
  saveInfoPost: (guildId: string, id: string | null, p: import("@spartacus/shared").InfoPostInput) => request<InfoPostsView>(`/guilds/${guildId}/info-posts${id ? `/${id}` : ""}`, { method: "PUT", body: JSON.stringify(p) }),
  deleteInfoPost: (guildId: string, id: string) => request<InfoPostsView>(`/guilds/${guildId}/info-posts/${id}`, { method: "DELETE" }),
  saveRaidAlerts: (guildId: string, s: import("@spartacus/shared").RaidAlertSettings, panel?: string | null) => request<RaidAlertsView>(`/guilds/${guildId}/raid-alerts${panel ? `?panel=${encodeURIComponent(panel)}` : ""}`, { method: "PUT", body: JSON.stringify(s) }),
  postRaidAlertPanel: (guildId: string, panel?: string | null) => request<RaidAlertsView>(`/guilds/${guildId}/raid-alerts/post${panel ? `?panel=${encodeURIComponent(panel)}` : ""}`, { method: "POST", body: "{}" }),
  savePlayingNow: (guildId: string, s: import("@spartacus/shared").PlayingNowSettings) => request<PlayingNowView>(`/guilds/${guildId}/playing-now`, { method: "PUT", body: JSON.stringify(s) }),
  makePlayingNowRoles: (guildId: string) => request<PlayingNowView>(`/guilds/${guildId}/playing-now/roles`, { method: "POST", body: "{}" }),
  getEconomyHub: (guildId: string) => request<EconomyHubView>(`/guilds/${guildId}/economy-hub`),
  saveEconomyHub: (guildId: string, body: { settings: import("@spartacus/shared").EconomyPlusSettings; panel: EconomyHubView["panel"]; repost?: boolean }) =>
    request<EconomyHubView>(`/guilds/${guildId}/economy-hub`, { method: "PUT", body: JSON.stringify(body) }),
  addShopItem: (guildId: string, item: unknown) => request<EconomyHubView>(`/guilds/${guildId}/economy-hub/items`, { method: "POST", body: JSON.stringify(item) }),
  addStarterShopItems: (guildId: string) => request<EconomyHubView>(`/guilds/${guildId}/economy-hub/items/starter`, { method: "POST", body: "{}" }),
  updateShopItem: (guildId: string, id: string, item: unknown) => request<EconomyHubView>(`/guilds/${guildId}/economy-hub/items/${id}`, { method: "PUT", body: JSON.stringify(item) }),
  deleteShopItem: (guildId: string, id: string) => request<EconomyHubView>(`/guilds/${guildId}/economy-hub/items/${id}`, { method: "DELETE" }),
  getGameStats: (guildId: string) => request<GameStatsView>(`/guilds/${guildId}/game-stats`),
  setGameStatsSettings: (guildId: string, s: GameStatsSettingsRow) =>
    request<GameStatsSettingsRow>(`/guilds/${guildId}/game-stats/settings`, { method: "PUT", body: JSON.stringify(s) }),
  addProfileGame: (guildId: string, g: Omit<ProfileGameRow, "id">) =>
    request<ProfileGameRow>(`/guilds/${guildId}/game-stats/games`, { method: "POST", body: JSON.stringify(g) }),
  updateProfileGame: (guildId: string, id: string, g: Omit<ProfileGameRow, "id">) =>
    request<ProfileGameRow>(`/guilds/${guildId}/game-stats/games/${id}`, { method: "PATCH", body: JSON.stringify(g) }),
  deleteProfileGame: (guildId: string, id: string) => request(`/guilds/${guildId}/game-stats/games/${id}`, { method: "DELETE" }),
  getStatLogs: (guildId: string, userId: string) => request<StatLogRow[]>(`/guilds/${guildId}/game-stats/logs?userId=${encodeURIComponent(userId)}`),
  reviewStatLog: (guildId: string, id: string, decision: "approve" | "deny") =>
    request<StatLogRow>(`/guilds/${guildId}/game-stats/logs/${id}/${decision}`, { method: "POST" }),
  undoStatLog: (guildId: string, id: string) => request(`/guilds/${guildId}/game-stats/logs/${id}`, { method: "DELETE" }),
  getProfileCardSettings: (guildId: string) => request<ProfileCardSettingsRow>(`/guilds/${guildId}/profile-cards`),
  setProfileCardSettings: (guildId: string, s: ProfileCardSettingsRow & { repost?: boolean }) =>
    request<ProfileCardSettingsRow>(`/guilds/${guildId}/profile-cards`, { method: "PUT", body: JSON.stringify(s) }),
  // Returns an object URL for the drawn PNG (revoke it when done).
  getProfileCardPreview: async (guildId: string) => {
    const res = await send(`/guilds/${guildId}/profile-cards/preview`);
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? "Couldn't draw the preview.");
    }
    return URL.createObjectURL(await res.blob());
  },
  getFrontPage: () => request<{ cards: import("@spartacus/shared").FrontPageCard[]; custom: boolean; statusUrl: string | null }>("/owner/front-page"),
  // Owner Only → Store (talks to the store website through the API).
  getOgStore: () => request<import("./ogStore").OgSummary>("/owner/og-store"),
  saveOgStoreRouting: (routing: import("./ogStore").OgRouting) => request<{ routing: import("./ogStore").OgRouting }>("/owner/og-store/routing", { method: "PUT", body: JSON.stringify({ routing }) }),
  saveOgStoreTickets: (tickets: import("./ogStore").OgTickets) => request<{ tickets: import("./ogStore").OgTickets }>("/owner/og-store/tickets", { method: "PUT", body: JSON.stringify(tickets) }),
  saveOgStoreBanner: (announcement: string) => request<{ banner: { announcement: string } }>("/owner/og-store/banner", { method: "PUT", body: JSON.stringify({ announcement }) }),
  testOgStoreAlert: (key: import("./ogStore").OgAlertKey) => request<{ ok: boolean }>("/owner/og-store/test", { method: "POST", body: JSON.stringify({ key }) }),
  postOgStore: (post: import("./ogStore").OgPost) => request<{ posted: number; errors: string[] }>("/owner/og-store/post", { method: "POST", body: JSON.stringify(post) }),
  saveStatusPage: (url: string) => request<{ statusUrl: string | null }>("/owner/status-page", { method: "PUT", body: JSON.stringify({ url }) }),
  saveFrontPage: (cards: import("@spartacus/shared").FrontPageCard[]) => request<{ cards: import("@spartacus/shared").FrontPageCard[]; custom: boolean }>("/owner/front-page", { method: "PUT", body: JSON.stringify({ cards }) }),
  resetFrontPage: () => request<{ cards: import("@spartacus/shared").FrontPageCard[]; custom: boolean }>("/owner/front-page", { method: "DELETE" }),
  getQuickLinks: () => request<QuickLinksResponse>("/owner/quick-links"),
  saveQuickLinks: (groups: import("@spartacus/shared").QuickLinkGroup[]) =>
    request<{ groups: import("@spartacus/shared").QuickLinkGroup[] }>("/owner/quick-links", { method: "PUT", body: JSON.stringify({ groups }) }),
  resetQuickLinks: () => request<{ groups: import("@spartacus/shared").QuickLinkGroup[] }>("/owner/quick-links", { method: "DELETE" }),
  getStreamDeckKeys: (guildId: string) => request<StreamDeckKeyRow[]>(`/guilds/${guildId}/stream-deck/keys`),
  createStreamDeckKey: (guildId: string, name: string) => request<StreamDeckKeyRow>(`/guilds/${guildId}/stream-deck/keys`, { method: "POST", body: JSON.stringify({ name }) }),
  revokeStreamDeckKey: (guildId: string, id: string) => request(`/guilds/${guildId}/stream-deck/keys/${id}`, { method: "DELETE" }),
  getStreamDeckLog: (guildId: string) => request<StreamDeckLogRow[]>(`/guilds/${guildId}/stream-deck/log`),
  // Paid plans (Outpost Gaming store)
  getGuildPlan: (guildId: string) => request<import("@spartacus/shared").GuildPlanState>(`/guilds/${guildId}/plan`),
  getMyPlans: () =>
    request<{ enforced: boolean; storeUrl: string; owner: boolean; purchases: import("@spartacus/shared").PlanPurchase[] }>("/me/plans"),
  assignPlan: (entitlementId: string, guildId: string) =>
    request<{ ok: true; guildId: string; guildName: string | null }>(`/me/plans/${encodeURIComponent(entitlementId)}/assign`, { method: "POST", body: JSON.stringify({ guildId }) }),
  unassignPlan: (entitlementId: string) => request(`/me/plans/${encodeURIComponent(entitlementId)}/assign`, { method: "DELETE" }),
  getPlanGift: (guildId: string) => request<{ tiers: import("@spartacus/shared").PlanTier[] }>(`/guilds/${guildId}/plan/gift`),
  setPlanGift: (guildId: string, tiers: import("@spartacus/shared").PlanTier[]) =>
    request<{ tiers: import("@spartacus/shared").PlanTier[] }>(`/guilds/${guildId}/plan/gift`, { method: "PUT", body: JSON.stringify({ tiers }) }),
  getRoleManager: (guildId: string) => request<RoleManagerInfo>(`/guilds/${guildId}/role-manager`),
  setRoleManager: (guildId: string, config: RoleManagerInfo["config"]) =>
    request(`/guilds/${guildId}/role-manager`, { method: "PUT", body: JSON.stringify(config) }),
  searchRoleMembers: (guildId: string, q: string) => request<RoleManagerMember[]>(`/guilds/${guildId}/role-manager/members?q=${encodeURIComponent(q)}`),
  getRoleMember: (guildId: string, userId: string) => request<RoleManagerMember>(`/guilds/${guildId}/role-manager/members/${userId}`),
  changeMemberRole: (guildId: string, userId: string, roleId: string, action: "GIVE" | "TAKE", minutes?: number | null) =>
    request<{ ok: boolean; message: string }>(`/guilds/${guildId}/role-manager/members/${userId}/roles`, { method: "POST", body: JSON.stringify({ roleId, action, minutes }) }),
  previewBulkRole: (guildId: string, roleId: string, action: "GIVE" | "TAKE", filter: BulkRoleFilter) =>
    request<{ count: number; sample: string[]; blocked: string | null }>(`/guilds/${guildId}/role-manager/bulk/preview`, { method: "POST", body: JSON.stringify({ roleId, action, filter }) }),
  startBulkRole: (guildId: string, roleId: string, action: "GIVE" | "TAKE", filter: BulkRoleFilter) =>
    request<{ ok: boolean; jobId: string }>(`/guilds/${guildId}/role-manager/bulk`, { method: "POST", body: JSON.stringify({ roleId, action, filter }) }),
  getBulkRoleJobs: (guildId: string) => request<BulkRoleJobRow[]>(`/guilds/${guildId}/role-manager/bulk`),
  undoBulkRole: (guildId: string, jobId: string) => request<{ ok: boolean; message: string }>(`/guilds/${guildId}/role-manager/bulk/${jobId}/undo`, { method: "POST" }),
  getTimedRoles: (guildId: string) => request<TimedRoleRow[]>(`/guilds/${guildId}/role-manager/timed`),
  getAllRoleMembers: (guildId: string) => request<RoleManagerMember[]>(`/guilds/${guildId}/role-manager/members?all=1`),
  changeTimedMany: (guildId: string, ids: string[], op: "END" | "EXTEND", minutes = 0) =>
    request<{ ok: boolean; message: string }>(`/guilds/${guildId}/role-manager/timed/bulk`, { method: "POST", body: JSON.stringify({ ids, op, minutes }) }),
  endTimedRole: (guildId: string, id: string) => request<{ ok: boolean; message: string }>(`/guilds/${guildId}/role-manager/timed/${id}`, { method: "DELETE" }),
  getRoleHistory: (guildId: string) => request<RoleChangeRow[]>(`/guilds/${guildId}/role-manager/history`),

  uploadImage: (guildId: string, file: File) => uploadFile(`/guilds/${guildId}/upload-image`, file),
  getPictureLibrary: (guildId: string) => request<PictureLibrary>(`/guilds/${guildId}/picture-library`),

  getMe: () => request<CurrentUser>("/me"),
  getMyPrefs: () => request<UserPrefs>("/me/prefs"),
  saveMyPrefs: (body: Partial<UserPrefs>) => request<UserPrefs>("/me/prefs", { method: "PUT", body: JSON.stringify(body) }),
  getGuilds: () =>
    request<Array<{ id: string; name: string; icon: string | null; botInstalled: boolean; owner: boolean; members?: number | null }>>("/guilds"),

  getAccessStatus: () => request<AccessStatus>("/access-status"),
  getDashboardTexts: () => request<Record<string, string>>("/dashboard-texts"),
  setDashboardText: (key: string, text: string) =>
    request<{ key: string; text: string | null }>(`/dashboard-texts/${encodeURIComponent(key)}`, { method: "PUT", body: JSON.stringify({ text }) }),
  requestAccess: (message?: string) =>
    request<AccessRequestRow>("/access-requests", { method: "POST", body: JSON.stringify({ message }) }),
  getAccessRequests: () => request<AccessRequestRow[]>("/access-requests"),
  getCcUsers: () => request<CcUserRow[]>("/cc/users"),
  setCcUserApproved: (id: string, approved: boolean) => request<CcUserRow>(`/cc/users/${id}`, { method: "PATCH", body: JSON.stringify({ approved }) }),
  removeCcUser: (id: string) => request<void>(`/cc/users/${id}`, { method: "DELETE" }),
  getCcHub: () => request<CcHub>("/cc/hub"),
  setCcSettings: (body: Partial<CcHubSettings>) => request<CcHubSettings>("/cc/settings", { method: "PATCH", body: JSON.stringify(body) }),
  getCcItems: () => request<CcSharedItem[]>("/cc/hub/items"),
  removeCcItem: (id: string) => request<void>(`/cc/hub/items/${encodeURIComponent(id)}`, { method: "DELETE" }),
  setCcUserPlan: (id: string, plan: "FREE" | "PAID") => request<CcUserRow>(`/cc/users/${id}`, { method: "PATCH", body: JSON.stringify({ plan }) }),
  setCcUserNote: (id: string, note: string | null) => request<CcUserRow>(`/cc/users/${id}`, { method: "PATCH", body: JSON.stringify({ note }) }),
  approveAccessRequest: (id: string) => request<DashboardAccessRow>(`/access-requests/${id}/approve`, { method: "POST" }),
  denyAccessRequest: (id: string) => request(`/access-requests/${id}/deny`, { method: "POST" }),
  getDashboardAccess: () => request<DashboardAccessRow[]>("/dashboard-access"),
  grantDashboardAccess: (discordUserId: string, username: string) =>
    request<DashboardAccessRow>("/dashboard-access", { method: "POST", body: JSON.stringify({ discordUserId, username }) }),
  setDashboardAccessPlan: (id: string, plan: "FREE" | "PAID") =>
    request<DashboardAccessRow>(`/dashboard-access/${id}`, { method: "PATCH", body: JSON.stringify({ plan }) }),
  revokeDashboardAccess: (id: string) => request(`/dashboard-access/${id}`, { method: "DELETE" }),
  revokeAllDashboardAccess: () => request<{ revokedCount: number }>("/dashboard-access/revoke-all", { method: "POST" }),
  getAccessAuditLog: () => request<AccessAuditEntryRow[]>("/access-audit-log"),

  getModules: (guildId: string) => request<Record<string, ModuleState>>(`/guilds/${guildId}/modules`),
  getSetupStatus: (guildId: string) => request<Record<string, string[]>>(`/guilds/${guildId}/setup-status`),
  getActivityInsights: (guildId: string) => request<ActivityInsights>(`/guilds/${guildId}/activity-insights`),
  getActivity: (guildId: string, limit = 20) => request<DashboardActivityEntry[]>(`/guilds/${guildId}/activity?limit=${limit}`),
  setModule: (guildId: string, key: string, enabled: boolean) =>
    request(`/guilds/${guildId}/modules/${key}`, { method: "PATCH", body: JSON.stringify({ enabled }) }),

  getWelcome: (guildId: string) => request<WelcomeConfig>(`/guilds/${guildId}/welcome`),
  setWelcome: (guildId: string, config: Partial<WelcomeConfig>) =>
    request<WelcomeConfig>(`/guilds/${guildId}/welcome`, { method: "PUT", body: JSON.stringify(config) }),
  sendWelcomeTest: (guildId: string, kind: "welcome" | "goodbye") =>
    request<{ ok: boolean }>(`/guilds/${guildId}/welcome/send-test`, { method: "POST", body: JSON.stringify({ kind }) }),

  getWelcomeGreetings: (guildId: string) => request<WelcomeGreetingRow[]>(`/guilds/${guildId}/welcome-greetings`),
  addWelcomeGreeting: (guildId: string, body: Partial<WelcomeGreetingRow>) =>
    request<WelcomeGreetingRow>(`/guilds/${guildId}/welcome-greetings`, { method: "POST", body: JSON.stringify(body) }),
  updateWelcomeGreeting: (guildId: string, id: string, body: Partial<WelcomeGreetingRow>) =>
    request<WelcomeGreetingRow>(`/guilds/${guildId}/welcome-greetings/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteWelcomeGreeting: (guildId: string, id: string) => request(`/guilds/${guildId}/welcome-greetings/${id}`, { method: "DELETE" }),

  getModeration: (guildId: string) =>
    request<{ enabled: boolean; config: AutomodConfig }>(`/guilds/${guildId}/moderation`),
  setModeration: (guildId: string, config: AutomodConfig) =>
    request(`/guilds/${guildId}/moderation`, { method: "PUT", body: JSON.stringify(config) }),

  getEvents: (guildId: string) => request<EventRow[]>(`/guilds/${guildId}/events`),
  createEvent: (guildId: string, body: EventInput) =>
    request<EventRow>(`/guilds/${guildId}/events`, { method: "POST", body: JSON.stringify(body) }),
  updateEvent: (guildId: string, id: string, body: Partial<EventInput>) =>
    request<EventRow>(`/guilds/${guildId}/events/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteEvent: (guildId: string, id: string) => request(`/guilds/${guildId}/events/${id}`, { method: "DELETE" }),
  reopenEventVoice: (guildId: string, id: string) => request<EventRow>(`/guilds/${guildId}/events/${id}/reopen-voice`, { method: "POST" }),

  getEventTemplates: (guildId: string) => request<EventTemplateRow[]>(`/guilds/${guildId}/event-templates`),
  saveEventTemplate: (guildId: string, input: EventTemplateInput) =>
    request<EventTemplateRow>(`/guilds/${guildId}/event-templates`, { method: "POST", body: JSON.stringify(input) }),
  deleteEventTemplate: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/event-templates/${id}`, { method: "DELETE" }),

  getEventSettings: (guildId: string) => request<EventSettingsRow>(`/guilds/${guildId}/event-settings`),
  setEventSettings: (guildId: string, settings: Partial<EventSettingsRow>) =>
    request<EventSettingsRow>(`/guilds/${guildId}/event-settings`, { method: "PUT", body: JSON.stringify(settings) }),

  sendMessage: (guildId: string, input: SendMessageInput) =>
    request<{ ok: boolean }>(`/guilds/${guildId}/send-message`, { method: "POST", body: JSON.stringify(input) }),

  getButtonPresets: (guildId: string) => request<ButtonPresetRow[]>(`/guilds/${guildId}/button-presets`),
  saveButtonPreset: (guildId: string, name: string, buttons: StickyButton[]) =>
    request<ButtonPresetRow>(`/guilds/${guildId}/button-presets`, { method: "POST", body: JSON.stringify({ name, buttons }) }),
  deleteButtonPreset: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/button-presets/${id}`, { method: "DELETE" }),

  getSavedEmbeds: (guildId: string) => request<SavedEmbedRow[]>(`/guilds/${guildId}/saved-embeds`),
  saveSavedEmbed: (guildId: string, input: SavedEmbedInput) =>
    request<SavedEmbedRow>(`/guilds/${guildId}/saved-embeds`, { method: "POST", body: JSON.stringify(input) }),
  deleteSavedEmbed: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/saved-embeds/${id}`, { method: "DELETE" }),

  getStatChannels: (guildId: string) => request<StatChannelRow[]>(`/guilds/${guildId}/stat-channels`),
  addStatChannel: (guildId: string, channelId: string, statType: string, format: string) =>
    request<StatChannelRow>(`/guilds/${guildId}/stat-channels`, { method: "POST", body: JSON.stringify({ channelId, statType, format }) }),
  deleteStatChannel: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/stat-channels/${id}`, { method: "DELETE" }),

  getStatusChannels: (guildId: string) => request<StatusChannelRow[]>(`/guilds/${guildId}/status-channels`),
  addStatusChannel: (guildId: string, channelId: string) =>
    request<StatusChannelRow>(`/guilds/${guildId}/status-channels`, { method: "POST", body: JSON.stringify({ channelId }) }),
  deleteStatusChannel: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/status-channels/${id}`, { method: "DELETE" }),

  getLiveStrip: (guildId: string) => request<LiveStrip>(`/guilds/${guildId}/live-strip`),
  getGrowthSnapshots: (guildId: string) => request<GrowthSnapshotRow[]>(`/guilds/${guildId}/growth-snapshots`),

  cloneModules: (guildId: string, sourceGuildId: string) =>
    request<{ copied: number }>(`/guilds/${guildId}/clone-modules`, { method: "POST", body: JSON.stringify({ sourceGuildId }) }),

  getBotStatus: () => request<BotStatusRow>("/bot-status"),

  getAiUsage: (period: string, guildId = "", refresh = false) =>
    request<AiUsageSummary>(`/owner/ai-usage?period=${period}${guildId ? `&guildId=${guildId}` : ""}${refresh ? "&refresh=1" : ""}`),
  getAiUsageLog: (p: { period: string; filter: string; q: string; guildId?: string; before?: string }) =>
    request<{ rows: AiUsageLogRow[]; more: boolean }>(
      `/owner/ai-usage/log?${new URLSearchParams({ period: p.period, filter: p.filter, q: p.q, guildId: p.guildId ?? "", before: p.before ?? "" })}`
    ),
  getAiUsageEntry: (id: string) => request<AiUsageEntry>(`/owner/ai-usage/log/${id}`),
  setAiUsageSettings: (s: Partial<AiUsageSettingsRow>) =>
    request<AiUsageSettingsRow>(`/owner/ai-usage/settings`, { method: "PUT", body: JSON.stringify(s) }),
  getAiConfig: (guildId: string) => request<AiConfigRow>(`/guilds/${guildId}/ai-config`),
  setAiConfig: (guildId: string, config: Partial<AiConfigRow>) =>
    request<AiConfigRow>(`/guilds/${guildId}/ai-config`, { method: "PUT", body: JSON.stringify(config) }),

  getServerCleanup: (guildId: string) =>
    request<{
      available: boolean;
      steps?: Array<{ id: string; label: string; todo: boolean; detail: string }>;
      blockers?: string[];
      job?: { running: boolean; log: string[]; blockers: string[]; error?: string; finishedAt?: string } | null;
    }>(`/guilds/${guildId}/cleanup`),
  applyServerCleanup: (guildId: string) => request<{ started: boolean }>(`/guilds/${guildId}/cleanup/apply`, { method: "POST" }),
  getServerSnapshot: (guildId: string) => request<{ text: string; name: string; takenAt: string }>(`/guilds/${guildId}/snapshot`),
  getServerBackups: (guildId: string) => request<ServerBackupRow[]>(`/guilds/${guildId}/backups`),
  createServerBackup: (guildId: string, name: string) =>
    request<ServerBackupRow>(`/guilds/${guildId}/backups`, { method: "POST", body: JSON.stringify({ name }) }),
  restoreServerBackup: (guildId: string, id: string) =>
    request<{ created: { roles: number; channels: number } }>(`/guilds/${guildId}/backups/${id}/restore`, { method: "POST" }),
  deleteServerBackup: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/backups/${id}`, { method: "DELETE" }),

  getCommandToggles: (guildId: string) => request<CommandToggleRow[]>(`/guilds/${guildId}/command-toggles`),
  setCommandToggle: (guildId: string, name: string, enabled: boolean) =>
    request(`/guilds/${guildId}/command-toggles/${name}`, { method: "PATCH", body: JSON.stringify({ enabled }) }),
  setCommandRoleLock: (guildId: string, name: string, lock: { minRoleId: string | null; roleIds: string[] }) =>
    request(`/guilds/${guildId}/command-toggles/${name}`, { method: "PATCH", body: JSON.stringify(lock) }),
  setCommandsBulk: (guildId: string, names: string[], change: { enabled?: boolean; minRoleId?: string | null; roleIds?: string[] }) =>
    request<{ ok: boolean; count: number }>(`/guilds/${guildId}/command-toggles`, { method: "PATCH", body: JSON.stringify({ names, ...change }) }),

  getCustomSlashCommands: (guildId: string) => request<CustomSlashCommandRow[]>(`/guilds/${guildId}/custom-slash-commands`),
  createCustomSlashCommand: (guildId: string, c: import("@spartacus/shared").CommandDraft) =>
    request<CustomSlashCommandRow>(`/guilds/${guildId}/custom-slash-commands`, { method: "POST", body: JSON.stringify(c) }),
  updateCustomSlashCommand: (guildId: string, id: string, c: import("@spartacus/shared").CommandDraft) =>
    request<CustomSlashCommandRow>(`/guilds/${guildId}/custom-slash-commands/${id}`, { method: "PUT", body: JSON.stringify(c) }),
  deleteCustomSlashCommand: (guildId: string, id: string) => request(`/guilds/${guildId}/custom-slash-commands/${id}`, { method: "DELETE" }),
  getCustomCommandRuns: (guildId: string, commandId?: string) => request<CustomCommandRunRow[]>(`/guilds/${guildId}/custom-command-runs${commandId ? `?commandId=${commandId}` : ""}`),

  getLfgCommands: (guildId: string) => request<LfgCommandRow[]>(`/guilds/${guildId}/lfg-commands`),
  createLfgCommand: (guildId: string, input: LfgCommandInput) =>
    request<LfgCommandRow>(`/guilds/${guildId}/lfg-commands`, { method: "POST", body: JSON.stringify(input) }),
  updateLfgCommand: (guildId: string, id: string, input: Partial<LfgCommandInput>) =>
    request<LfgCommandRow>(`/guilds/${guildId}/lfg-commands/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteLfgCommand: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/lfg-commands/${id}`, { method: "DELETE" }),
  addLfgCategory: (guildId: string, commandId: string, input: LfgCategoryInput) =>
    request<LfgCategoryRow[]>(`/guilds/${guildId}/lfg-commands/${commandId}/categories`, { method: "POST", body: JSON.stringify(input) }),
  updateLfgCategory: (guildId: string, commandId: string, categoryId: string, input: Partial<LfgCategoryInput>) =>
    request<LfgCategoryRow[]>(`/guilds/${guildId}/lfg-commands/${commandId}/categories/${categoryId}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteLfgCategory: (guildId: string, commandId: string, categoryId: string) =>
    request<LfgCategoryRow[]>(`/guilds/${guildId}/lfg-commands/${commandId}/categories/${categoryId}`, { method: "DELETE" }),

  getEmbedCreatorPresets: (guildId: string) => request<EmbedCreatorPresetRow[]>(`/guilds/${guildId}/embed-creator/presets`),
  saveEmbedCreatorPreset: (guildId: string, name: string, data: EmbedCreatorState) =>
    request<EmbedCreatorPresetRow>(`/guilds/${guildId}/embed-creator/presets`, { method: "POST", body: JSON.stringify({ name, data }) }),
  deleteEmbedCreatorPreset: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/embed-creator/presets/${id}`, { method: "DELETE" }),
  getEmbedCreatorPreset: (guildId: string, id: string) => request<EmbedCreatorPresetRow>(`/guilds/${guildId}/embed-creator/presets/${id}`),
  // A module's own embed ("Build here"), and whichever one it points at now.
  getModuleEmbed: (guildId: string, key: string, current: string | null) =>
    request<{ own: EmbedCreatorPresetRow | null; current: (EmbedCreatorPresetRow & { ownerKey: string | null }) | null }>(
      `/guilds/${guildId}/module-embeds?key=${encodeURIComponent(key)}${current ? `&current=${encodeURIComponent(current)}` : ""}`
    ),
  saveModuleEmbed: (guildId: string, key: string, data: Pick<EmbedCreatorState, "content" | "embeds" | "components">, id?: string) =>
    request<EmbedCreatorPresetRow>(`/guilds/${guildId}/module-embeds`, { method: "PUT", body: JSON.stringify({ key, data, id }) }),
  copyModuleEmbedToLibrary: (guildId: string, name: string, data: Pick<EmbedCreatorState, "content" | "embeds" | "components">) =>
    request<EmbedCreatorPresetRow>(`/guilds/${guildId}/module-embeds/to-library`, { method: "POST", body: JSON.stringify({ name, data }) }),
  sendEmbedCreatorMessage: (guildId: string, input: EmbedCreatorSendInput) =>
    request<{ id: string }>(`/guilds/${guildId}/embed-creator/send`, { method: "POST", body: JSON.stringify(input) }),
  fetchEmbedCreatorMessage: (guildId: string, messageLink: string, webhookUrl?: string) =>
    request<EmbedCreatorFetchResult>(`/guilds/${guildId}/embed-creator/fetch`, { method: "POST", body: JSON.stringify({ messageLink, webhookUrl }) }),
  updateEmbedCreatorMessage: (guildId: string, input: EmbedCreatorSendInput & { channelId?: string; messageId: string }) =>
    request<{ ok: boolean }>(`/guilds/${guildId}/embed-creator/update`, { method: "PATCH", body: JSON.stringify(input) }),

  getLeaderboard: (guildId: string) => request<LeaderboardRow[]>(`/guilds/${guildId}/leaderboard`),
  getLevelingSettings: (guildId: string) => request<LevelingSettingsRow>(`/guilds/${guildId}/leveling-settings`),
  setLevelingSettings: (guildId: string, input: Partial<LevelingSettingsRow>) =>
    request<LevelingSettingsRow>(`/guilds/${guildId}/leveling-settings`, { method: "PATCH", body: JSON.stringify(input) }),

  getCommands: (guildId: string) => request<CustomCommand[]>(`/guilds/${guildId}/commands`),
  addCommand: (guildId: string, trigger: string, body: Omit<CustomCommand, "id" | "trigger">) =>
    request<CustomCommand>(`/guilds/${guildId}/commands`, {
      method: "POST",
      body: JSON.stringify({ trigger, ...body }),
    }),
  updateCommand: (guildId: string, id: string, body: Omit<CustomCommand, "id" | "trigger">) =>
    request<CustomCommand>(`/guilds/${guildId}/commands/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteCommand: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/commands/${id}`, { method: "DELETE" }),

  getStreamExtras: (guildId: string) => request<StreamExtrasData>(`/guilds/${guildId}/stream-extras`),
  saveStreamExtras: (guildId: string, body: Partial<StreamExtrasConfigRow>) =>
    request<{ config: StreamExtrasConfigRow; scheduleNote: string | null }>(`/guilds/${guildId}/stream-extras`, { method: "PUT", body: JSON.stringify(body) }),
  addStreamSlot: (guildId: string, body: Omit<StreamSlotRow, "id">) =>
    request<{ slot: StreamSlotRow; note: string | null }>(`/guilds/${guildId}/stream-extras/slots`, { method: "POST", body: JSON.stringify(body) }),
  updateStreamSlot: (guildId: string, id: string, body: Omit<StreamSlotRow, "id">) =>
    request<{ slot: StreamSlotRow; note: string | null }>(`/guilds/${guildId}/stream-extras/slots/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  getCommandList: (guildId: string) => request<CommandListSettingsRow>(`/guilds/${guildId}/command-list`),
  // Short replies that can be plain text or an embed: reply name → saved embed id.
  getReplyEmbeds: (guildId: string, module: string, typeId?: string) =>
    request<Record<string, string>>(`/guilds/${guildId}/reply-embeds/${module}${typeId ? `?typeId=${encodeURIComponent(typeId)}` : ""}`),
  setReplyEmbed: (guildId: string, module: string, key: string, id: string | null, typeId?: string) =>
    request<Record<string, string>>(`/guilds/${guildId}/reply-embeds/${module}${typeId ? `?typeId=${encodeURIComponent(typeId)}` : ""}`, {
      method: "PUT",
      body: JSON.stringify({ key, id }),
    }),
  saveCommandList: (guildId: string, body: Partial<CommandListSettingsRow>) =>
    request<CommandListSettingsRow & { error?: string | null }>(`/guilds/${guildId}/command-list`, { method: "PUT", body: JSON.stringify(body) }),
  postCommandList: (guildId: string) => request<CommandListSettingsRow>(`/guilds/${guildId}/command-list/post`, { method: "POST" }),
  deleteStreamSlot: (guildId: string, id: string) => request<{ note: string | null }>(`/guilds/${guildId}/stream-extras/slots/${id}`, { method: "DELETE" }),
  // Post settings preview: the real calendar picture (PNG) and website page (HTML) from a draft.
  previewSchedulePicture: async (guildId: string, body: { look: unknown; theme: string; layout: string }) => {
    const res = await send(`/guilds/${guildId}/stream-schedule/preview/picture`, { method: "POST", body: JSON.stringify(body) });
    if (!res.ok) throw new Error("Couldn't draw the preview.");
    return res.blob();
  },
  previewSchedulePage: async (guildId: string, body: { look: unknown; theme: string }) => {
    const res = await send(`/guilds/${guildId}/stream-schedule/preview/page`, { method: "POST", body: JSON.stringify(body) });
    if (!res.ok) throw new Error("Couldn't load the preview.");
    return res.text();
  },
  getInviteTracker: (guildId: string) => request<InviteTrackerData>(`/guilds/${guildId}/invite-tracker`),
  getNewPosts: (guildId: string) => request<NewPostsView>(`/guilds/${guildId}/new-posts`),
  addYouTubeFeed: (guildId: string, input: string, channelId: string) => request<SocialFeedRow>(`/guilds/${guildId}/new-posts/youtube`, { method: "POST", body: JSON.stringify({ input, channelId }) }),
  connectTikTok: (guildId: string, channelId: string) => request<{ url: string }>(`/guilds/${guildId}/new-posts/tiktok/connect`, { method: "POST", body: JSON.stringify({ channelId }) }),
  saveSocialFeed: (guildId: string, id: string, body: Partial<Pick<SocialFeedRow, "channelId" | "message" | "pingRoleIds" | "enabled" | "shorts">>) =>
    request<SocialFeedRow>(`/guilds/${guildId}/new-posts/feeds/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteSocialFeed: (guildId: string, id: string) => request<{ ok: boolean }>(`/guilds/${guildId}/new-posts/feeds/${id}`, { method: "DELETE" }),
  testSocialFeed: (guildId: string, id: string) => request<{ ok: boolean }>(`/guilds/${guildId}/new-posts/feeds/${id}/test`, { method: "POST" }),
  saveShareSettings: (guildId: string, body: SocialShareSettings) => request<{ ok: boolean }>(`/guilds/${guildId}/new-posts/share-settings`, { method: "PUT", body: JSON.stringify(body) }),
  previewSocialLink: (guildId: string, link: string) => request<SocialPreview>(`/guilds/${guildId}/new-posts/preview`, { method: "POST", body: JSON.stringify({ link }) }),
  shareSocialLink: (guildId: string, body: SocialShareSettings & { link: string }) => request<{ ok: boolean }>(`/guilds/${guildId}/new-posts/share`, { method: "POST", body: JSON.stringify(body) }),
  getInviteJoins: (guildId: string, q: string, offset: number) => request<InviteJoinsPage>(`/guilds/${guildId}/invite-tracker/joins?q=${encodeURIComponent(q)}&offset=${offset}`),
  saveInviteTracker: (guildId: string, body: Partial<InviteTrackerSettings>) =>
    request<{ ok: boolean; commandNote: string | null }>(`/guilds/${guildId}/invite-tracker`, { method: "PUT", body: JSON.stringify(body) }),
  addInviteGoal: (guildId: string, goal: Omit<InviteGoalRow, "id">) => request<InviteGoalRow>(`/guilds/${guildId}/invite-tracker/goals`, { method: "POST", body: JSON.stringify(goal) }),
  updateInviteGoal: (guildId: string, id: string, goal: Omit<InviteGoalRow, "id">) =>
    request<InviteGoalRow>(`/guilds/${guildId}/invite-tracker/goals/${id}`, { method: "PUT", body: JSON.stringify(goal) }),
  deleteInviteGoal: (guildId: string, id: string) => request<{ ok: boolean }>(`/guilds/${guildId}/invite-tracker/goals/${id}`, { method: "DELETE" }),
  reviewInviteReward: (guildId: string, id: string, action: "approve" | "deny") =>
    request<{ ok: boolean }>(`/guilds/${guildId}/invite-tracker/rewards/${id}/${action}`, { method: "POST" }),
  getStreamSchedule: (guildId: string) => request<StreamScheduleData>(`/guilds/${guildId}/stream-schedule`),
  addScheduleStreamer: (guildId: string, body: ScheduleStreamerInput) =>
    request<{ streamer: ScheduleStreamerRow }>(`/guilds/${guildId}/stream-schedule/streamers`, { method: "POST", body: JSON.stringify(body) }),
  updateScheduleStreamer: (guildId: string, id: string, body: ScheduleStreamerInput) =>
    request<{ streamer: ScheduleStreamerRow; note: string | null }>(`/guilds/${guildId}/stream-schedule/streamers/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteScheduleStreamer: (guildId: string, id: string) => request<{ note: string | null }>(`/guilds/${guildId}/stream-schedule/streamers/${id}`, { method: "DELETE" }),
  planStreams: (guildId: string, body: PlanStreamsInput) =>
    request<{ added: number; note: string | null }>(`/guilds/${guildId}/stream-schedule/streams`, { method: "POST", body: JSON.stringify(body) }),
  updatePlannedStream: (guildId: string, id: string, body: Partial<PlanStreamsInput> & { date?: string }) =>
    request<{ note: string | null }>(`/guilds/${guildId}/stream-schedule/streams/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  skipPlannedStream: (guildId: string, id: string, date: string) =>
    request<{ note: string | null }>(`/guilds/${guildId}/stream-schedule/streams/${id}/skip`, { method: "POST", body: JSON.stringify({ date }) }),
  setScheduleGames: (guildId: string, games: string[]) =>
    request<{ games: string[] }>(`/guilds/${guildId}/stream-schedule/games`, { method: "PUT", body: JSON.stringify({ games }) }),
  refreshStreamSchedule: (guildId: string) => request<{ ok: boolean; note: string | null }>(`/guilds/${guildId}/stream-extras/refresh-schedule`, { method: "POST" }),
  postClipOfTheWeek: (guildId: string) => request<{ ok: boolean }>(`/guilds/${guildId}/stream-extras/clip-of-the-week`, { method: "POST" }),
  deleteStreamLink: (guildId: string, id: string) => request(`/guilds/${guildId}/stream-extras/links/${id}`, { method: "DELETE" }),

  getStreamGrowth: (guildId: string) => request<StreamGrowthData>(`/guilds/${guildId}/stream-growth`),
  saveStreamGrowth: (guildId: string, body: Partial<StreamGrowthConfigRow>) => request<{ config: StreamGrowthConfigRow }>(`/guilds/${guildId}/stream-growth`, { method: "PUT", body: JSON.stringify(body) }),
  addStreamFriend: (guildId: string, body: { platform: string; handle: string; displayName?: string | null }) => request<{ friend: StreamFriendRow }>(`/guilds/${guildId}/stream-growth/friends`, { method: "POST", body: JSON.stringify(body) }),
  deleteStreamFriend: (guildId: string, id: string) => request(`/guilds/${guildId}/stream-growth/friends/${id}`, { method: "DELETE" }),
  checkStreamFriends: (guildId: string) => request<{ friends: StreamFriendRow[] }>(`/guilds/${guildId}/stream-growth/friends/check`, { method: "POST" }),
  connectStreamAccount: (guildId: string, platform: "twitch" | "kick") => request<{ url: string }>(`/guilds/${guildId}/stream-growth/connect/${platform}`, { method: "POST" }),
  disconnectStreamAccount: (guildId: string, id: string) => request(`/guilds/${guildId}/stream-growth/accounts/${id}`, { method: "DELETE" }),
  resubscribeKick: (guildId: string, id: string) => request<{ ok: boolean }>(`/guilds/${guildId}/stream-growth/accounts/${id}/resubscribe`, { method: "POST" }),
  setStreamTitle: (guildId: string, body: { title?: string | null; game?: string | null; accountIds?: string[] }) =>
    request<{ results: Array<{ platform: string; login: string; ok: boolean; error?: string; game?: string | null }> }>(`/guilds/${guildId}/stream-growth/title`, { method: "POST", body: JSON.stringify(body) }),
  testCountdown: (guildId: string) => request<{ ok: boolean }>(`/guilds/${guildId}/stream-growth/test-countdown`, { method: "POST" }),
  refreshLiveBoard: (guildId: string) => request<{ ok: boolean }>(`/guilds/${guildId}/stream-growth/refresh-board`, { method: "POST" }),
  testViewerOfTheWeek: (guildId: string) => request<{ ok: boolean }>(`/guilds/${guildId}/stream-growth/votw-test`, { method: "POST" }),
  createRankRoles: (guildId: string) => request<RankSetupResult>(`/guilds/${guildId}/stream-growth/ranks`, { method: "POST" }),
  cancelGameNight: (guildId: string, id: string) => request<{ ok: boolean }>(`/guilds/${guildId}/stream-growth/game-nights/${id}/cancel`, { method: "POST" }),

  getStreamSubscriptions: (guildId: string) =>
    request<StreamSubscription[]>(`/guilds/${guildId}/stream-subscriptions`),
  getStreamAlertSettings: (guildId: string) =>
    request<{ settings: StreamAlertSettingsRow; keys: { TWITCH: boolean; KICK: boolean } }>(`/guilds/${guildId}/stream-alert-settings`),
  setStreamAlertSettings: (guildId: string, settings: StreamAlertSettingsRow) =>
    request<StreamAlertSettingsRow>(`/guilds/${guildId}/stream-alert-settings`, { method: "PUT", body: JSON.stringify(settings) }),
  updateStreamSubscription: (guildId: string, id: string, body: Partial<StreamSubscription>) =>
    request<StreamSubscription>(`/guilds/${guildId}/stream-subscriptions/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  checkStreamSubscription: (guildId: string, id: string) => request<LiveCheckResult>(`/guilds/${guildId}/stream-subscriptions/${id}/check`, { method: "POST" }),
  testStreamSubscription: (guildId: string, id: string) => request<{ ok: boolean }>(`/guilds/${guildId}/stream-subscriptions/${id}/test`, { method: "POST" }),
  addStreamSubscription: (
    guildId: string,
    body: Partial<StreamSubscription> & { platform: StreamSubscription["platform"]; channelName: string; announceChannelId?: string }
  ) =>
    request<StreamSubscription>(`/guilds/${guildId}/stream-subscriptions`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  deleteStreamSubscription: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/stream-subscriptions/${id}`, { method: "DELETE" }),

  getDiscordChannels: (guildId: string) => request<DiscordChannels>(`/guilds/${guildId}/discord/channels`),
  getPinnedModules: (guildId: string) => request<string[]>(`/guilds/${guildId}/pinned-modules`),
  setPinnedModule: (guildId: string, href: string, pinned: boolean) =>
    request<string[]>(`/guilds/${guildId}/pinned-modules/${encodeURIComponent(href)}`, { method: "PUT", body: JSON.stringify({ pinned }) }),
  getDiscordEmojis: (guildId: string) => request<DiscordEmojiOption[]>(`/guilds/${guildId}/discord/emojis`),
  getDiscordRoles: (guildId: string) => request<DiscordRoleOption[]>(`/guilds/${guildId}/discord/roles`),
  searchDiscordMembers: (guildId: string, q: string) => request<DiscordMemberOption[]>(`/guilds/${guildId}/discord/members/search?q=${encodeURIComponent(q)}`),
  getDiscordMembers: (guildId: string, ids: string[]) =>
    request<DiscordMemberOption[]>(`/guilds/${guildId}/discord/members?ids=${ids.join(",")}`),

  getLogging: (guildId: string) => request<LoggingConfig>(`/guilds/${guildId}/logging`),
  setLogging: (guildId: string, config: Partial<LoggingConfig>) =>
    request<LoggingConfig>(`/guilds/${guildId}/logging`, { method: "PUT", body: JSON.stringify(config) }),
  getLogHistory: (guildId: string, opts: { q?: string; group?: string; cursor?: string | null }) => {
    const p = new URLSearchParams();
    if (opts.q) p.set("q", opts.q);
    if (opts.group) p.set("group", opts.group);
    if (opts.cursor) p.set("cursor", opts.cursor);
    return request<LogHistoryPage>(`/guilds/${guildId}/logging/history?${p.toString()}`);
  },

  getToolsStatus: (guildId: string) => request<{ on: Record<string, boolean>; needs: Record<string, string[]> }>(`/guilds/${guildId}/tools-status`),
  getToolSetting: <K extends ToolKey>(guildId: string, key: K) => request<ToolValue<K>>(`/guilds/${guildId}/tools/${key}`),
  saveToolSetting: <K extends ToolKey>(guildId: string, key: K, value: ToolValue<K>) => request<ToolValue<K>>(`/guilds/${guildId}/tools/${key}`, { method: "PUT", body: JSON.stringify(value) }),
  getRoleOrder: (guildId: string) => request<RoleOrderRow[]>(`/guilds/${guildId}/role-tools/order`),
  getCommandCatalog: (guildId: string) => request<{ commands: { name: string; section: string; staff: boolean }[]; sections: string[] }>(`/guilds/${guildId}/cmd-rules/commands`),
  getCommandUsage: (guildId: string, days: number) =>
    request<{ total: number; never: string[]; used: { command: string; uses: number; people: number; top: { name: string; n: number }[] }[] }>(`/guilds/${guildId}/cmd-rules/usage?days=${days}`),
  syncCommandAliases: (guildId: string) => request<{ problems: string[] }>(`/guilds/${guildId}/cmd-rules/aliases/sync`, { method: "POST" }),
  getHealth: (guildId: string) => request<{ issues: { text: string; fixable: boolean }[]; fixable: number }>(`/guilds/${guildId}/upkeep/health`),
  fixHealth: (guildId: string) => request<{ fixed: number }>(`/guilds/${guildId}/upkeep/health/fix`, { method: "POST" }),
  makeKit: (guildId: string, id: string, name: string) => request<{ made: string }>(`/guilds/${guildId}/upkeep/kits/${id}/make`, { method: "POST", body: JSON.stringify({ name }) }),
  getEmojiReport: (guildId: string) => request<EmojiReport>(`/guilds/${guildId}/upkeep/emojis`),
  uploadEmoji: (guildId: string, name: string, image: string, mediaType: string) => request<{ id: string }>(`/guilds/${guildId}/upkeep/emojis`, { method: "POST", body: JSON.stringify({ name, image, mediaType }) }),
  renameEmoji: (guildId: string, id: string, name: string) => request<{ ok: true }>(`/guilds/${guildId}/upkeep/emojis/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  deleteEmojis: (guildId: string, ids: string[], stickerIds: string[]) => request<{ deleted: number }>(`/guilds/${guildId}/upkeep/emojis/delete`, { method: "POST", body: JSON.stringify({ ids, stickerIds }) }),
  getInvitesList: (guildId: string) => request<InviteRow[]>(`/guilds/${guildId}/upkeep/invites`),
  deleteInvites: (guildId: string, codes: string[]) => request<{ deleted: number }>(`/guilds/${guildId}/upkeep/invites/delete`, { method: "POST", body: JSON.stringify({ codes }) }),
  compareBackups: (guildId: string, a: string, b: string) =>
    request<{ rolesAdded: string[]; rolesRemoved: string[]; rolesChanged: string[]; channelsAdded: string[]; channelsRemoved: string[]; channelsChanged: string[] }>(`/guilds/${guildId}/upkeep/compare?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`),
  bulkRole: (guildId: string, text: string, roleId: string, give: boolean) => request<{ done: number; notFound: string[]; total: number }>(`/guilds/${guildId}/upkeep/bulk-role`, { method: "POST", body: JSON.stringify({ text, roleId, give }) }),
  getOnboarding: (guildId: string) => request<OnboardingView>(`/guilds/${guildId}/upkeep/onboarding`),
  saveOnboarding: (guildId: string, o: OnboardingView) => request<OnboardingView>(`/guilds/${guildId}/upkeep/onboarding`, { method: "PUT", body: JSON.stringify(o) }),
  getNamingIssues: (guildId: string) => request<{ id: string; kind: string; name: string; fixed: string; needsEmoji: boolean }[]>(`/guilds/${guildId}/upkeep/names`),
  fixNames: (guildId: string) => request<{ fixed: number }>(`/guilds/${guildId}/upkeep/names/fix`, { method: "POST" }),
  runNightlyCleanup: (guildId: string) => request<{ done: string[] }>(`/guilds/${guildId}/upkeep/nightly/run`, { method: "POST" }),
  sendOwnerReport: (guildId: string) => request<{ ok: true }>(`/guilds/${guildId}/upkeep/report/send`, { method: "POST" }),
  getPollHistory: (guildId: string) => request<PollHistoryRow[]>(`/guilds/${guildId}/poll-tools/history`),
  postRepeatPoll: (guildId: string, id: string) => request<{ url: string }>(`/guilds/${guildId}/poll-tools/repeat/${id}/post`, { method: "POST" }),
  getEmbedHistory: (guildId: string, id: string) => request<{ at: string; by: string; data: EmbedCreatorState }[]>(`/guilds/${guildId}/embed-creator/presets/${id}/history`),
  sendEmbedTestDm: (guildId: string, body: { content: string; embeds: EmbedCreatorEmbed[] }) => request<{ ok: true }>(`/guilds/${guildId}/embed-creator/test-dm`, { method: "POST", body: JSON.stringify(body) }),
  embedFromImage: (guildId: string, image: string, mediaType: string) => request<ImportedMessage>(`/guilds/${guildId}/embed-creator/from-image`, { method: "POST", body: JSON.stringify({ image, mediaType }) }),
  refreshEmbedBoard: (guildId: string, id: string) => request<{ ok: true }>(`/guilds/${guildId}/embed-tools/boards/${id}/refresh`, { method: "POST" }),
  postEmbedBook: (guildId: string, id: string) => request<{ ok: true }>(`/guilds/${guildId}/embed-tools/books/${id}/post`, { method: "POST" }),
  saveRoleOrder: (guildId: string, ids: string[]) => request<RoleOrderRow[]>(`/guilds/${guildId}/role-tools/order`, { method: "PUT", body: JSON.stringify({ ids }) }),
  getForums: (guildId: string) => request<ForumView[]>(`/guilds/${guildId}/forum-tools/forums`),
  saveForumTags: (guildId: string, forumId: string, tags: ForumTagView[]) => request<ForumView[]>(`/guilds/${guildId}/forum-tools/forums/${forumId}/tags`, { method: "PUT", body: JSON.stringify({ tags }) }),
  postForumDigestNow: (guildId: string) => request<{ ok: true }>(`/guilds/${guildId}/forum-tools/digest/now`, { method: "POST", body: "{}" }),
  getAnnouncementArchive: (guildId: string, q: string, before?: string) => request<ArchivedAnnouncement[]>(`/guilds/${guildId}/announce-tools/archive?q=${encodeURIComponent(q)}${before ? `&before=${encodeURIComponent(before)}` : ""}`),
  getBotMessage: (guildId: string, link: string) => request<BotMessageView>(`/guilds/${guildId}/bot-message?link=${encodeURIComponent(link)}`),
  saveBotMessage: (guildId: string, body: { link: string; content: string; embed: BotMessageEmbed | null; markEdited: boolean; allCopies: boolean }) => request<{ ok: true; saved: number }>(`/guilds/${guildId}/bot-message`, { method: "PUT", body: JSON.stringify(body) }),
  getSounds: (guildId: string) => request<{ sounds: SoundboardSoundView[]; slots: number }>(`/guilds/${guildId}/voice-tools/sounds`),
  addSound: (guildId: string, body: { name: string; data: string; contentType: string; volume: number; emoji: string }) => request<SoundboardSoundView>(`/guilds/${guildId}/voice-tools/sounds`, { method: "POST", body: JSON.stringify(body) }),
  editSound: (guildId: string, id: string, body: { name?: string; volume?: number; emoji?: string }) => request<SoundboardSoundView>(`/guilds/${guildId}/voice-tools/sounds/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  removeSound: (guildId: string, id: string) => request<{ ok: true }>(`/guilds/${guildId}/voice-tools/sounds/${id}`, { method: "DELETE" }),
  getChannelTools: (guildId: string) => request<ChannelToolsView>(`/guilds/${guildId}/channel-tools`),
  unarchiveChannel: (guildId: string, channelId: string) => request<{ ok: true }>(`/guilds/${guildId}/channel-tools/unarchive/${channelId}`, { method: "POST", body: "{}" }),
  archiveChannelNow: (guildId: string, channelId: string) => request<{ ok: true }>(`/guilds/${guildId}/channel-tools/archive/${channelId}`, { method: "POST", body: "{}" }),
  saveChannelLayout: (guildId: string) => request<{ ok: true; count: number; at: string }>(`/guilds/${guildId}/channel-tools/layout/save`, { method: "POST", body: "{}" }),
  getServerGuard: (guildId: string) => request<ServerGuardView>(`/guilds/${guildId}/server-guard`),
  saveServerGuard: (guildId: string, s: ServerGuardSettings) => request<ServerGuardView>(`/guilds/${guildId}/server-guard`, { method: "PUT", body: JSON.stringify(s) }),
  runNameCleanup: (guildId: string) => request<{ fixed: number; staff: number; checked: number }>(`/guilds/${guildId}/server-guard/names/run`, { method: "POST", body: "{}" }),
  liftTempBan: (guildId: string, id: string) => request<ServerGuardView>(`/guilds/${guildId}/server-guard/temp-bans/${encodeURIComponent(id)}`, { method: "DELETE" }),
  getInactive: (guildId: string, days: number) => request<InactiveView>(`/guilds/${guildId}/server-guard/inactive?days=${days}`),
  startInactiveCleanup: (guildId: string, body: { userIds: string[]; days: number; dmFirst: boolean }) =>
    request<{ message: string }>(`/guilds/${guildId}/server-guard/inactive`, { method: "POST", body: JSON.stringify(body) }),
  getStaffBoard: (guildId: string, days: number) => request<StaffBoardRow[]>(`/guilds/${guildId}/server-guard/staff?days=${days}`),
  postStaffBoard: (guildId: string) => request<{ ok: boolean }>(`/guilds/${guildId}/server-guard/staff/post`, { method: "POST", body: "{}" }),
  getLockdown: (guildId: string) => request<LockdownView>(`/guilds/${guildId}/lockdown`),
  startLockdown: (guildId: string, body: { reason: string; channelIds: string[]; pauseInvites: boolean; noticeChannelId: string | null }) =>
    request<{ ok: boolean; message: string; view: LockdownView }>(`/guilds/${guildId}/lockdown`, { method: "POST", body: JSON.stringify(body) }),
  endLockdown: (guildId: string) => request<{ ok: boolean; message: string; view: LockdownView }>(`/guilds/${guildId}/lockdown/end`, { method: "POST", body: "{}" }),
  getDeletedThings: (guildId: string) => request<DeletedThingRow[]>(`/guilds/${guildId}/restore`),
  restoreThing: (guildId: string, id: string) =>
    request<{ ok: boolean; message: string; list: DeletedThingRow[] }>(`/guilds/${guildId}/restore/${encodeURIComponent(id)}`, { method: "POST", body: "{}" }),
  getMemberFile: (guildId: string, userId: string) => request<MemberFileData>(`/guilds/${guildId}/member-file/${userId}`),
  addMemberNote: (guildId: string, userId: string, text: string) => request<{ ok: boolean }>(`/guilds/${guildId}/member-file/${userId}/notes`, { method: "POST", body: JSON.stringify({ text }) }),
  memberAction: (guildId: string, userId: string, action: "warn" | "timeout" | "untimeout" | "kick" | "ban", reason: string, minutes?: number) =>
    request<{ ok: boolean; message: string }>(`/guilds/${guildId}/member-file/${userId}/action`, { method: "POST", body: JSON.stringify({ action, reason, minutes }) }),
  getAntiRaid: (guildId: string) => request<AntiRaidConfig>(`/guilds/${guildId}/anti-raid`),
  setAntiRaid: (guildId: string, config: Partial<AntiRaidConfig>) =>
    request<AntiRaidConfig>(`/guilds/${guildId}/anti-raid`, { method: "PUT", body: JSON.stringify(config) }),

  getMatchPresets: (guildId: string) => request<MatchPresetRow[]>(`/guilds/${guildId}/match-presets`),
  addMatchPreset: (guildId: string, body: MatchPresetInput) => request<MatchPresetRow>(`/guilds/${guildId}/match-presets`, { method: "POST", body: JSON.stringify(body) }),
  updateMatchPreset: (guildId: string, id: string, body: MatchPresetInput) => request<MatchPresetRow>(`/guilds/${guildId}/match-presets/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteMatchPreset: (guildId: string, id: string) => request<void>(`/guilds/${guildId}/match-presets/${id}`, { method: "DELETE" }),
  getMatchSetups: (guildId: string) => request<MatchSetupRow[]>(`/guilds/${guildId}/match-setups`),
  addMatchSetup: (guildId: string, body: MatchSetupInput) =>
    request<MatchSetupRow>(`/guilds/${guildId}/match-setups`, { method: "POST", body: JSON.stringify(body) }),
  updateMatchSetup: (guildId: string, id: string, body: MatchSetupInput) =>
    request<MatchSetupRow>(`/guilds/${guildId}/match-setups/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteMatchSetup: (guildId: string, id: string) => request<void>(`/guilds/${guildId}/match-setups/${id}`, { method: "DELETE" }),
  getMatchResults: (guildId: string, id: string) => request<MatchResultRow[]>(`/guilds/${guildId}/match-setups/${id}/results`),
  cancelMatch: (guildId: string, id: string) => request<{ ok: boolean }>(`/guilds/${guildId}/match-setups/${id}/cancel`, { method: "POST" }),
  getMatchRoster: (guildId: string, id: string) => request<Array<{ team: string; players: string[] }>>(`/guilds/${guildId}/match-setups/${id}/roster`),
  getMatchmaking: (guildId: string) => request<MatchmakingOverview>(`/guilds/${guildId}/matchmaking`),
  saveMatchmaking: (guildId: string, body: Partial<MatchmakingConfigRow>) => request<MatchmakingConfigRow>(`/guilds/${guildId}/matchmaking`, { method: "PUT", body: JSON.stringify(body) }),
  startMatchSeason: (guildId: string) => request<{ ok: boolean }>(`/guilds/${guildId}/matchmaking/new-season`, { method: "POST" }),
  cancelMatchRoom: (guildId: string, id: string) => request<{ ok: boolean }>(`/guilds/${guildId}/match-rooms/${id}/cancel`, { method: "POST" }),
  deleteMatchTeam: (guildId: string, id: string) => request<void>(`/guilds/${guildId}/match-teams/${id}`, { method: "DELETE" }),
  voidMatchResult: (guildId: string, id: string) => request<{ ok: boolean }>(`/guilds/${guildId}/match-results/${id}/void`, { method: "POST" }),
  getReactionRolePanels: (guildId: string) => request<ReactionRolePanelRow[]>(`/guilds/${guildId}/reaction-role-panels`),
  addReactionRolePanel: (guildId: string, body: ReactionRolePanelInput) =>
    request<ReactionRolePanelRow>(`/guilds/${guildId}/reaction-role-panels`, { method: "POST", body: JSON.stringify(body) }),
  updateReactionRolePanel: (guildId: string, id: string, body: Partial<ReactionRolePanelInput>) =>
    request<ReactionRolePanelRow>(`/guilds/${guildId}/reaction-role-panels/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  // keepMessage: the panel is being converted and the new one adopted its message.
  deleteReactionRolePanel: (guildId: string, id: string, keepMessage = false) =>
    request(`/guilds/${guildId}/reaction-role-panels/${id}${keepMessage ? "?keepMessage=1" : ""}`, { method: "DELETE" }),

  getJoinRoles: (guildId: string) => request<JoinRoleRow[]>(`/guilds/${guildId}/join-roles`),
  addJoinRole: (guildId: string, roleId: string) =>
    request<JoinRoleRow>(`/guilds/${guildId}/join-roles`, { method: "POST", body: JSON.stringify({ roleId }) }),
  deleteJoinRole: (guildId: string, id: string) => request(`/guilds/${guildId}/join-roles/${id}`, { method: "DELETE" }),

  getStickyMessages: (guildId: string) => request<StickyMessageRow[]>(`/guilds/${guildId}/sticky-messages`),
  addStickyMessage: (guildId: string, channelId: string, input: StickyMessageInput) =>
    request<StickyMessageRow>(`/guilds/${guildId}/sticky-messages`, {
      method: "POST",
      body: JSON.stringify({ channelId, ...input }),
    }),
  updateStickyMessage: (guildId: string, id: string, input: StickyMessageInput) =>
    request<StickyMessageRow>(`/guilds/${guildId}/sticky-messages/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteStickyMessage: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/sticky-messages/${id}`, { method: "DELETE" }),
  resendStickyMessage: (guildId: string, id: string) =>
    request<{ ok: true }>(`/guilds/${guildId}/sticky-messages/${id}/resend`, { method: "POST" }),

  getStarboard: (guildId: string) => request<StarboardConfig>(`/guilds/${guildId}/starboard`),
  setStarboard: (guildId: string, config: Partial<StarboardConfig>) =>
    request<StarboardConfig>(`/guilds/${guildId}/starboard`, { method: "PUT", body: JSON.stringify(config) }),

  getTempChannelSettings: (guildId: string) => request<{ lockStaffRoleIds: string[] }>(`/guilds/${guildId}/temp-channels/settings`),
  setTempChannelSettings: (guildId: string, body: { lockStaffRoleIds: string[] }) =>
    request<{ lockStaffRoleIds: string[] }>(`/guilds/${guildId}/temp-channels/settings`, { method: "PUT", body: JSON.stringify(body) }),
  getTempChannelLobbies: (guildId: string) => request<TempChannelLobbyRow[]>(`/guilds/${guildId}/temp-channels/lobbies`),
  addTempChannelLobby: (guildId: string, body: Partial<TempChannelLobbyRow>) =>
    request<TempChannelLobbyRow>(`/guilds/${guildId}/temp-channels/lobbies`, { method: "POST", body: JSON.stringify(body) }),
  updateTempChannelLobby: (guildId: string, id: string, body: Partial<TempChannelLobbyRow>) =>
    request<TempChannelLobbyRow>(`/guilds/${guildId}/temp-channels/lobbies/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteTempChannelLobby: (guildId: string, id: string) =>
    request(`/guilds/${guildId}/temp-channels/lobbies/${id}`, { method: "DELETE" }),

  getAnnouncements: (guildId: string) => request<AnnouncementRow[]>(`/guilds/${guildId}/announcements`),
  addAnnouncement: (guildId: string, body: AnnouncementInput | AnnouncementComposeInput) =>
    request<AnnouncementRow>(`/guilds/${guildId}/announcements`, { method: "POST", body: JSON.stringify(body) }),
  updateAnnouncement: (guildId: string, id: string, body: AnnouncementInput | AnnouncementComposeInput) =>
    request<AnnouncementRow>(`/guilds/${guildId}/announcements/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  publishAnnouncement: (guildId: string, id: string) =>
    request<{ ok: true }>(`/guilds/${guildId}/announcements/${id}/publish`, { method: "POST" }),
  deleteAnnouncement: (guildId: string, id: string) => request(`/guilds/${guildId}/announcements/${id}`, { method: "DELETE" }),
  getSquads: (guildId: string) => request<SquadRow[]>(`/guilds/${guildId}/squads`),
  addSquad: (guildId: string, body: SquadInput) => request<SquadRow>(`/guilds/${guildId}/squads`, { method: "POST", body: JSON.stringify(body) }),
  updateSquad: (guildId: string, id: string, body: SquadInput) =>
    request<SquadRow>(`/guilds/${guildId}/squads/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteSquad: (guildId: string, id: string) => request(`/guilds/${guildId}/squads/${id}`, { method: "DELETE" }),
  reopenSquadVoice: (guildId: string, id: string) => request<SquadRow>(`/guilds/${guildId}/squads/${id}/reopen-voice`, { method: "POST" }),

  getAutoPurgeConfigs: (guildId: string) => request<AutoPurgeConfigRow[]>(`/guilds/${guildId}/auto-purge`),
  addAutoPurgeConfig: (guildId: string, body: Partial<AutoPurgeConfigRow> & { channelId: string }) =>
    request<AutoPurgeConfigRow>(`/guilds/${guildId}/auto-purge`, { method: "POST", body: JSON.stringify(body) }),
  updateAutoPurgeConfig: (guildId: string, id: string, body: Partial<AutoPurgeConfigRow>) =>
    request<AutoPurgeConfigRow>(`/guilds/${guildId}/auto-purge/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteAutoPurgeConfig: (guildId: string, id: string) => request(`/guilds/${guildId}/auto-purge/${id}`, { method: "DELETE" }),

  getSlowModeChannels: (guildId: string) => request<SlowModeChannelRow[]>(`/guilds/${guildId}/slow-mode`),
  setSlowMode: (guildId: string, channelId: string, seconds: number) =>
    request<SlowModeChannelRow>(`/guilds/${guildId}/slow-mode/${channelId}`, { method: "PUT", body: JSON.stringify({ seconds }) }),

  getApplicationPanels: (guildId: string) => request<ApplicationPanelRow[]>(`/guilds/${guildId}/application-panels`),
  addApplicationPanel: (guildId: string, body: Partial<ApplicationPanelRow>) =>
    request<ApplicationPanelRow>(`/guilds/${guildId}/application-panels`, { method: "POST", body: JSON.stringify(body) }),
  updateApplicationPanel: (guildId: string, id: string, body: Partial<ApplicationPanelRow>) =>
    request<ApplicationPanelRow>(`/guilds/${guildId}/application-panels/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteApplicationPanel: (guildId: string, id: string) => request(`/guilds/${guildId}/application-panels/${id}`, { method: "DELETE" }),
  repostApplicationPanel: (guildId: string, id: string) =>
    request<{ posted: boolean; message: string }>(`/guilds/${guildId}/application-panels/${id}/repost`, { method: "POST", body: "{}" }),

  getApplicationJoinLinks: (guildId: string) => request<ApplicationJoinLinkRow[]>(`/guilds/${guildId}/application-join-links`),
  addApplicationJoinLink: (guildId: string, body: { typeId: string; channelId: string; label: string; roleIds: string[]; sendApp: boolean }) =>
    request<ApplicationJoinLinkRow>(`/guilds/${guildId}/application-join-links`, { method: "POST", body: JSON.stringify(body) }),
  updateApplicationJoinLink: (guildId: string, id: string, body: Partial<Pick<ApplicationJoinLinkRow, "label" | "roleIds" | "sendApp">>) =>
    request<ApplicationJoinLinkRow>(`/guilds/${guildId}/application-join-links/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteApplicationJoinLink: (guildId: string, id: string) => request<void>(`/guilds/${guildId}/application-join-links/${id}`, { method: "DELETE" }),

  getApplicationProgress: (guildId: string) => request<ApplicationProgress>(`/guilds/${guildId}/application-progress`),
  cancelApplicationDraft: (guildId: string, id: string) => request<void>(`/guilds/${guildId}/application-progress/${id}`, { method: "DELETE" }),

  sendApplicationDm: (guildId: string, typeId: string, user: string) =>
    request<{ message: string; preview?: ApplicationDmPreview }>(`/guilds/${guildId}/application-types/${typeId}/send-dm`, { method: "POST", body: JSON.stringify({ user }) }),

  getApplicationTypes: (guildId: string) => request<ApplicationTypeRow[]>(`/guilds/${guildId}/application-types`),
  makeClanRoles: async (guildId: string, roles: unknown[]) => {
    const out = await request<{ ids: Record<string, string>; made: string[]; failed: string[] }>(`/guilds/${guildId}/applications/clan-roles`, {
      method: "POST",
      body: JSON.stringify({ roles }),
    });
    // New roles must show in every role picker straight away.
    forgetArea(`/guilds/${guildId}/discord/roles`);
    return out;
  },
  addApplicationType: (guildId: string, body: Partial<ApplicationTypeRow>) =>
    request<ApplicationTypeRow>(`/guilds/${guildId}/application-types`, { method: "POST", body: JSON.stringify(body) }),
  updateApplicationType: (guildId: string, id: string, body: Partial<ApplicationTypeRow>) =>
    request<ApplicationTypeRow>(`/guilds/${guildId}/application-types/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteApplicationType: (guildId: string, id: string) => request(`/guilds/${guildId}/application-types/${id}`, { method: "DELETE" }),

  getSupportFlows: (guildId: string) => request<SupportFlowRow[]>(`/guilds/${guildId}/support-flows`),
  addSupportFlow: (guildId: string, body: Partial<SupportFlowRow>) =>
    request<SupportFlowRow>(`/guilds/${guildId}/support-flows`, { method: "POST", body: JSON.stringify(body) }),
  updateSupportFlow: (guildId: string, id: string, body: Partial<SupportFlowRow>) =>
    request<SupportFlowRow>(`/guilds/${guildId}/support-flows/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteSupportFlow: (guildId: string, id: string) => request(`/guilds/${guildId}/support-flows/${id}`, { method: "DELETE" }),

  addSupportQuestion: (guildId: string, flowId: string, body: Partial<SupportQuestionRow>) =>
    request<SupportQuestionRow>(`/guilds/${guildId}/support-flows/${flowId}/questions`, { method: "POST", body: JSON.stringify(body) }),
  updateSupportQuestion: (guildId: string, flowId: string, id: string, body: Partial<SupportQuestionRow>) =>
    request<SupportQuestionRow>(`/guilds/${guildId}/support-flows/${flowId}/questions/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteSupportQuestion: (guildId: string, flowId: string, id: string) =>
    request(`/guilds/${guildId}/support-flows/${flowId}/questions/${id}`, { method: "DELETE" }),
  reorderSupportQuestions: (guildId: string, flowId: string, ids: string[]) =>
    request(`/guilds/${guildId}/support-flows/${flowId}/questions/order`, { method: "PUT", body: JSON.stringify({ ids }) }),

  getSupportTickets: (guildId: string, status?: string) =>
    request<SupportTicketRow[]>(`/guilds/${guildId}/support-tickets${status ? `?status=${status}` : ""}`),

  getSupportSettings: (guildId: string) => request<SupportSettingsRow>(`/guilds/${guildId}/support-settings`),
  setSupportSettings: (guildId: string, body: Partial<SupportSettingsRow>) =>
    request<SupportSettingsRow>(`/guilds/${guildId}/support-settings`, { method: "PUT", body: JSON.stringify(body) }),

  getApplications: (guildId: string, status?: ApplicationStatus) =>
    request<ApplicationRow[]>(`/guilds/${guildId}/applications${status ? `?status=${status}` : ""}`),
  getApplicationCounts: (guildId: string) => request<ApplicationCounts>(`/guilds/${guildId}/applications/counts`),

  getApplicationSettings: (guildId: string) => request<ApplicationSettingsRow>(`/guilds/${guildId}/application-settings`),
  setApplicationSettings: (guildId: string, body: Partial<ApplicationSettingsRow>) =>
    request<ApplicationSettingsRow>(`/guilds/${guildId}/application-settings`, { method: "PUT", body: JSON.stringify(body) }),

  getBirthdayConfig: (guildId: string) => request<BirthdayConfigRow>(`/guilds/${guildId}/birthday-config`),
  setBirthdayConfig: (guildId: string, body: Partial<BirthdayConfigRow>) =>
    request<BirthdayConfigRow>(`/guilds/${guildId}/birthday-config`, { method: "PUT", body: JSON.stringify(body) }),
  sendBirthdayTest: (guildId: string) => request<{ ok: boolean }>(`/guilds/${guildId}/birthday-config/send-test`, { method: "POST" }),
  getDailyPostFeed: (guildId: string, kind: DailyPostFeedKind) => request<DailyPostFeed>(`/guilds/${guildId}/daily-posts/${kind}`),
  saveDailyPostConfig: (guildId: string, kind: DailyPostFeedKind, body: Partial<DailyPostConfigRow>) =>
    request<DailyPostConfigRow>(`/guilds/${guildId}/daily-posts/${kind}`, { method: "PUT", body: JSON.stringify(body) }),
  addDailyPostEntries: (guildId: string, kind: DailyPostFeedKind, items: Array<{ text: string; author?: string | null }>) =>
    request<DailyPostFeed>(`/guilds/${guildId}/daily-posts/${kind}/entries`, { method: "POST", body: JSON.stringify({ items }) }),
  updateDailyPostEntry: (guildId: string, kind: DailyPostFeedKind, id: string, body: { text: string; author?: string | null }) =>
    request<DailyPostEntryRow>(`/guilds/${guildId}/daily-posts/${kind}/entries/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteDailyPostEntry: (guildId: string, kind: DailyPostFeedKind, id: string) =>
    request(`/guilds/${guildId}/daily-posts/${kind}/entries/${id}`, { method: "DELETE" }),
  resetDailyPostList: (guildId: string, kind: DailyPostFeedKind) =>
    request<DailyPostFeed>(`/guilds/${guildId}/daily-posts/${kind}/reset`, { method: "POST" }),
  sendDailyPost: (guildId: string, kind: DailyPostFeedKind, test: boolean) =>
    request<{ ok: boolean }>(`/guilds/${guildId}/daily-posts/${kind}/send`, { method: "POST", body: JSON.stringify({ test }) }),
  getBirthdays: (guildId: string) => request<BirthdayRow[]>(`/guilds/${guildId}/birthdays`),
  deleteBirthday: (guildId: string, userId: string) => request(`/guilds/${guildId}/birthdays/${userId}`, { method: "DELETE" }),

  getRolePanels: (guildId: string) => request<RolePanelRow[]>(`/guilds/${guildId}/role-panels`),
  addRolePanel: (guildId: string, body: Partial<RolePanelRow>) =>
    request<RolePanelRow>(`/guilds/${guildId}/role-panels`, { method: "POST", body: JSON.stringify(body) }),
  updateRolePanel: (guildId: string, id: string, body: Partial<RolePanelRow>) =>
    request<RolePanelRow>(`/guilds/${guildId}/role-panels/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteRolePanel: (guildId: string, id: string, keepMessage = false) =>
    request(`/guilds/${guildId}/role-panels/${id}${keepMessage ? "?keepMessage=1" : ""}`, { method: "DELETE" }),

  getTicketPanels: (guildId: string) => request<TicketPanelRow[]>(`/guilds/${guildId}/ticket-panels`),
  addTicketPanel: (guildId: string, body: Partial<TicketPanelRow>) =>
    request<TicketPanelRow>(`/guilds/${guildId}/ticket-panels`, { method: "POST", body: JSON.stringify(body) }),
  updateTicketPanel: (guildId: string, id: string, body: Partial<TicketPanelRow>) =>
    request<TicketPanelRow>(`/guilds/${guildId}/ticket-panels/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteTicketPanel: (guildId: string, id: string) => request(`/guilds/${guildId}/ticket-panels/${id}`, { method: "DELETE" }),
  resetTicketNumbers: (guildId: string) => request(`/guilds/${guildId}/ticket-panels/reset-numbers`, { method: "POST" }),

  getTicketTypes: (guildId: string) => request<TicketTypeRow[]>(`/guilds/${guildId}/ticket-types`),
  addTicketType: (guildId: string, body: Partial<TicketTypeRow>) =>
    request<TicketTypeRow>(`/guilds/${guildId}/ticket-types`, { method: "POST", body: JSON.stringify(body) }),
  updateTicketType: (guildId: string, id: string, body: Partial<TicketTypeRow>) =>
    request<TicketTypeRow>(`/guilds/${guildId}/ticket-types/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteTicketType: (guildId: string, id: string) => request(`/guilds/${guildId}/ticket-types/${id}`, { method: "DELETE" }),

  getTickets: (guildId: string, params?: { view?: string; search?: string; typeId?: string; priority?: string }) => {
    const qs = new URLSearchParams(Object.entries(params ?? {}).filter(([, v]) => v) as [string, string][]).toString();
    return request<TicketRow[]>(`/guilds/${guildId}/tickets${qs ? `?${qs}` : ""}`);
  },
  getTicketCounts: (guildId: string) => request<TicketCounts>(`/guilds/${guildId}/tickets/counts`),
  updateTicket: (guildId: string, id: string, body: Partial<TicketRow>) =>
    request<TicketRow>(`/guilds/${guildId}/tickets/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  generateTicketTranscript: (guildId: string, id: string, channelId?: string) =>
    request<{ channelId: string }>(`/guilds/${guildId}/tickets/${id}/transcript`, { method: "POST", body: JSON.stringify({ channelId }) }),

  getTicketTags: (guildId: string) => request<TicketTagRow[]>(`/guilds/${guildId}/ticket-tags`),
  addTicketTag: (guildId: string, body: Partial<TicketTagRow>) =>
    request<TicketTagRow>(`/guilds/${guildId}/ticket-tags`, { method: "POST", body: JSON.stringify(body) }),
  deleteTicketTag: (guildId: string, id: string) => request(`/guilds/${guildId}/ticket-tags/${id}`, { method: "DELETE" }),

  getTicketCannedResponses: (guildId: string) => request<TicketCannedResponseRow[]>(`/guilds/${guildId}/ticket-canned-responses`),
  addTicketCannedResponse: (guildId: string, body: Partial<TicketCannedResponseRow>) =>
    request<TicketCannedResponseRow>(`/guilds/${guildId}/ticket-canned-responses`, { method: "POST", body: JSON.stringify(body) }),
  updateTicketCannedResponse: (guildId: string, id: string, body: Partial<TicketCannedResponseRow>) =>
    request<TicketCannedResponseRow>(`/guilds/${guildId}/ticket-canned-responses/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteTicketCannedResponse: (guildId: string, id: string) => request(`/guilds/${guildId}/ticket-canned-responses/${id}`, { method: "DELETE" }),

  getTicketKnowledge: (guildId: string) => request<TicketKnowledgeBaseRow[]>(`/guilds/${guildId}/ticket-knowledge`),
  addTicketKnowledge: (guildId: string, body: Partial<TicketKnowledgeBaseRow>) =>
    request<TicketKnowledgeBaseRow>(`/guilds/${guildId}/ticket-knowledge`, { method: "POST", body: JSON.stringify(body) }),
  updateTicketKnowledge: (guildId: string, id: string, body: Partial<TicketKnowledgeBaseRow>) =>
    request<TicketKnowledgeBaseRow>(`/guilds/${guildId}/ticket-knowledge/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteTicketKnowledge: (guildId: string, id: string) => request(`/guilds/${guildId}/ticket-knowledge/${id}`, { method: "DELETE" }),

  getTicketSettings: (guildId: string) => request<TicketSettingsRow>(`/guilds/${guildId}/ticket-settings`),
  setTicketSettings: (guildId: string, body: Partial<TicketSettingsRow>) =>
    request<TicketSettingsRow>(`/guilds/${guildId}/ticket-settings`, { method: "PUT", body: JSON.stringify(body) }),
  resetTicketSettings: (guildId: string) => request<TicketSettingsRow>(`/guilds/${guildId}/ticket-settings/reset`, { method: "POST" }),

  getTicketAnalytics: (guildId: string, days: number) =>
    request<TicketAnalytics>(`/guilds/${guildId}/ticket-analytics?days=${days}`),

  getGiveaways: (guildId: string) => request<GiveawayRow[]>(`/guilds/${guildId}/giveaways`),
  addGiveaway: (guildId: string, body: GiveawayInput) =>
    request<GiveawayRow>(`/guilds/${guildId}/giveaways`, { method: "POST", body: JSON.stringify(body) }),

  getPolls: (guildId: string) => request<PollRow[]>(`/guilds/${guildId}/polls`),
  addPoll: (guildId: string, body: PollInput) => request<PollRow>(`/guilds/${guildId}/polls`, { method: "POST", body: JSON.stringify(body) }),
  stopPoll: (guildId: string, id: string) => request<PollRow>(`/guilds/${guildId}/polls/${id}/stop`, { method: "POST" }),
  deletePoll: (guildId: string, id: string) => request(`/guilds/${guildId}/polls/${id}`, { method: "DELETE" }),

  getEconomyConfig: (guildId: string) => request<EconomyConfig>(`/guilds/${guildId}/economy/config`),
  setEconomyConfig: (guildId: string, config: Partial<EconomyConfig>) =>
    request<EconomyConfig>(`/guilds/${guildId}/economy/config`, { method: "PUT", body: JSON.stringify(config) }),
  getEconomyLeaderboard: (guildId: string) => request<EconomyBalanceRow[]>(`/guilds/${guildId}/economy/leaderboard`),
  getEconomyAnalytics: (guildId: string, days: number) => request<EconomyAnalytics>(`/guilds/${guildId}/economy/analytics?days=${days}`),

  getVerification: (guildId: string) => request<VerificationConfig>(`/guilds/${guildId}/verification`),
  repostVerificationPanel: (guildId: string) => request<{ ok: boolean }>(`/guilds/${guildId}/verification/repost`, { method: "POST" }),
  verifyExistingMembers: (guildId: string) => request<{ given: number; failed: number; already: number; checked: number }>(`/guilds/${guildId}/verification/verify-existing`, { method: "POST" }),
  getVerificationLogs: (guildId: string) => request<VerificationLogRow[]>(`/guilds/${guildId}/verification/logs`),
  purgeVerificationLogs: (guildId: string) => request<{ deleted: number }>(`/guilds/${guildId}/verification/logs`, { method: "DELETE" }),
  setVerification: (guildId: string, config: Partial<VerificationConfig>) =>
    request<VerificationConfig>(`/guilds/${guildId}/verification`, { method: "PUT", body: JSON.stringify(config) }),

  getAntiNuke: (guildId: string) => request<AntiNukeConfig>(`/guilds/${guildId}/anti-nuke`),
  setAntiNuke: (guildId: string, config: Partial<AntiNukeConfig>) =>
    request<AntiNukeConfig>(`/guilds/${guildId}/anti-nuke`, { method: "PUT", body: JSON.stringify(config) }),

  getHoneypot: (guildId: string) => request<HoneypotConfig>(`/guilds/${guildId}/honeypot`),
  getHoneypotStats: (guildId: string) => request<HoneypotStatsRow>(`/guilds/${guildId}/honeypot/stats`),
  setHoneypot: (guildId: string, config: Partial<HoneypotConfig>) =>
    request<HoneypotConfig>(`/guilds/${guildId}/honeypot`, { method: "PUT", body: JSON.stringify(config) }),

  getLevelRoles: (guildId: string) => request<LevelRoleRow[]>(`/guilds/${guildId}/level-roles`),
  addLevelRole: (guildId: string, level: number, roleId: string) =>
    request<LevelRoleRow>(`/guilds/${guildId}/level-roles`, { method: "POST", body: JSON.stringify({ level, roleId }) }),
  deleteLevelRole: (guildId: string, id: string) => request(`/guilds/${guildId}/level-roles/${id}`, { method: "DELETE" }),

  getCountingGame: (guildId: string) => request<CountingGameConfig>(`/guilds/${guildId}/counting-game`),
  setCountingGame: (guildId: string, config: Partial<CountingGameConfig>) =>
    request<CountingGameConfig>(`/guilds/${guildId}/counting-game`, { method: "PUT", body: JSON.stringify(config) }),

  getCases: (guildId: string) =>
    request<Array<{ caseNumber: number; userId: string; action: string; reason: string | null; moderatorId: string; createdAt: string }>>(
      `/guilds/${guildId}/cases`
    ),
  deleteCase: (guildId: string, caseNumber: number) =>
    request(`/guilds/${guildId}/cases/${caseNumber}`, { method: "DELETE" }),

  getReports: (guildId: string) =>
    request<
      Array<{
        id: string;
        reportNumber: number | null;
        reporterId: string;
        reportedUserId: string;
        reason: string;
        status: string;
        channelId: string | null;
        claimedById: string | null;
        closedAt: string | null;
        transcript: Array<{ authorId: string; authorTag: string; content: string; attachmentUrls: string[]; at: string }>;
        createdAt: string;
      }>
    >(`/guilds/${guildId}/reports`),
  purgeReports: (guildId: string) => request<{ deleted: number }>(`/guilds/${guildId}/reports`, { method: "DELETE" }),

  getReportSettings: (guildId: string) => request<ReportSettingsRow>(`/guilds/${guildId}/report-settings`),
  setReportSettings: (guildId: string, body: Partial<ReportSettingsRow>) =>
    request<ReportSettingsRow>(`/guilds/${guildId}/report-settings`, { method: "PUT", body: JSON.stringify(body) }),

  getPartnerships: (guildId: string) =>
    request<Array<{ id: string; partnerName: string; partnerInvite: string | null; type: string; since: string }>>(
      `/guilds/${guildId}/partnerships`
    ),
  addPartnership: (guildId: string, body: { partnerName: string; partnerInvite?: string; type: string }) =>
    request(`/guilds/${guildId}/partnerships`, { method: "POST", body: JSON.stringify(body) }),
  deletePartnership: (guildId: string, id: string) => request(`/guilds/${guildId}/partnerships/${id}`, { method: "DELETE" }),

  getPermWatch: (guildId: string) => request<{ guildId: string; alertChannelId: string | null }>(`/guilds/${guildId}/perm-watch`),
  setPermWatch: (guildId: string, alertChannelId: string) =>
    request(`/guilds/${guildId}/perm-watch`, { method: "PUT", body: JSON.stringify({ alertChannelId }) }),

  getChannelLocks: (guildId: string) => request<ChannelLockRow[]>(`/guilds/${guildId}/channel-locks`),
  addChannelLock: (guildId: string, channelId: string, input: ChannelLockInput) =>
    request<ChannelLockRow>(`/guilds/${guildId}/channel-locks`, { method: "POST", body: JSON.stringify({ channelId, ...input }) }),
  updateChannelLock: (guildId: string, id: string, input: ChannelLockInput) =>
    request<ChannelLockRow>(`/guilds/${guildId}/channel-locks/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteChannelLock: (guildId: string, id: string) => request(`/guilds/${guildId}/channel-locks/${id}`, { method: "DELETE" }),

  getErrors: (guildId: string) => request<ErrorLogRow[]>(`/guilds/${guildId}/errors`),
  clearErrors: (guildId: string) => request(`/guilds/${guildId}/errors`, { method: "DELETE" }),
  reportPageCrash: (guildId: string, body: { message: string; stack?: string; page: string }) => request(`/guilds/${guildId}/errors/page`, { method: "POST", body: JSON.stringify(body) }),

  getAlertSettings: (guildId: string) => request<AlertSettingsRow>(`/guilds/${guildId}/alert-settings`),
  updateAlertSettings: (guildId: string, input: Partial<AlertSettingsRow>) =>
    request<AlertSettingsRow>(`/guilds/${guildId}/alert-settings`, { method: "PUT", body: JSON.stringify(input) }),

  getWarnEscalationSettings: (guildId: string) => request<WarnEscalationSettingsRow>(`/guilds/${guildId}/warn-escalation`),
  updateWarnEscalationSettings: (guildId: string, input: Partial<WarnEscalationSettingsRow>) =>
    request<WarnEscalationSettingsRow>(`/guilds/${guildId}/warn-escalation`, { method: "PUT", body: JSON.stringify(input) }),

  getPrestigeSettings: (guildId: string) => request<PrestigeSettingsRow>(`/guilds/${guildId}/prestige-settings`),
  updatePrestigeSettings: (guildId: string, input: Partial<PrestigeSettingsRow>) =>
    request<PrestigeSettingsRow>(`/guilds/${guildId}/prestige-settings`, { method: "PUT", body: JSON.stringify(input) }),

  getBumpReminderSettings: (guildId: string) => request<BumpReminderSettingsRow>(`/guilds/${guildId}/bump-reminder`),
  sendBumpStatusNow: (guildId: string, lastBumpAt?: string | null) =>
    request<{ ok: boolean; stage?: string }>(`/guilds/${guildId}/bump-reminder/send`, { method: "POST", body: JSON.stringify({ lastBumpAt: lastBumpAt ?? null }) }),
  updateBumpReminderSettings: (guildId: string, input: Partial<BumpReminderSettingsRow>) =>
    request<BumpReminderSettingsRow>(`/guilds/${guildId}/bump-reminder`, { method: "PUT", body: JSON.stringify(input) }),

  getRulesGateSettings: (guildId: string) => request<RulesGateSettingsRow>(`/guilds/${guildId}/rules-gate-settings`),
  updateRulesGateSettings: (guildId: string, input: Partial<RulesGateSettingsRow>) =>
    request<RulesGateSettingsRow>(`/guilds/${guildId}/rules-gate-settings`, { method: "PUT", body: JSON.stringify(input) }),
  getRulesGateAgreements: (guildId: string) => request<RulesGateAgreementRow[]>(`/guilds/${guildId}/rules-gate-agreements`),
  purgeRulesGateAgreements: (guildId: string) =>
    request<{ deleted: number }>(`/guilds/${guildId}/rules-gate-agreements`, { method: "DELETE" }),
  bumpRulesGateVersion: (guildId: string) =>
    request<{ newVersion: number; revoked: number }>(`/guilds/${guildId}/rules-gate-settings/bump-version`, { method: "POST" }),
  getRulesGateSections: (guildId: string) => request<RulesGateSectionRow[]>(`/guilds/${guildId}/rules-gate-sections`),
  addRulesGateSection: (guildId: string, input: { label: string; roleId: string }) =>
    request<RulesGateSectionRow>(`/guilds/${guildId}/rules-gate-sections`, { method: "POST", body: JSON.stringify(input) }),
  deleteRulesGateSection: (guildId: string, id: string) =>
    request<{ ok: boolean }>(`/guilds/${guildId}/rules-gate-sections/${id}`, { method: "DELETE" }),

  getConfessionSettings: (guildId: string) => request<ConfessionSettingsRow>(`/guilds/${guildId}/confession-settings`),
  updateConfessionSettings: (guildId: string, input: Partial<ConfessionSettingsRow>) =>
    request<ConfessionSettingsRow>(`/guilds/${guildId}/confession-settings`, { method: "PUT", body: JSON.stringify(input) }),

  getSocialsOverlay: (guildId: string) => request<SocialsOverlaySettings>(`/guilds/${guildId}/socials-overlay`),
  saveSocialsOverlay: (guildId: string, input: SocialsOverlaySettings) =>
    request<SocialsOverlaySettings>(`/guilds/${guildId}/socials-overlay`, { method: "PUT", body: JSON.stringify(input) }),
  postSocials: (guildId: string) => request<{ url: string; settings: SocialsOverlaySettings }>(`/guilds/${guildId}/socials-overlay/post`, { method: "POST" }),
  removeSocialsPost: (guildId: string) => request<SocialsOverlaySettings>(`/guilds/${guildId}/socials-overlay/post`, { method: "DELETE" }),
  getMoneyCounter: (guildId: string) => request<MoneyCounterSettings>(`/guilds/${guildId}/money-counter`),
  saveMoneyCounter: (guildId: string, input: MoneyCounterSettings) =>
    request<MoneyCounterSettings>(`/guilds/${guildId}/money-counter`, { method: "PUT", body: JSON.stringify(input) }),
  changeMoney: (guildId: string, change: { add: number } | { set: number }) =>
    request<MoneyCounterSettings>(`/guilds/${guildId}/money-counter/amount`, { method: "POST", body: JSON.stringify(change) }),
  getOverlayVisibility: (guildId: string) => request<Record<string, boolean>>(`/guilds/${guildId}/overlay-visibility`),
  setOverlayShown: (guildId: string, id: string, on: boolean) =>
    request<Record<string, boolean>>(`/guilds/${guildId}/overlay-visibility`, { method: "POST", body: JSON.stringify({ id, on }) }),
  getOverlayCycle: (guildId: string) => request<OverlayCycle>(`/guilds/${guildId}/overlay-cycle`),
  saveOverlayCycle: (guildId: string, input: OverlayCycle) => request<OverlayCycle>(`/guilds/${guildId}/overlay-cycle`, { method: "PUT", body: JSON.stringify(input) }),
  setCycleMode: (guildId: string, id: string, mode: CycleMode) =>
    request<{ cycle: OverlayCycle; visibility: Record<string, boolean> }>(`/guilds/${guildId}/overlay-cycle/mode`, { method: "POST", body: JSON.stringify({ id, mode }) }),
  getChatCommands: (guildId: string) => request<ChatCommandsData>(`/guilds/${guildId}/chat-commands`),
  saveChatCommands: (guildId: string, config: Omit<ChatCommandsData["config"], "runKey">) => request<{ config: ChatCommandsData["config"] }>(`/guilds/${guildId}/chat-commands`, { method: "PUT", body: JSON.stringify(config) }),
  saveChatCommandsState: (guildId: string, state: ChatCommandsData["state"]) => request<{ state: ChatCommandsData["state"] }>(`/guilds/${guildId}/chat-commands/state`, { method: "PUT", body: JSON.stringify(state) }),
  newChatCommandsKey: (guildId: string) => request<{ config: ChatCommandsData["config"] }>(`/guilds/${guildId}/chat-commands/new-key`, { method: "POST" }),
  uploadChatSound: (guildId: string, file: File) => uploadFile(`/guilds/${guildId}/chat-commands/sound`, file) as Promise<{ url: string; name: string }>,
  runChatCommand: (guildId: string, name: string, args = "") => request<{ ok: boolean; message: string }>(`/guilds/${guildId}/chat-commands/run`, { method: "POST", body: JSON.stringify({ name, args }) }),
  getTool: (guildId: string, kind: string) => request<ToolRowData>(`/guilds/${guildId}/tool/${kind}`),
  saveTool: (guildId: string, kind: string, settings: ToolRowData["settings"]) => request<ToolRowData>(`/guilds/${guildId}/tool/${kind}`, { method: "PUT", body: JSON.stringify({ settings }) }),
  toolAction: (guildId: string, kind: string, action: Record<string, unknown>) => request<ToolRowData>(`/guilds/${guildId}/tool/${kind}/action`, { method: "POST", body: JSON.stringify(action) }),
  uploadToolMedia: (guildId: string, kind: string, file: File) => uploadFile(`/guilds/${guildId}/tool/${kind}/media`, file) as Promise<{ url: string; video: boolean }>,
  getOverlay: (guildId: string, kind: string) => request<OverlaySettings>(`/guilds/${guildId}/overlay/${kind}`),
  saveOverlay: (guildId: string, kind: string, input: OverlaySettings) => request<OverlaySettings>(`/guilds/${guildId}/overlay/${kind}`, { method: "PUT", body: JSON.stringify(input) }),
  overlayAction: (guildId: string, kind: string, action: Record<string, unknown>) =>
    request<OverlaySettings>(`/guilds/${guildId}/overlay/${kind}/action`, { method: "POST", body: JSON.stringify(action) }),
  getKdCounter: (guildId: string) => request<KdCounterSettings>(`/guilds/${guildId}/kd-counter`),
  saveKdCounter: (guildId: string, input: KdCounterSettings) => request<KdCounterSettings>(`/guilds/${guildId}/kd-counter`, { method: "PUT", body: JSON.stringify(input) }),
  changeKd: (guildId: string, change: { stat: "kills" | "deaths"; add: number } | { stat: "kills" | "deaths" | "both"; set: number }) =>
    request<KdCounterSettings>(`/guilds/${guildId}/kd-counter/change`, { method: "POST", body: JSON.stringify(change) }),
  getMilestoneSettings: (guildId: string) => request<MilestoneSettingsRow>(`/guilds/${guildId}/milestone-settings`),
  updateMilestoneSettings: (guildId: string, input: Partial<MilestoneSettingsRow>) =>
    request<MilestoneSettingsRow>(`/guilds/${guildId}/milestone-settings`, { method: "PUT", body: JSON.stringify(input) }),

  getSuggestionAnalyticsSettings: (guildId: string) => request<SuggestionAnalyticsSettingsRow>(`/guilds/${guildId}/suggestion-analytics`),
  updateSuggestionAnalyticsSettings: (guildId: string, input: Partial<SuggestionAnalyticsSettingsRow>) =>
    request<SuggestionAnalyticsSettingsRow>(`/guilds/${guildId}/suggestion-analytics`, { method: "PUT", body: JSON.stringify(input) }),

  getAppealSettings: (guildId: string) => request<AppealSettingsRow>(`/guilds/${guildId}/appeal-settings`),
  updateAppealSettings: (guildId: string, input: Partial<AppealSettingsRow>) =>
    request<AppealSettingsRow>(`/guilds/${guildId}/appeal-settings`, { method: "PUT", body: JSON.stringify(input) }),
  getAppeals: (guildId: string) => request<AppealRow[]>(`/guilds/${guildId}/appeals`),

  getModDigestSettings: (guildId: string) => request<ModDigestSettingsRow>(`/guilds/${guildId}/mod-digest-settings`),
  updateModDigestSettings: (guildId: string, input: Partial<ModDigestSettingsRow>) =>
    request<ModDigestSettingsRow>(`/guilds/${guildId}/mod-digest-settings`, { method: "PUT", body: JSON.stringify(input) }),
  sendModDigestNow: (guildId: string) => request<{ ok: boolean }>(`/guilds/${guildId}/mod-digest-settings/send-now`, { method: "POST" }),

  getWeeklyRecapSettings: (guildId: string) => request<WeeklyRecapSettingsRow>(`/guilds/${guildId}/weekly-recap-settings`),
  updateWeeklyRecapSettings: (guildId: string, input: Partial<WeeklyRecapSettingsRow>) =>
    request<WeeklyRecapSettingsRow>(`/guilds/${guildId}/weekly-recap-settings`, { method: "PUT", body: JSON.stringify(input) }),
  sendWeeklyRecapTest: (guildId: string) => request<{ ok: boolean }>(`/guilds/${guildId}/weekly-recap-settings/send-test`, { method: "POST" }),

  getVoiceActivity: (guildId: string) => request<VoiceActivityRow[]>(`/guilds/${guildId}/voice-activity`),
  getAchievements: (guildId: string) => request<AchievementRow[]>(`/guilds/${guildId}/achievements`),
  getChangelog: () => request<ChangelogEntryRow[]>(`/changelog`),
  getChangelogUnseenCount: () => request<{ count: number }>(`/changelog/unseen-count`),
  markChangelogSeen: () => request<{ userId: string }>(`/changelog/mark-seen`, { method: "POST" }),
  addChangelogEntry: (title: string, description: string) =>
    request<ChangelogEntryRow>(`/changelog`, { method: "POST", body: JSON.stringify({ title, description }) }),
  updateChangelogEntry: (id: string, input: Partial<{ title: string; description: string }>) =>
    request<ChangelogEntryRow>(`/changelog/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteChangelogEntry: (id: string) => request(`/changelog/${id}`, { method: "DELETE" }),

  getAchievementSettings: (guildId: string) => request<AchievementSettingsRow>(`/guilds/${guildId}/achievement-settings`),
  setAchievementSettings: (guildId: string, input: Partial<AchievementSettingsRow>) =>
    request<AchievementSettingsRow>(`/guilds/${guildId}/achievement-settings`, { method: "PATCH", body: JSON.stringify(input) }),
  getCustomAchievements: (guildId: string) => request<CustomAchievementRow[]>(`/guilds/${guildId}/custom-achievements`),
  addCustomAchievement: (guildId: string, input: CustomAchievementInput) =>
    request<CustomAchievementRow>(`/guilds/${guildId}/custom-achievements`, { method: "POST", body: JSON.stringify(input) }),
  deleteCustomAchievement: (guildId: string, id: string) => request(`/guilds/${guildId}/custom-achievements/${id}`, { method: "DELETE" }),

  getBotConfig: () => request<BotConfigRow>("/bot-config"),
  setBotConfig: (input: BotConfigInput) =>
    request<{ config: BotConfigRow; errors: string[] }>("/bot-config", { method: "PUT", body: JSON.stringify(input) }),
};

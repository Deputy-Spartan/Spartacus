"use client";

// Shared state for the phone app's tabs (filled in by Shell.tsx).
import { createContext, useContext } from "react";
import { NAV_SECTIONS, NAV_MODULE_KEYS, tierForPath, type PlanTier, type GuildPlanState } from "@spartacus/shared";
import type { ModuleState, LiveStrip, TicketCounts, ApplicationCounts } from "../../lib/api";

export type Tab = "home" | "inbox" | "post" | "mods" | "more";
export type InboxBox = "tickets" | "reports" | "appeals" | "apps";
export type PostKind = "ann" | "event" | "give" | "poll" | "sticky" | "saved";
export type MorePageKind = "plan" | "errors" | "alerts";
export type View = { kind: "item"; box: InboxBox; id: string } | { kind: "compose"; type: PostKind } | { kind: "page"; page: MorePageKind };

export interface Guild {
  id: string;
  name: string;
  icon: string | null;
  botInstalled: boolean;
  owner: boolean;
  members?: number | null;
}

export interface ModuleMeta {
  href: string;
  label: string;
  icon: string;
  moduleKey?: string;
  section: string;
  hue: number;
  tier: PlanTier | null;
}

export const SECTION_HUE: Record<string, number> = { Safety: 356, Community: 217, Streaming: 268, "Fun & Rewards": 36, "Posts & Stats": 188 };

// Every dashboard page that belongs to a group, with its colour and plan.
export const MODULE_LIST: ModuleMeta[] = NAV_SECTIONS.filter((s) => s.section).flatMap((s) =>
  s.items.map((i, ii) => ({
    href: i.href,
    label: i.label,
    icon: i.icon,
    moduleKey: i.moduleKey,
    section: s.section!,
    hue: (SECTION_HUE[s.section!] ?? 215) + ((ii % 4) - 1.5) * 9,
    tier: tierForPath(i.href, (h) => NAV_MODULE_KEYS[h]),
  }))
);

export interface AppCtx {
  guildId: string;
  guild: Guild | null;
  guilds: Guild[];
  isOwner: boolean;
  modules: Record<string, ModuleState> | null;
  plan: GuildPlanState | null;
  live: LiveStrip | null;
  tickets: TicketCounts | null;
  apps: ApplicationCounts | null;
  newReports: number;
  newAppeals: number;
  setModuleOn: (key: string, on: boolean) => Promise<void>;
  locked: (m: ModuleMeta) => boolean;
  tierName: (t: PlanTier) => string;
  go: (tab: Tab) => void;
  open: (v: View) => void;
  back: () => void;
  openPage: (href: string) => void;
  say: (text: string) => void;
  inboxBox: InboxBox;
  setInboxBox: (b: InboxBox) => void;
  refreshKey: number;
}

export const Ctx = createContext<AppCtx | null>(null);
export function useApp() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useApp outside Shell");
  return c;
}

"use client";

// The phone app's frame: top bar, 5 tabs, pages that slide in with a back
// button, the server switcher and toasts. Each tab lives in its own file.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { TIER_INFO, type GuildPlanState } from "@spartacus/shared";
import { api, type ModuleState, type LiveStrip, type TicketCounts, type ApplicationCounts } from "../../lib/api";
import { rememberLastGuild } from "../../lib/lastGuild";
import { Ctx, type AppCtx, type Guild, type InboxBox, type Tab, type View } from "./context";
import { Sheet, Row } from "./ui";
import { HomeTab } from "./HomeTab";
import { InboxTab, InboxItem } from "./InboxTab";
import { PostTab, Composer } from "./PostTab";
import { ModulesTab } from "./ModulesTab";
import { MoreTab, MorePage } from "./MoreTab";

const ICON: Record<Exclude<Tab, "post">, string> = {
  home: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 3h6l1-3h5",
  mods: "M5 3h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM16 3h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM5 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2zM16 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2z",
  more: "M5 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM12 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM19 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z",
};
const TABS: Array<[Tab, string]> = [
  ["home", "Home"],
  ["inbox", "Inbox"],
  ["post", "Post"],
  ["mods", "Modules"],
  ["more", "More"],
];
const TAB_TITLE: Record<Tab, string> = { home: "Home", inbox: "Inbox", post: "Post", mods: "Modules", more: "More" };

function GuildIcon({ g, lg }: { g: Guild | null; lg?: boolean }) {
  return (
    <span className={`ma-gi ${lg ? "lg" : ""}`}>
      {g?.icon ? (
        <img src={`https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=96`} alt="" />
      ) : (
        (g?.name ?? "?")
          .split(/\s+/)
          .map((w) => w[0])
          .join("")
          .slice(0, 2)
          .toUpperCase()
      )}
    </span>
  );
}

export function Shell({ guildId }: { guildId: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("home");
  const [stack, setStack] = useState<View[]>([]);
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [isOwner, setIsOwner] = useState(false);
  const [modules, setModules] = useState<Record<string, ModuleState> | null>(null);
  const [plan, setPlan] = useState<GuildPlanState | null>(null);
  const [live, setLive] = useState<LiveStrip | null>(null);
  const [tickets, setTickets] = useState<TicketCounts | null>(null);
  const [apps, setApps] = useState<ApplicationCounts | null>(null);
  const [newReports, setNewReports] = useState(0);
  const [newAppeals, setNewAppeals] = useState(0);
  const [inboxBox, setInboxBox] = useState<InboxBox>("tickets");
  const [toast, setToast] = useState<string | null>(null);
  const [switcher, setSwitcher] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const bodyRef = useRef<HTMLDivElement>(null);

  // Opening from a full dashboard page ("‹ App") lands on the tab you came from.
  useEffect(() => {
    const h = window.location.hash.slice(1) as Tab;
    if (TABS.some(([t]) => t === h)) setTab(h);

    rememberLastGuild(guildId);

  }, [guildId]);

  const load = useCallback(() => {
    api.getModules(guildId).then(setModules).catch(() => null);
    api.getGuildPlan(guildId).then(setPlan).catch(() => null);
    api.getLiveStrip(guildId).then(setLive).catch(() => null);
    api.getTicketCounts(guildId).then(setTickets).catch(() => null);
    api.getApplicationCounts(guildId).then(setApps).catch(() => null);
    api
      .getReports(guildId)
      .then((r) => setNewReports(r.filter((x) => !x.closedAt && x.status !== "CLOSED").length))
      .catch(() => null);
    api
      .getAppeals(guildId)
      .then((r) => setNewAppeals(r.filter((x) => x.status === "PENDING").length))
      .catch(() => null);
    setRefreshKey((k) => k + 1);
  }, [guildId]);

  useEffect(() => {
    api
      .getAccessStatus()
      .then((s) => setIsOwner(s.status === "owner"))
      .catch(() => null);
    api
      .getGuilds()
      .then((g) => setGuilds(g as Guild[]))
      .catch(() => null);
    load();
    // Fresh numbers whenever the app comes back to the front, and every 2 minutes while open.
    const onShow = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onShow);
    const t = setInterval(onShow, 120_000);
    return () => {
      document.removeEventListener("visibilitychange", onShow);
      clearInterval(t);
    };
  }, [load]);

  const say = useCallback((text: string) => {
    setToast(text);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2200);
  }, []);

  const guild = guilds.find((g) => g.id === guildId) ?? null;

  const ctx: AppCtx = useMemo(
    () => ({
      guildId,
      guild,
      guilds,
      isOwner,
      modules,
      plan,
      live,
      tickets,
      apps,
      newReports,
      newAppeals,
      async setModuleOn(key, on) {
        setModules((m) => (m ? { ...m, [key]: { ...(m[key] ?? { config: null }), enabled: on } } : m));
        try {
          await api.setModule(guildId, key, on);
          say(on ? "Turned on" : "Turned off");
        } catch (e) {
          setModules((m) => (m ? { ...m, [key]: { ...(m[key] ?? { config: null }), enabled: !on } } : m));
          say(e instanceof Error ? e.message : "Couldn't change it");
        }
      },
      locked: (m) => !!(plan?.enforced && m.tier && !plan.tiers.includes(m.tier)),
      tierName: (t) => TIER_INFO[t]?.name ?? t,
      go(t) {
        setTab(t);
        setStack([]);
        history.replaceState(null, "", `#${t}`);
        bodyRef.current?.scrollTo(0, 0);
      },
      open(v) {
        setStack((s) => [...s, v]);
        bodyRef.current?.scrollTo(0, 0);
      },
      back() {
        setStack((s) => s.slice(0, -1));
      },
      openPage(href) {
        // Full dashboard pages show a "‹ App" button back to this tab.
        try {
          sessionStorage.setItem("spartacus_from_app", `/app/${guildId}#${tab}`);
        } catch {}
        router.push(`/dashboard/${guildId}${href}`);
      },
      say,
      inboxBox,
      setInboxBox,
      refreshKey,
    }),
    [guildId, guild, guilds, isOwner, modules, plan, live, tickets, apps, newReports, newAppeals, say, router, inboxBox, refreshKey, tab]
  );

  const view = stack[stack.length - 1];
  const inboxCount = (tickets?.open ?? 0) + newReports + newAppeals + (apps?.pending ?? 0);

  let title = TAB_TITLE[tab];
  let content: ReactNode;
  if (view?.kind === "item") {
    title = "Inbox";
    content = <InboxItem box={view.box} id={view.id} />;
  } else if (view?.kind === "compose") {
    title = "Post";
    content = <Composer type={view.type} />;
  } else if (view?.kind === "page") {
    title = { plan: "Plan", errors: "Errors", alerts: "Phone alerts" }[view.page];
    content = <MorePage page={view.page} />;
  } else {
    content = { home: <HomeTab />, inbox: <InboxTab />, post: <PostTab />, mods: <ModulesTab />, more: <MoreTab openSwitcher={() => setSwitcher(true)} /> }[tab];
  }

  return (
    <Ctx.Provider value={ctx}>
      <div className="ma">
        {view ? (
          <div className="ma-top sub">
            <button type="button" className="ma-bk" onClick={ctx.back}>
              ‹ Back
            </button>
            <h1>{title}</h1>
            <span style={{ minWidth: 72 }} />
          </div>
        ) : (
          <div className="ma-top">
            <h1>{title}</h1>
            <button type="button" className="ma-srv" onClick={() => setSwitcher(true)}>
              <GuildIcon g={guild} />
              <span>{guild?.name ?? "Server"}</span>
            </button>
          </div>
        )}
        <div className="ma-body" ref={bodyRef}>
          <div className={view ? "ma-slide" : ""} key={stack.length + tab}>
            {content}
          </div>
        </div>
        {toast && <div className="ma-toast" role="status">{toast}</div>}
        <nav className="ma-tabs" aria-label="Tabs">
          {TABS.map(([t, label]) => (
            <button type="button" key={t} className={tab === t ? "on" : ""} onClick={() => ctx.go(t)} aria-current={tab === t ? "page" : undefined}>
              {t === "post" ? (
                <span className="ma-plus">
                  <svg viewBox="0 0 24 24">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </span>
              ) : (
                <svg viewBox="0 0 24 24">
                  <path d={ICON[t]} />
                </svg>
              )}
              {label}
              {t === "inbox" && inboxCount > 0 && <span className="ma-dot">{inboxCount > 99 ? "99+" : inboxCount}</span>}
            </button>
          ))}
        </nav>
        {switcher && (
          <Sheet title="Your servers" onClose={() => setSwitcher(false)}>
            {guilds
              .filter((g) => g.botInstalled)
              .map((g) => (
                <Row
                  key={g.id}
                  icon={<GuildIcon g={g} lg />}
                  title={g.name}
                  sub={g.members ? `${g.members.toLocaleString()} members` : undefined}
                  right={g.id === guildId ? <span style={{ color: "var(--steel)", fontWeight: 700 }}>✓</span> : undefined}
                  onClick={() => {
                    setSwitcher(false);
                    if (g.id !== guildId) router.push(`/app/${g.id}#${tab}`);
                  }}
                />
              ))}
            <a className="ma-btn ghost" style={{ marginTop: 10 }} href="/dashboard">
              ＋ Add Spartacus to a server
            </a>
          </Sheet>
        )}
      </div>
    </Ctx.Provider>
  );
}

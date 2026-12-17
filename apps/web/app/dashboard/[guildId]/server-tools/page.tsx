"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SERVER_TOOL_TABS, TOOL_NAMES } from "@spartacus/shared";
import { api, type EmbedCreatorPresetRow } from "../../../../lib/api";
import { EmbeddedPage } from "../../../../components/ui/EmbeddedPage";
import { EmbedToolsTab } from "../../../../components/embedCreator/EmbedToolsTab";
import ChannelTools from "../../../../components/server-tools/ChannelTools";
import VoiceTools from "../../../../components/server-tools/VoiceTools";
import AnnouncementTools from "../../../../components/server-tools/AnnouncementTools";
import ForumTools from "../../../../components/server-tools/ForumTools";
import RoleTools from "../../../../components/server-tools/RoleTools";
import MessageTools from "../../../../components/server-tools/MessageTools";
import PollTools from "../../../../components/server-tools/PollTools";
import CommandRules from "../../../../components/server-tools/CommandRules";
import ServerUpkeep from "../../../../components/server-tools/ServerUpkeep";
import { ToolGuide } from "../../../../components/server-tools/ToolGuide";

// All 100 server tools on one page: a tab per group. Switching tabs doesn't
// load a new page; the open tab is kept in the link (?tab=voice) so links,
// bookmarks and the old page addresses (redirected in next.config.js) open it.

type Params = { params: { guildId: string } };

function EmbedsTab({ guildId }: { guildId: string }) {
  const [presets, setPresets] = useState<EmbedCreatorPresetRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .getEmbedCreatorPresets(guildId)
      .then(setPresets)
      .catch((e) => setError((e as Error).message));
  }, [guildId]);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <p className="text-slate-400 flex-1 min-w-[240px]">
          Brand colors, self-updating boards, page-flip guides and live
          variables. Import JSON, screenshots, test DMs, history and form
          buttons are in the Embed Creator itself.
        </p>
        <Link
          href={`/dashboard/${guildId}/embed-creator`}
          className="rounded-lg border border-neon-blue/40 bg-neon-blue/20 text-neon-blue px-4 py-2.5 text-sm font-semibold"
        >
          Open Embed Creator
        </Link>
      </div>
      {error ? (
        <p className="text-rose-400">{error}</p>
      ) : presets ? (
        <EmbedToolsTab guildId={guildId} presets={presets} />
      ) : (
        <p className="text-slate-400">Loading…</p>
      )}
    </div>
  );
}

const PANELS: Record<string, (p: Params) => JSX.Element> = {
  channels: ChannelTools,
  voice: VoiceTools,
  announce: AnnouncementTools,
  forums: ForumTools,
  roles: RoleTools,
  messages: MessageTools,
  embeds: ({ params }) => <EmbedsTab guildId={params.guildId} />,
  polls: PollTools,
  commands: CommandRules,
  upkeep: ServerUpkeep,
};

export default function ServerToolsPage({ params }: Params) {
  const guildId = params.guildId;
  const [tab, setTabState] = useState(SERVER_TOOL_TABS[0].key);
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [needs, setNeeds] = useState<Record<string, string[]>>({});
  const [guide, setGuideState] = useState(false);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get("tab");
    if (t && SERVER_TOOL_TABS.some((x) => x.key === t)) setTabState(t);
    if (sp.get("guide") === "1") setGuideState(true);
  }, []);
  // What's switched on and what still needs setting up: fresh when a tab
  // opens and shortly after any save, so the notes keep up as you fill things in.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () =>
      api
        .getToolsStatus(guildId)
        .then((s) => {
          setOn(s.on);
          setNeeds(s.needs);
        })
        .catch(() => null);
    const soon = () => {
      clearTimeout(timer);
      timer = setTimeout(load, 800);
    };
    load();
    window.addEventListener("spartacus:saved", soon);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("spartacus:saved", soon);
    };
  }, [guildId, tab]);

  // The open tab and whether the setup guide is showing, kept in the link.
  function remember(t: string, g: boolean) {
    const url = new URL(window.location.href);
    url.searchParams.set("tab", t);
    if (g) url.searchParams.set("guide", "1");
    else url.searchParams.delete("guide");
    window.history.replaceState(null, "", url.toString());
  }
  function setTab(t: string) {
    setTabState(t);
    setGuideState(false);
    remember(t, false);
  }
  function setGuide(g: boolean) {
    setGuideState(g);
    remember(tab, g);
    window.scrollTo({ top: 0 });
  }

  const index = Math.max(
    0,
    SERVER_TOOL_TABS.findIndex((t) => t.key === tab),
  );
  const Panel = PANELS[SERVER_TOOL_TABS[index].key];
  const count = (tools: string[]) => tools.filter((k) => on[k]).length;
  const missing = (tools: string[]) => tools.filter((k) => needs[k]?.length);
  const openNeeds = missing(SERVER_TOOL_TABS[index].tools);
  const total = SERVER_TOOL_TABS.reduce((n, t) => n + count(t.tools), 0);

  return (
    <div>
      <div className="flex flex-wrap items-start gap-x-6 gap-y-2 mb-5">
        <div className="flex items-start gap-3.5 flex-1 min-w-0">
          <span className="text-4xl leading-none mt-0.5" aria-hidden="true">
            🧰
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold mb-1">Server Tools</h1>
            <p className="text-slate-400">
              All 100 tools in one place. Pick a group below; nothing reloads.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-400">
            {total} turned on
          </span>
          <button
            type="button"
            aria-pressed={guide}
            onClick={() => setGuide(!guide)}
            className={`rounded-lg border px-3.5 py-2 text-sm font-semibold transition-colors ${guide ? "border-amber-400 bg-amber-400 text-black" : "border-amber-400/40 bg-amber-400/10 text-amber-300 hover:bg-amber-400/20"}`}
          >
            {guide ? "✕ Close guide" : "📖 Setup guide"}
          </button>
        </div>
      </div>

      <div className="sticky top-0 z-20 -mx-1 mb-5 bg-base-950/90 px-1 py-2 backdrop-blur">
        <div className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.03] p-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div
            role="tablist"
            aria-label="Tool groups"
            className="relative grid min-w-[940px]"
            style={{
              gridTemplateColumns: `repeat(${SERVER_TOOL_TABS.length}, minmax(0, 1fr))`,
            }}
          >
            <span
              aria-hidden="true"
              className={`sp-tab-slider absolute inset-y-0 rounded-xl bg-neon-blue/10 ring-1 ring-inset ring-neon-blue${guide ? " opacity-0" : ""}`}
              style={{
                left: `${(index * 100) / SERVER_TOOL_TABS.length}%`,
                width: `${100 / SERVER_TOOL_TABS.length}%`,
              }}
            />
            {SERVER_TOOL_TABS.map((t) => {
              const active = t.key === tab && !guide;
              const n = count(t.tools);
              const unset = missing(t.tools).length;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  id={`tab-${t.key}`}
                  aria-selected={active}
                  aria-controls="server-tools-panel"
                  onClick={() => setTab(t.key)}
                  className={`relative flex h-14 flex-col items-center justify-center gap-0.5 px-1 transition-colors ${active ? "text-neon-blue" : "text-slate-300 hover:text-white"}`}
                >
                  <span
                    key={active ? "on" : "off"}
                    className={`whitespace-nowrap text-sm ${active ? "sp-tab-pop font-bold" : "font-medium"}`}
                  >
                    <span aria-hidden="true">{t.icon}</span> {t.tab}
                  </span>
                  <span className="flex items-center gap-1 text-[11px] text-slate-500">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${unset ? "bg-amber-400" : n ? "bg-emerald-400" : "bg-slate-600"}`}
                    />
                    {unset ? `${n} on · ${unset} to fix` : `${n} on`}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {guide ? (
        <div key="guide" className="sp-tab-in">
          <h2 className="text-xl font-bold mb-1">
            📖 How to set up every tool
          </h2>
          <p className="text-slate-400 mb-5">
            What each tool is for, the steps, and where it lives. Pick a group
            or search; tap Open on a group to go to its settings.
          </p>
          <ToolGuide startTab={tab} onOpenTab={setTab} />
        </div>
      ) : (
        <>
          {openNeeds.length > 0 && (
            <div
              role="status"
              className="mb-5 rounded-xl border border-amber-400/30 bg-amber-400/5 p-4"
            >
              <p className="text-sm font-semibold text-amber-300 mb-2">
                {openNeeds.length === 1
                  ? "1 tool is switched on but can't work yet"
                  : `${openNeeds.length} tools are switched on but can't work yet`}
              </p>
              <ul className="space-y-1 text-sm text-slate-200">
                {openNeeds.map((k) => (
                  <li key={k}>
                    <b>{TOOL_NAMES[k] ?? k}:</b> {needs[k].join(" · ")}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div
            key={tab}
            id="server-tools-panel"
            role="tabpanel"
            aria-labelledby={`tab-${tab}`}
            className="sp-tab-in"
          >
            <EmbeddedPage>
              <Panel params={params} />
            </EmbeddedPage>
          </div>
        </>
      )}
    </div>
  );
}

"use client";

// Every module in the dashboard's 5 groups, with a switch each. Tapping a
// module opens its full settings page (with "‹ App" to come back).
import { useState } from "react";
import { useApp, MODULE_LIST, SECTION_HUE } from "./context";
import { Tile, Switch, Skeleton } from "./ui";

const SECTIONS = Array.from(new Set(MODULE_LIST.map((m) => m.section)));
const SECTION_ICON: Record<string, string> = { Safety: "🛡️", Community: "👋", Streaming: "🔴", "Fun & Rewards": "🎁", "Posts & Stats": "📢" };

export function ModulesTab() {
  const app = useApp();
  const [filter, setFilter] = useState<"on" | "all">("on");
  const [q, setQ] = useState("");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const mods = app.modules;
  const isOn = (key?: string) => !!key && !!mods?.[key]?.enabled;
  const onCount = MODULE_LIST.filter((m) => isOn(m.moduleKey)).length;
  const query = q.trim().toLowerCase();
  const showAll = filter === "all" || !!query;

  if (!mods) return <Skeleton rows={6} />;

  const groups = SECTIONS.map((s) => ({
    s,
    items: MODULE_LIST.filter((m) => m.section === s && (showAll || isOn(m.moduleKey)) && (!query || m.label.toLowerCase().includes(query))),
  })).filter((g) => g.items.length);

  return (
    <>
      <label className="ma-search">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#a2a8b1" strokeWidth="2" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-4-4" />
        </svg>
        <input placeholder={`Search ${MODULE_LIST.length} pages`} value={q} onChange={(ev) => setQ(ev.target.value)} aria-label="Search modules" />
      </label>
      <div className="ma-seg">
        <button type="button" className={filter === "on" ? "on" : ""} onClick={() => setFilter("on")}>
          On ({onCount})
        </button>
        <button type="button" className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>
          All modules
        </button>
      </div>

      {groups.map(({ s, items }) => {
        const open = !!query || !closed[s];
        return (
          <div key={s}>
            <button type="button" className="ma-grp" onClick={() => setClosed((c) => ({ ...c, [s]: !c[s] }))} aria-expanded={open}>
              <Tile e={SECTION_ICON[s] ?? "📁"} h={SECTION_HUE[s]} size="sm" />
              <b>{s}</b>
              <span>
                {items.length} {open ? "▾" : "▸"}
              </span>
            </button>
            {open && (
              <div className="ma-card">
                {items.map((m) => {
                  const locked = app.locked(m);
                  return (
                    <div className="ma-row" key={m.href}>
                      <button type="button" className="ma-row" style={{ padding: 0, border: 0, minHeight: 0, flex: 1 }} onClick={() => app.openPage(m.href)}>
                        <Tile e={m.icon} h={m.hue} />
                        <span className="ma-t">
                          {m.label} {m.tier && <span className="ma-tag gold">{app.tierName(m.tier)}</span>}
                          {locked && <small>Needs {app.tierName(m.tier!)}</small>}
                        </span>
                      </button>
                      {m.moduleKey ? (
                        <Switch on={isOn(m.moduleKey)} label={m.label} disabled={locked} onChange={(on) => app.setModuleOn(m.moduleKey!, on)} />
                      ) : (
                        <span className="ma-chev">›</span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {!groups.length && <p className="ma-empty">{query ? "No modules match." : "No modules are on yet."}</p>}
      {filter === "on" && !query && (
        <button type="button" className="ma-btn ghost" onClick={() => setFilter("all")}>
          ＋ Add more modules
        </button>
      )}
    </>
  );
}

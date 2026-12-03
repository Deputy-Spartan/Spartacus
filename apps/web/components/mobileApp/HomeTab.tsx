"use client";

import { useEffect, useState } from "react";
import { api, type DashboardActivityEntry } from "../../lib/api";
import { useApp, MODULE_LIST, type InboxBox } from "./context";
import { Tile, Row, Skeleton, ago, LIVE_ART } from "./ui";

const PLATFORM: Record<string, [string, string]> = {
  kick: ["#53fc18", "#0b0b0b"],
  twitch: ["#9146ff", "#fff"],
  youtube: ["#ff0033", "#fff"],
};
const BOXES: Array<[InboxBox, string, string, number]> = [
  ["tickets", "Tickets", "🎟️", 217],
  ["reports", "Reports", "🚩", 356],
  ["appeals", "Appeals", "🙏", 38],
  ["apps", "Applications", "📝", 150],
];

// "PUT /guilds/123/welcome" → the Welcome page.
function pageFor(path: string) {
  const seg = path.split("/").filter(Boolean)[2] ?? "";
  return MODULE_LIST.find((m) => m.href.slice(1) === seg || seg.startsWith(m.href.slice(1)) || m.href.slice(1).startsWith(seg.replace(/-settings$/, "")));
}

export function HomeTab() {
  const app = useApp();
  const [pinned, setPinned] = useState<string[] | null>(null);
  const [activity, setActivity] = useState<DashboardActivityEntry[] | null>(null);

  useEffect(() => {
    api.getPinnedModules(app.guildId).then(setPinned).catch(() => setPinned([]));
    api.getActivity(app.guildId, 8).then(setActivity).catch(() => setActivity([]));
  }, [app.guildId, app.refreshKey]);

  const live = app.live;
  const counts: Record<InboxBox, number> = {
    tickets: app.tickets?.open ?? 0,
    reports: app.newReports,
    appeals: app.newAppeals,
    apps: app.apps?.pending ?? 0,
  };
  const waiting = BOXES.filter(([b]) => counts[b] > 0);

  // Pinned pages first, then the modules that are on.
  const mods = app.modules;
  const shortcuts = [
    ...(pinned ?? []).map((h) => MODULE_LIST.find((m) => m.href === h)).filter(Boolean),
    ...MODULE_LIST.filter((m) => m.moduleKey && mods?.[m.moduleKey]?.enabled && !(pinned ?? []).includes(m.href)),
  ].slice(0, 8) as typeof MODULE_LIST;

  const first = live?.liveNow[0];
  const plat = PLATFORM[first?.platform.toLowerCase() ?? ""] ?? ["#7B99BC", "#10151c"];

  return (
    <>
      {first ? (
        <div className="ma-card pad ma-live">
          <span className="ma-thumb">{LIVE_ART}</span>
          <div style={{ flex: 1 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span className="ma-pulse" />
              <b style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{first.name}</b>
              <span className="ma-plat" style={{ background: plat[0], color: plat[1] }}>
                {first.platform}
              </span>
            </div>
            <div style={{ color: "var(--dim)", fontSize: 13, marginTop: 2 }}>
              {live!.liveNow.length > 1 ? `+${live!.liveNow.length - 1} more live now` : first.friend ? "A stream friend is live" : "Live now"}
            </div>
          </div>
        </div>
      ) : null}

      <div className="ma-stats">
        <button type="button" className="ma-stat" onClick={() => app.openPage("/growth-analytics")}>
          <b>{live?.memberCount != null ? live.memberCount.toLocaleString() : "–"}</b>
          <span>members</span>
          {live?.memberChange != null && live.memberChange !== 0 && (
            <span className={`ma-up ${live.memberChange < 0 ? "down" : ""}`}>
              {live.memberChange > 0 ? "+" : ""}
              {live.memberChange} today
            </span>
          )}
        </button>
        <button type="button" className="ma-stat" onClick={() => app.openPage("/growth-analytics")}>
          <b>{live?.onlineCount != null ? live.onlineCount.toLocaleString() : "–"}</b>
          <span>online now</span>
        </button>
        <button type="button" className="ma-stat" onClick={() => app.go("inbox")}>
          <b>{app.tickets ? app.tickets.open + app.tickets.claimed : "–"}</b>
          <span>open tickets</span>
        </button>
      </div>

      <div className="ma-h">Needs you</div>
      {waiting.length ? (
        <div className="ma-need">
          {waiting.map(([b, label, e, h]) => (
            <button
              type="button"
              key={b}
              className="ma-chip"
              onClick={() => {
                app.setInboxBox(b);
                app.go("inbox");
              }}
            >
              <Tile e={e} h={h} size="sm" />
              {label}
              <b>{counts[b]}</b>
            </button>
          ))}
        </div>
      ) : (
        <div className="ma-card pad" style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <Tile e="✅" h={145} />
          <span style={{ fontSize: 15 }}>All caught up. Nothing is waiting on you.</span>
        </div>
      )}

      <div className="ma-h">
        Your modules
        <button type="button" onClick={() => app.go("mods")}>
          See all
        </button>
      </div>
      {mods ? (
        shortcuts.length ? (
          <div className="ma-grid">
            {shortcuts.map((m) => (
              <button type="button" key={m.href} onClick={() => app.openPage(m.href)}>
                <Tile e={m.icon} h={m.hue} size="lg" />
                {m.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="ma-empty">No modules on yet. Turn some on in Modules.</p>
        )
      ) : (
        <Skeleton rows={2} />
      )}

      <div className="ma-h">Recent changes</div>
      <div className="ma-card">
        {activity == null ? (
          <Skeleton rows={3} />
        ) : activity.length ? (
          activity.map((a) => {
            const page = pageFor(a.path);
            return (
              <Row
                key={a.id}
                icon={<Tile e={page?.icon ?? "⚙️"} h={page?.hue ?? 215} />}
                title={`${a.username} ${a.method === "DELETE" ? "removed something in" : a.method === "POST" ? "added to" : "changed"} ${page?.label ?? "settings"}`}
                right={<span className="ma-when">{ago(a.createdAt)}</span>}
              />
            );
          })
        ) : (
          <p className="ma-empty">No changes yet.</p>
        )}
      </div>
    </>
  );
}

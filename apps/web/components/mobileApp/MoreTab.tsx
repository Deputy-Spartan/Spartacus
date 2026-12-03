"use client";

import { useEffect, useState } from "react";
import { OWNER_NAV_SECTION, TIER_INFO, type PlanTier } from "@spartacus/shared";
import { api, clearToken, type ErrorLogRow } from "../../lib/api";
import { useApp, type MorePageKind } from "./context";
import { Tile, Row, Skeleton, ago } from "./ui";

const OWNER_HUE = [205, 42, 20, 150, 268, 188];

export function MoreTab({ openSwitcher }: { openSwitcher: () => void }) {
  const app = useApp();
  const tiers = app.plan?.tiers ?? [];
  return (
    <>
      <div className="ma-card">
        <Row
          icon={
            <span className="ma-gi lg">
              {app.guild?.icon ? <img src={`https://cdn.discordapp.com/icons/${app.guild.id}/${app.guild.icon}.png?size=96`} alt="" /> : (app.guild?.name ?? "?")[0]}
            </span>
          }
          title={<b>{app.guild?.name ?? "Server"}</b>}
          sub="Tap to switch server"
          onClick={openSwitcher}
        />
      </div>
      <div className="ma-card">
        <Row icon={<Tile e="🔔" h={4} />} title="Phone alerts" sub="Pick what buzzes your phone" onClick={() => app.open({ kind: "page", page: "alerts" })} />
        <Row
          icon={<Tile e="⭐" h={42} />}
          title="Plan"
          sub={app.plan && !app.plan.enforced ? "Everything is unlocked" : tiers.length ? tiers.map((t) => TIER_INFO[t]?.name ?? t).join(" · ") : "Free"}
          onClick={() => app.open({ kind: "page", page: "plan" })}
        />
        <Row icon={<Tile e="⚠️" h={30} />} title="Errors" sub="Things the bot couldn't do" onClick={() => app.open({ kind: "page", page: "errors" })} />
        <Row icon={<Tile e="🏗️" h={217} />} title="Server setup" sub="Build channels, roles and rules" onClick={() => app.openPage("/server-templates")} />
        <Row icon={<Tile e="📊" h={188} />} title="Full dashboard" sub="Every page, like on a computer" onClick={() => app.openPage("")} />
      </div>
      {app.isOwner && (
        <>
          <div className="ma-h">Owner tools</div>
          <div className="ma-card">
            {OWNER_NAV_SECTION.items.map((o, i) => (
              <Row key={o.href} icon={<Tile e={o.icon} h={OWNER_HUE[i % OWNER_HUE.length]} />} title={o.label} onClick={() => app.openPage(o.href)} />
            ))}
          </div>
        </>
      )}
      <div className="ma-card">
        <Row icon={<Tile e="🎨" h={290} />} title="Look and account" sub="Theme and settings for the full dashboard" onClick={() => app.openPage("/account")} />
        <Row
          icon={<Tile e="🚪" h={220} />}
          title="Sign out"
          onClick={() => {
            clearToken();
            window.location.href = "/app";
          }}
        />
      </div>
    </>
  );
}

export function MorePage({ page }: { page: MorePageKind }) {
  if (page === "plan") return <PlanPage />;
  if (page === "errors") return <ErrorsPage />;
  return <AlertsPage />;
}

function PlanPage() {
  const app = useApp();
  const plan = app.plan;
  if (!plan) return <Skeleton rows={3} />;
  const all = Object.keys(TIER_INFO) as PlanTier[];
  return (
    <>
      {!plan.enforced && <p style={{ color: "var(--dim)", fontSize: 14, margin: "0 0 10px" }}>Plans aren't switched on yet, so everything is unlocked.</p>}
      <div className="ma-card">
        {all.map((t, i) => {
          const has = !plan.enforced || plan.tiers.includes(t);
          return (
            <Row
              key={t}
              icon={<Tile e={TIER_INFO[t].icon} h={[42, 280, 200][i % 3]} />}
              title={TIER_INFO[t].name}
              sub={TIER_INFO[t].blurb}
              right={<span className={`ma-tag ${has ? "ok" : "gold"}`}>{has ? "Active" : "Get it"}</span>}
              href={!has && plan.storeUrl ? plan.storeUrl : undefined}
            />
          );
        })}
      </div>
      <button type="button" className="ma-btn ghost" onClick={() => app.openPage("/plans")}>
        Open the Plans page
      </button>
    </>
  );
}

function ErrorsPage() {
  const app = useApp();
  const [rows, setRows] = useState<ErrorLogRow[] | null>(null);
  useEffect(() => {
    api.getErrors(app.guildId).then(setRows).catch(() => setRows([]));
  }, [app.guildId]);
  if (!rows) return <Skeleton rows={3} />;
  if (!rows.length)
    return (
      <div className="ma-card pad" style={{ textAlign: "center" }}>
        <div style={{ fontSize: 34 }}>✅</div>
        <b>No errors</b>
        <div style={{ color: "var(--dim)", fontSize: 14 }}>If the bot can't post somewhere, it shows here with how to fix it.</div>
      </div>
    );
  return (
    <>
      <div className="ma-card">
        {rows.slice(0, 30).map((r) => (
          <Row key={r.id} icon={<Tile e="⚠️" h={30} />} title={r.message.slice(0, 140)} sub={r.source} right={<span className="ma-when">{ago(r.createdAt)}</span>} />
        ))}
      </div>
      <button type="button" className="ma-btn ghost" onClick={() => app.openPage("/errors")}>
        Open the Errors page
      </button>
    </>
  );
}

function AlertsPage() {
  return (
    <div className="ma-card pad">
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 8 }}>
        <Tile e="🔔" h={4} />
        <b>Coming in the next update</b>
      </div>
      <p style={{ color: "var(--dim)", fontSize: 14, margin: 0 }}>
        Phone alerts for new tickets, reports, raids and streams going live need the iPhone app to be set up with Apple first. Once that's done, you'll pick them here.
      </p>
    </div>
  );
}

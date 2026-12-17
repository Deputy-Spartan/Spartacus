"use client";

import { useEffect, useState } from "react";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { api, type AlertSettingsRow, type ErrorLogRow } from "../../../../lib/api";

type Filter = "all" | "setup" | "errors";
const FILTERS: [Filter, string][] = [
  ["all", "Everything"],
  ["setup", "🛠️ Setup problems"],
  ["errors", "⚠️ Errors"],
];
const matches = (r: ErrorLogRow, f: Filter) => f === "all" || (f === "setup") === (r.source === "setup");
const SOURCE_STYLE: Record<string, string> = {
  bot: "bg-neon-blue/20 text-neon-blue",
  setup: "bg-amber-400/15 text-amber-300",
};

export default function ErrorsPage({ params }: { params: { guildId: string } }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [rows, setRows] = useState<ErrorLogRow[] | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [alertSettings, setAlertSettings] = useState<AlertSettingsRow | null>(null);
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const shown = (rows ?? []).filter((r) => matches(r, filter));

  function refresh() {
    api.getErrors(params.guildId).then(setRows);
  }
  useEffect(refresh, [params.guildId]);
  useEffect(() => {
    api.getAlertSettings(params.guildId).then(setAlertSettings);
  }, [params.guildId]);
  useEffect(() => {
    api.getMe().then((me) => setMyUserId(me.id));
  }, []);

  async function clearAll() {
    await api.clearErrors(params.guildId);
    refresh();
  }

  async function updateChannel(field: "errorChannelId" | "errorPingRoleId" | "errorPingUserId" | "deployChannelId", id: string | null) {
    const value = id || null;
    setAlertSettings((prev) => (prev ? { ...prev, [field]: value } : prev));
    await api.updateAlertSettings(params.guildId, { [field]: value });
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold mb-1">Errors</h1>
          <p className="text-slate-400">Anything that went wrong in the bot or dashboard for this server shows up here. <b className="text-amber-300">Setup problems</b> are things Spartacus couldn't do because of a missing permission or a deleted channel or role, each with how to fix it.</p>
        </div>
        {rows && rows.length > 0 && (
          <button onClick={clearAll} className="neon-button-sm shrink-0">
            Clear all
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <NeonCard>
          <p className="font-medium mb-1">Error Alert Channel</p>
          <p className="text-xs text-slate-500 mb-3">Posts a new embed here every time an error is logged for this server.</p>
          <ChannelSelect
            guildId={params.guildId}
            value={alertSettings?.errorChannelId ?? null}
            onChange={(id) => updateChannel("errorChannelId", id)}
            kind="text"
            placeholder="Off — not posting anywhere"
          />
          {alertSettings?.errorChannelId && (
            <>
              <div className="flex items-center justify-between gap-3 mt-4">
                <div>
                  <p className="text-xs uppercase tracking-wide text-slate-500">Ping Me</p>
                  <p className="text-xs text-slate-500 mt-0.5">Mentions you on every new error so you get a notification.</p>
                </div>
                <ToggleSwitch
                  enabled={!!myUserId && alertSettings.errorPingUserId === myUserId}
                  onChange={(on) => updateChannel("errorPingUserId", on ? myUserId : null)}
                />
              </div>
              <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2 mt-4">Ping Role</label>
              <RoleSelect
                guildId={params.guildId}
                value={alertSettings.errorPingRoleId}
                onChange={(id) => updateChannel("errorPingRoleId", id)}
                placeholder="None — no role pinged"
              />
              <p className="text-xs text-slate-600 mt-2">The same error repeating is only alerted once per hour.</p>
            </>
          )}
        </NeonCard>
        <NeonCard>
          <p className="font-medium mb-1">Deploy Announcement Channel</p>
          <p className="text-xs text-slate-500 mb-3">Posts here whenever a new version of Spartacus goes live.</p>
          <ChannelSelect
            guildId={params.guildId}
            value={alertSettings?.deployChannelId ?? null}
            onChange={(id) => updateChannel("deployChannelId", id)}
            kind="text"
            placeholder="Off — not posting anywhere"
          />
        </NeonCard>
      </div>

      <div className="flex flex-wrap gap-2 mb-3" role="tablist" aria-label="Show">
        {FILTERS.map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            onClick={() => setFilter(key)}
            className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${filter === key ? "bg-neon-blue/15 text-neon-blue border border-neon-blue/40" : "border border-white/10 text-slate-400 hover:text-slate-100"}`}
          >
            {label} {rows ? `(${rows.filter((r) => matches(r, key)).length})` : ""}
          </button>
        ))}
      </div>

      <NeonCard>
        {rows === null && <p className="text-sm text-slate-500">Loading…</p>}
        {rows !== null && shown.length === 0 && (
          <p className="text-sm text-slate-500">{filter === "setup" ? "No setup problems found. Spartacus could do everything it tried." : "Nothing here — everything's running clean."}</p>
        )}
        <div className="divide-y divide-white/5">
          {shown.map((r) => {
            const setup = r.source === "setup";
            return (
              <div key={r.id} className="py-3">
                <button onClick={() => setExpanded(expanded === r.id ? null : r.id)} className="w-full flex items-start justify-between gap-3 text-left">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-0.5">
                      <span className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded ${SOURCE_STYLE[r.source] ?? "bg-purple-500/20 text-purple-300"}`}>{setup ? "setup problem" : r.source}</span>
                      {r.guildId === null && <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-white/10 text-slate-300">not tied to a server · only you see this</span>}
                      <span className="text-xs text-slate-500">{new Date(r.createdAt).toLocaleString()}</span>
                    </div>
                    <p className={`text-sm ${setup ? "text-amber-200" : "text-rose-300"} ${expanded === r.id ? "" : "truncate"}`}>{r.message}</p>
                  </div>
                  {r.stack && <span className="text-slate-500 text-xs shrink-0">{expanded === r.id ? "Hide" : setup ? "How to fix" : "Details"}</span>}
                </button>
                {expanded === r.id && r.stack && (setup ? (
                  <div className="mt-2 rounded-lg border border-amber-400/30 bg-amber-400/5 p-3 text-sm text-slate-200">
                    <p className="text-xs font-semibold uppercase tracking-wide text-amber-300 mb-1">How to fix it</p>
                    {r.stack}
                  </div>
                ) : (
                  <pre className="mt-2 bg-base-950 border border-white/5 rounded-lg p-3 text-xs text-slate-500 overflow-x-auto whitespace-pre-wrap">{r.stack}</pre>
                ))}
              </div>
            );
          })}
        </div>
      </NeonCard>
    </div>
  );
}
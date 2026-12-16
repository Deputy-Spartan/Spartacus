"use client";

import { useEffect, useState } from "react";
import { api, type PollHistoryRow } from "../../../../lib/api";
import { combinedStatus, useTool } from "../../../../lib/useTool";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { NumberInput, SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { btnBlue, btnGhost, card, CommandList, input, Msg, RemoveButton, TimeInput, ToolHeader } from "../../../../components/tools/ToolBits";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

function csvCell(v: string | number) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function History({ guildId }: { guildId: string }) {
  const [rows, setRows] = useState<PollHistoryRow[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    api.getPollHistory(guildId).then(setRows).catch(() => setRows([]));
  }, [guildId]);

  function download() {
    if (!rows) return;
    const lines = [["Date", "Question", "Type", "Channel", "Status", "Voters", "Option", "Votes", "Percent", "Result"].join(",")];
    for (const r of rows) {
      const total = r.options.reduce((a, o) => a + o.votes, 0);
      for (const o of r.options) {
        lines.push(
          [when(r.createdAt), r.question, r.kind, r.channelName ?? "", r.closed ? "Ended" : "Open", r.voters, o.label, r.anonymous && !r.closed ? "hidden" : o.votes, r.anonymous && !r.closed ? "" : total ? Math.round((o.votes / total) * 100) : 0, r.outcome ?? ""]
            .map(csvCell)
            .join(","),
        );
      }
    }
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "polls.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (!rows) return <p className="py-3 text-sm text-slate-400">Loading…</p>;
  const shown = rows.filter((r) => !q || r.question.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="flex flex-col gap-3 py-3">
      <div className="flex flex-wrap gap-2">
        <input className={`${input} flex-1`} placeholder="Search questions" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search polls" />
        <button type="button" className={btnBlue} disabled={!rows.length} onClick={download}>
          ⬇️ Download spreadsheet ({rows.length} polls)
        </button>
      </div>
      {shown.length === 0 && <p className="text-sm text-slate-500">No polls yet.</p>}
      {shown.slice(0, 50).map((r) => {
        const total = r.options.reduce((a, o) => a + o.votes, 0);
        const hidden = r.anonymous && !r.closed;
        return (
          <div key={r.id} className={card}>
            <div className="flex flex-wrap items-baseline gap-2 text-sm">
              <b className="text-slate-100">{r.question}</b>
              <span className="text-slate-500">
                {r.kind} · #{r.channelName ?? "deleted"} · {when(r.createdAt)} · {r.voters} voter{r.voters === 1 ? "" : "s"}
              </span>
              <span className={`rounded px-2 py-0.5 text-xs ${r.closed ? "bg-white/10 text-slate-400" : "bg-emerald-500/20 text-emerald-300"}`}>{r.closed ? "Ended" : "Open"}</span>
            </div>
            {hidden ? (
              <p className="text-xs text-slate-500">Anonymous: results show when it ends.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {r.options.map((o, n) => (
                  <li key={n} className="flex items-center gap-2 text-xs text-slate-300">
                    <span className="w-32 truncate">{o.label}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded bg-white/5">
                      <span className="block h-full bg-orange-500" style={{ width: `${total ? (o.votes / total) * 100 : 0}%` }} />
                    </span>
                    <span className="w-16 text-right">
                      {o.votes} ({total ? Math.round((o.votes / total) * 100) : 0}%)
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {r.outcome && <p className="text-xs text-slate-400">🏁 {r.outcome.replace(/\*\*/g, "").replace(/<[@#&!t:]+[\w:]+>/g, "")}</p>}
          </div>
        );
      })}
    </div>
  );
}

export default function PollToolsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const polls = useTool(guildId, "pollTools");
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});

  if (polls.error) return <p className="text-rose-400">{polls.error}</p>;
  if (!polls.value) return <p className="text-slate-400">Loading…</p>;
  const { games, repeat } = polls.value;

  return (
    <div>
      <ToolHeader icon="🗳️" title="Poll Tools" description="Button polls with /poll: templates, anonymous, ranked choice, role-only voting, a results chart, polls that make an event or channel, member-suggested options, weekly polls and a downloadable history." />

      <SettingsSection title="🎮 Your game list" description='Used by the "Pick a game" template and weekly polls with no options of their own.'>
        <div className="flex flex-col gap-2 py-3">
          {games.map((g, n) => (
            <div key={n} className="flex gap-2">
              <input className={`${input} flex-1`} maxLength={80} value={g} placeholder="Game name" onChange={(e) => polls.set({ games: games.map((x, i) => (i === n ? e.target.value : x)) })} aria-label={`Game ${n + 1}`} />
              <RemoveButton onClick={() => polls.set({ games: games.filter((_, i) => i !== n) })} label="Remove game" />
            </div>
          ))}
          <div>
            <button type="button" className={btnGhost} disabled={games.length >= 10} onClick={() => polls.set({ games: [...games, ""] })}>
              + Add a game
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="🔁 Weekly polls" description="A poll that posts itself every week at the same time, like “What should we play Friday?”. Uses the server clock from Channel Tools.">
        <div className="flex flex-col gap-3 py-3">
          {repeat.map((r, n) => {
            const edit = (patch: Partial<typeof r>) => polls.set({ repeat: repeat.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
            return (
              <div key={r.id} className={card}>
                <input className={input} maxLength={200} placeholder="Question, e.g. What should we play Friday?" value={r.question} onChange={(e) => edit({ question: e.target.value })} aria-label="Question" />
                <input
                  className={input}
                  placeholder="Options split with commas (empty = your game list)"
                  defaultValue={r.options.join(", ")}
                  onBlur={(e) => edit({ options: e.target.value.split(",").map((o) => o.trim()).filter(Boolean).slice(0, 10) })}
                  aria-label="Options"
                />
                <div className="grid gap-2 md:grid-cols-2">
                  <ChannelSelect guildId={guildId} value={r.channelId || null} onChange={(id) => edit({ channelId: id || "" })} placeholder="Post in…" />
                  <select className={input} value={r.kind} onChange={(e) => edit({ kind: e.target.value as typeof r.kind })} aria-label="Vote type">
                    <option value="single">Pick one</option>
                    <option value="multi">Pick several</option>
                    <option value="ranked">Ranked (1st, 2nd, 3rd)</option>
                  </select>
                  <select className={input} value={r.day} onChange={(e) => edit({ day: Number(e.target.value) })} aria-label="Day">
                    {DAYS.map((d, i) => (
                      <option key={d} value={i}>
                        Every {d}
                      </option>
                    ))}
                  </select>
                  <TimeInput label="Posts at" value={r.time} onChange={(t) => edit({ time: t })} />
                  <NumberInput label="Open for (hours)" value={r.hours} min={1} max={168} onChange={(h) => edit({ hours: h })} />
                  <label className="flex items-center gap-2 text-sm text-slate-300">
                    <ToggleSwitch enabled={r.anonymous} onChange={(on) => edit({ anonymous: on })} label="Anonymous" size="sm" />
                    Anonymous
                  </label>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    className={btnGhost}
                    disabled={!r.channelId}
                    onClick={async () => {
                      setMsg((m) => ({ ...m, [r.id]: { ok: true, text: "Posting…" } }));
                      try {
                        await polls.save();
                        await api.postRepeatPoll(guildId, r.id);
                        setMsg((m) => ({ ...m, [r.id]: { ok: true, text: "Posted this week's poll now." } }));
                      } catch (e) {
                        setMsg((m) => ({ ...m, [r.id]: { ok: false, text: e instanceof Error ? e.message : "Couldn't post it." } }));
                      }
                    }}
                  >
                    Post one now
                  </button>
                  <RemoveButton onClick={() => polls.set({ repeat: repeat.filter((_, i) => i !== n) })} label="Remove this weekly poll" />
                </div>
                <Msg m={msg[r.id]} />
              </div>
            );
          })}
          <p className="text-xs text-slate-500">A weekly poll is only saved once it has a question and a channel.</p>
          <div>
            <button
              type="button"
              className={btnGhost}
              disabled={repeat.length >= 10}
              onClick={() => polls.set({ repeat: [...repeat, { id: Math.random().toString(36).slice(2, 10), channelId: "", question: "", options: [], kind: "single", anonymous: false, day: 1, time: "18:00", hours: 24 }] })}
            >
              + Add a weekly poll
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="📜 Poll history" description="Every poll (button and reaction polls) with its results. Download them all as a spreadsheet.">
        <History guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="⌨️ Commands" description="Staff need Manage Messages to start polls.">
        <CommandList
          items={[
            { cmd: "/poll question template", what: "Yes/No, Rate 1–5, Pick a game, Pick a time, Pick a day" },
            { cmd: "/poll question options:\"Apex, CS2, R6\"", what: "Your own options (up to 10)" },
            { cmd: "type: Ranked", what: "Members pick 1st, 2nd, 3rd; the fairest winner is worked out at the end" },
            { cmd: "anonymous: True", what: "Nobody sees who voted; results stay hidden until it ends" },
            { cmd: "voters: @Role", what: "Only that role can vote" },
            { cmd: "length: 1d", what: "Ends by itself and posts a results chart" },
            { cmd: "then: event / voice / role", what: "The winner makes a Discord event, a voice channel, or gives its voters a role" },
            { cmd: "suggest_first: 1h", what: "Members suggest options for an hour, then voting opens" },
            { cmd: "Message tools › Quick vote", what: "Right-click any message › Apps › Message tools to add 👍 👎" },
          ]}
        />
      </SettingsSection>

      <SaveStatus status={combinedStatus([polls.status])} onSave={() => polls.save()} />
    </div>
  );
}

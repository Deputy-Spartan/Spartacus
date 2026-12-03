"use client";

// Tickets, reports, appeals and applications. Replies and decisions happen in
// Discord (where the bot's buttons are), so each item opens straight there.
import { useEffect, useState } from "react";
import { api, type DiscordMemberOption } from "../../lib/api";
import { useApp, type InboxBox } from "./context";
import { Avatar, Row, Skeleton, ago, discordLink } from "./ui";

export interface InboxEntry {
  id: string;
  userId: string;
  title: string; // "Ticket #12", "Report #3"…
  text: string;
  status: string;
  isNew: boolean;
  createdAt: string;
  channelId: string | null;
  details: Array<{ label: string; answer: string }>;
  page: string; // the full dashboard page for this kind
}

const BOXES: Array<[InboxBox, string]> = [
  ["tickets", "Tickets"],
  ["reports", "Reports"],
  ["appeals", "Appeals"],
  ["apps", "Apps"],
];

// The last list loaded for each box, so an opened item shows instantly.
const cache: Record<string, InboxEntry[]> = {};
const names: Record<string, DiscordMemberOption> = {};

async function loadBox(guildId: string, box: InboxBox): Promise<InboxEntry[]> {
  if (box === "tickets") {
    const rows = await api.getTickets(guildId);
    return rows
      .filter((t) => t.status !== "CLOSED")
      .map((t) => ({
        id: t.id,
        userId: t.userId,
        title: `Ticket #${t.ticketNumber}`,
        text: t.tags.length ? t.tags.join(", ") : t.priority ? `${t.priority} priority` : "Open ticket",
        status: t.status === "OPEN" ? "New" : "Claimed",
        isNew: t.status === "OPEN",
        createdAt: t.createdAt,
        channelId: t.channelId,
        details: [
          { label: "Status", answer: t.status === "OPEN" ? "Waiting for staff" : "Claimed" },
          ...(t.claimedById ? [{ label: "Claimed by", answer: `<@${t.claimedById}>` }] : []),
          ...(t.priority ? [{ label: "Priority", answer: t.priority }] : []),
          ...(t.tags.length ? [{ label: "Tags", answer: t.tags.join(", ") }] : []),
        ],
        page: "/tickets",
      }));
  }
  if (box === "reports") {
    const rows = await api.getReports(guildId);
    return rows
      .filter((r) => !r.closedAt && r.status !== "CLOSED")
      .map((r) => ({
        id: r.id,
        userId: r.reporterId,
        title: `Report${r.reportNumber ? ` #${r.reportNumber}` : ""}`,
        text: r.reason,
        status: r.claimedById ? "Claimed" : "New",
        isNew: !r.claimedById,
        createdAt: r.createdAt,
        channelId: r.channelId,
        details: [
          { label: "Reported", answer: `<@${r.reportedUserId}>` },
          { label: "Reason", answer: r.reason },
          ...r.transcript.slice(-5).map((m) => ({ label: m.authorTag, answer: m.content || "(picture)" })),
        ],
        page: "/reports",
      }));
  }
  if (box === "appeals") {
    const rows = await api.getAppeals(guildId);
    return rows
      .filter((a) => a.status === "PENDING")
      .map((a) => ({
        id: a.id,
        userId: a.userId,
        title: "Ban appeal",
        text: a.reason,
        status: "Waiting",
        isNew: true,
        createdAt: a.createdAt,
        channelId: null,
        details: [{ label: "Why they should come back", answer: a.reason }],
        page: "/appeals",
      }));
  }
  const rows = await api.getApplications(guildId, "PENDING");
  return rows.map((a) => ({
    id: a.id,
    userId: a.userId,
    title: "Application",
    text: a.answers[0] ? `${a.answers[0].label}: ${a.answers[0].answer}` : "New application",
    status: "New",
    isNew: true,
    createdAt: a.createdAt,
    channelId: null,
    details: a.answers,
    page: "/applications",
  }));
}

async function loadNames(guildId: string, ids: string[]) {
  const missing = Array.from(new Set(ids)).filter((id) => !names[id]);
  for (let i = 0; i < missing.length; i += 50) {
    const found = await api.getDiscordMembers(guildId, missing.slice(i, i + 50)).catch(() => []);
    for (const m of found) names[m.id] = m;
  }
}

const nameOf = (id: string) => names[id]?.nickname || names[id]?.username || "Member";
const avatarOf = (id: string) => {
  const a = names[id]?.avatar;
  return a ? (a.startsWith("http") ? a : `https://cdn.discordapp.com/avatars/${id}/${a}.png?size=96`) : null;
};
// "<@123>" in an answer → the member's name.
const withNames = (s: string) => s.replace(/<@!?(\d+)>/g, (_, id) => `@${nameOf(id)}`);

export function InboxTab() {
  const app = useApp();
  const box = app.inboxBox;
  const [rows, setRows] = useState<InboxEntry[] | null>(cache[`${app.guildId}:${box}`] ?? null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setErr(null);
    setRows(cache[`${app.guildId}:${box}`] ?? null);
    loadBox(app.guildId, box)
      .then(async (r) => {
        await loadNames(app.guildId, r.flatMap((x) => [x.userId, ...x.details.flatMap((d) => Array.from(d.answer.matchAll(/<@!?(\d+)>/g), (m) => m[1]))]));
        cache[`${app.guildId}:${box}`] = r;
        if (live) setRows(r);
      })
      .catch((e) => live && setErr(e instanceof Error ? e.message : "Couldn't load this list"));
    return () => {
      live = false;
    };
  }, [app.guildId, box, app.refreshKey]);

  const badge = (b: InboxBox) => (b === "tickets" ? app.tickets?.open : b === "reports" ? app.newReports : b === "appeals" ? app.newAppeals : app.apps?.pending) ?? 0;

  return (
    <>
      <div className="ma-seg" role="tablist">
        {BOXES.map(([b, label]) => (
          <button type="button" key={b} role="tab" aria-selected={box === b} className={box === b ? "on" : ""} onClick={() => app.setInboxBox(b)}>
            {label}
            {badge(b) ? ` (${badge(b)})` : ""}
          </button>
        ))}
      </div>
      {err && <p className="ma-err">{err}</p>}
      <div className="ma-card">
        {rows == null ? (
          <Skeleton rows={3} />
        ) : rows.length ? (
          rows.map((r) => (
            <Row
              key={r.id}
              icon={<Avatar id={r.userId} name={nameOf(r.userId)} url={avatarOf(r.userId)} />}
              title={
                <>
                  <b style={{ fontSize: 15 }}>{nameOf(r.userId)}</b> <span className={`ma-tag ${r.isNew ? "new" : "grey"}`}>{r.status}</span>
                </>
              }
              sub={<span className="clip" style={{ display: "block", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{`${r.title}: ${withNames(r.text)}`}</span>}
              right={<span className="ma-when">{ago(r.createdAt)}</span>}
              onClick={() => app.open({ kind: "item", box, id: r.id })}
            />
          ))
        ) : (
          <p className="ma-empty">All clear. Nothing waiting here.</p>
        )}
      </div>
      <button type="button" className="ma-btn ghost" onClick={() => app.openPage({ tickets: "/tickets", reports: "/reports", appeals: "/appeals", apps: "/applications" }[box])}>
        Open the full {BOXES.find(([b]) => b === box)![1].toLowerCase()} page
      </button>
    </>
  );
}

export function InboxItem({ box, id }: { box: InboxBox; id: string }) {
  const app = useApp();
  const r = cache[`${app.guildId}:${box}`]?.find((x) => x.id === id);
  if (!r) return <p className="ma-empty">This one is gone. It may have been closed.</p>;
  return (
    <>
      <div className="ma-hero">
        <Avatar id={r.userId} name={nameOf(r.userId)} url={avatarOf(r.userId)} xl />
        <div>
          <h2>{nameOf(r.userId)}</h2>
          <p>
            {r.title} · <span className={`ma-tag ${r.isNew ? "new" : "grey"}`}>{r.status}</span> · {ago(r.createdAt)} ago
          </p>
        </div>
      </div>
      <div className="ma-card">
        {r.details.map((d, i) => (
          <div className="ma-qa" key={i}>
            <span>{d.label}</span>
            <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{withNames(d.answer)}</div>
          </div>
        ))}
      </div>
      <div className="ma-btns">
        {r.channelId && (
          <a className="ma-btn" href={discordLink(app.guildId, r.channelId)}>
            Open in Discord
          </a>
        )}
        <button type="button" className="ma-btn ghost" onClick={() => app.openPage(r.page)}>
          Full page
        </button>
      </div>
    </>
  );
}

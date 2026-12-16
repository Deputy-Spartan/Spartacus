"use client";

import { useEffect, useState } from "react";
import { INBOX_KINDS, type InboxKind, type StaffToolsSettings } from "@spartacus/shared";
import { api, type StaffToolsView } from "../../../../lib/api";
import { useAutoSave } from "../../../../lib/useAutoSave";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { DiscordButton, DiscordButtonRow, DiscordEmbed, DiscordMessage, DiscordSelect } from "../../../../components/ui/DiscordPreview";
import { MemberFile } from "../../../../components/admin/MemberFile";

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export default function StaffToolsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const [v, setV] = useState<StaffToolsView | null>(null);
  const [s, setS] = useState<StaffToolsSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    api.getStaffTools(guildId).then((x) => {
      setV(x);
      setS(x.settings);
    });
  }, [guildId]);

  async function save() {
    if (!s) return;
    setV(await api.saveStaffTools(guildId, s));
  }
  const autoSave = useAutoSave(s, save);

  async function post() {
    if (!s) return;
    setBusy(true);
    setResult(null);
    try {
      await api.saveStaffTools(guildId, s);
      const x = await api.postStaffInbox(guildId);
      setV(x);
      setResult(x.panelError ? { ok: false, text: x.panelError } : { ok: true, text: "✅ The inbox is posted. It updates itself every 2 minutes." });
    } catch {
      setResult({ ok: false, text: "Couldn't post. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function removeNote(id: string) {
    setV(await api.deleteStaffNote(guildId, id));
  }

  if (!v || !s) return <p className="text-slate-400">Loading…</p>;
  const toggleKind = (k: InboxKind, on: boolean) => setS({ ...s, inboxKinds: on ? INBOX_KINDS.map((x) => x.id).filter((id) => id === k || s.inboxKinds.includes(id)) : s.inboxKinds.filter((x) => x !== k) });
  const name = (id: string) => v.names[id] ?? id;
  const shown = v.notes.filter((n) => !q.trim() || `${name(n.userId)} ${name(n.authorId)} ${n.text}`.toLowerCase().includes(q.trim().toLowerCase()));
  const kinds = INBOX_KINDS.filter((k) => s.inboxKinds.includes(k.id));

  return (
    <div>
      <ModuleHeader
        guildId={guildId}
        moduleKey="STAFF_TOOLS"
        title="Staff Tools"
        description="Helps staff keep track of everything: /lookup shows everything about a member on one card, /note keeps private notes, and the inbox shows everything waiting on staff."
      />

      <MemberFile guildId={guildId} />

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_420px] gap-4 items-start">
        <div>
          <SettingsSection title="📥 Staff inbox" description="One post in a staff channel listing open tickets, reports, appeals, applications, modmail and support chats. Staff pick one in Claim so two people don't take the same thing.">
            <SettingRow label="Staff channel" required help="Use a channel only staff can see, like #staff-inbox.">
              <ChannelSelect guildId={guildId} value={s.inboxChannelId} onChange={(id) => setS({ ...s, inboxChannelId: id || null })} placeholder="Pick the staff channel" />
            </SettingRow>
            <SettingRow label="What it shows" help="Turn off anything your server doesn't use." wide>
              <div className="grid gap-1 sm:grid-cols-2">
                {INBOX_KINDS.map((k) => (
                  <div key={k.id} className="flex items-center justify-between gap-3 rounded-lg bg-base-950 px-3 py-2">
                    <span className="text-sm">
                      {k.emoji} {k.label}
                    </span>
                    <ToggleSwitch enabled={s.inboxKinds.includes(k.id)} onChange={(on) => toggleKind(k.id, on)} label={k.label} size="sm" />
                  </div>
                ))}
              </div>
            </SettingRow>
            <div className="py-3 grid gap-2">
              <button type="button" disabled={busy || !s.inboxChannelId || !s.inboxKinds.length} onClick={post} className="justify-self-start rounded-lg bg-neon-blue/20 border border-neon-blue/40 px-4 py-2.5 text-sm font-semibold text-neon-blue disabled:opacity-40">
                {busy ? "Posting…" : v.posted ? "Update the inbox" : "Post the inbox"}
              </button>
              {!s.inboxChannelId && <p className="text-xs text-slate-500">Pick the staff channel first.</p>}
              {result && <p className={`text-xs ${result.ok ? "text-emerald-400" : "text-rose-400"}`}>{result.text}</p>}
            </div>
          </SettingsSection>

          <SettingsSection title="🔎 Lookup and notes" description="These work in any channel, and only the staff member who runs them sees the answer.">
            <ul className="grid gap-1.5 py-3 text-sm">
              <li>
                <code className="text-neon-blue">/lookup @name</code>: when they joined, who invited them, warnings and cases, tickets, reports, appeals, applications, notes, level, voice time and roles.
              </li>
              <li>
                <code className="text-neon-blue">/note add @name</code>: saves a private note. <code className="text-neon-blue">/note list @name</code> shows them. Or tap ➕ Add note on a lookup card.
              </li>
              <li className="text-xs text-slate-500">Staff with the Timeout Members permission can use them. Change who in Server Settings → Integrations → Spartacus.</li>
            </ul>
          </SettingsSection>

          <SettingsSection title={`📝 Staff notes (${v.noteCount})`} description="The newest notes from your staff. Deleting one here deletes it everywhere.">
            {v.notes.length > 0 && <input className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm my-3" placeholder="Search notes by member, staff or words" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search notes" />}
            {v.notes.length === 0 ? (
              <p className="py-3 text-sm text-slate-400">No notes yet. Staff add them with /note add or the ➕ Add note button on a lookup card.</p>
            ) : (
              <ul className="grid gap-2 pb-3">
                {shown.map((n) => (
                  <li key={n.id} className="rounded-lg bg-base-950 px-3 py-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold min-w-0 truncate">On {name(n.userId)}</p>
                      <button type="button" onClick={() => removeNote(n.id)} className="shrink-0 text-xs text-slate-400 hover:text-rose-400">
                        Delete
                      </button>
                    </div>
                    <p className="text-sm whitespace-pre-wrap break-words">{n.text}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      by {name(n.authorId)} · {when(n.createdAt)}
                    </p>
                  </li>
                ))}
                {shown.length === 0 && <li className="text-sm text-slate-400">No notes match.</li>}
              </ul>
            )}
          </SettingsSection>
        </div>

        <NeonCard>
          <p className="font-medium mb-3">Preview</p>
          <div className="grid gap-5">
            <div>
              <p className="text-xs text-slate-500 mb-1">The inbox in your staff channel</p>
              <DiscordMessage>
                <DiscordEmbed
                  color="#f26a1b"
                  title="📥 Waiting on staff (4)"
                  description={[
                    "3 items not claimed yet · oldest waiting 3 hours",
                    ...kinds.slice(0, 3).flatMap((k, i) => ["", `**${k.emoji} ${k.label} (1)**`, `• ${k.id === "ticket" ? "Ticket #12" : k.id === "report" ? "Report #4 on @Rex" : k.label.replace(/s$/, "")} · @Kai · ${i + 1} hour${i ? "s" : ""}${i === 0 ? " · 🙋 @Mo" : ""}`]),
                  ].join("\n")}
                  footer="Updates every 2 minutes"
                  timestamp
                />
                <DiscordSelect placeholder="Claim or unclaim something…" />
                <DiscordButtonRow>
                  <DiscordButton label="Refresh" emoji="🔄" />
                </DiscordButtonRow>
              </DiscordMessage>
            </div>
            <div>
              <p className="text-xs text-slate-500 mb-1">/lookup @Rex (only staff see it)</p>
              <DiscordMessage ephemeral>
                <DiscordEmbed
                  color="#e0a21b"
                  author="🔎 Rex (@rex)"
                  fields={[
                    { name: "👤 Member", value: "Account made 2 years ago\nJoined 3 months ago\nInvited by @Jay" },
                    { name: "⚠️ Record (3 cases)", value: "2 warnings · 1 mute\n`#14` warning · spam pings · 2 days ago" },
                    { name: "🗂️ Support", value: "🎫 3 tickets\n🚩 Reported 1 time", inline: true },
                    { name: "📈 Activity", value: "Level **12**\n🔊 41h 5m in voice", inline: true },
                    { name: "📝 Staff notes (1)", value: "Talked to him about spam pings, he was cool about it.\nby @Mo 2 days ago" },
                  ]}
                  footer="Only you can see this"
                />
                <DiscordButtonRow>
                  <DiscordButton label="Cases" emoji="📁" />
                  <DiscordButton label="Notes" emoji="📝" />
                  <DiscordButton label="Tickets" emoji="🎫" />
                  <DiscordButton label="Add note" emoji="➕" style="primary" />
                </DiscordButtonRow>
              </DiscordMessage>
            </div>
          </div>
        </NeonCard>
      </div>

      <SaveStatus status={autoSave} onSave={save} />
    </div>
  );
}

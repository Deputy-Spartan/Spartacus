"use client";

import { useEffect, useState } from "react";
import { templateBlanks } from "@spartacus/shared";
import { api, type ArchivedAnnouncement } from "../../../../lib/api";
import { combinedStatus, useTool } from "../../../../lib/useTool";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { RoleSelect } from "../../../../components/ui/RoleSelect";
import { RolesPicker } from "../../../../components/ui/RolesPicker";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { NumberInput, SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { BotMessageEditor } from "../../../../components/tools/BotMessageEditor";
import { btnBlue, btnGhost, card, ChannelsPicker, CommandList, input, RemoveButton, ToolHeader } from "../../../../components/tools/ToolBits";

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

function Archive({ guildId }: { guildId: string }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<ArchivedAnnouncement[] | null>(null);
  const [more, setMore] = useState(false);
  const load = (query: string, before?: string) =>
    api
      .getAnnouncementArchive(guildId, query, before)
      .then((r) => {
        setRows((old) => (before && old ? [...old, ...r] : r));
        setMore(r.length === 50);
      })
      .catch(() => setRows([]));
  useEffect(() => {
    void load("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guildId]);
  return (
    <div className="flex flex-col gap-3 py-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void load(q);
        }}
      >
        <input className={`${input} flex-1`} placeholder="Search words or who posted" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search announcements" />
        <button type="submit" className={btnBlue}>
          Search
        </button>
      </form>
      {!rows ? (
        <p className="text-sm text-slate-400">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="text-sm text-slate-500">Nothing saved yet. Posts are saved from when the archive is switched on.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <li key={r.id} className={card}>
              <div className="flex flex-wrap items-baseline gap-2 text-sm">
                <b className="text-slate-100">{r.authorName}</b>
                <span className="text-slate-500">
                  in #{r.channelName ?? "deleted channel"} · {when(r.createdAt)}
                  {r.editedAt ? " · edited" : ""}
                </span>
                {r.deletedAt && <span className="rounded bg-rose-500/20 px-2 py-0.5 text-xs text-rose-300">deleted {when(r.deletedAt)}</span>}
              </div>
              {r.content && <p className="whitespace-pre-wrap text-sm text-slate-300">{r.content}</p>}
              {r.embeds.map((e, n) => (
                <div key={n} className="rounded border-l-4 border-orange-500 bg-white/[0.03] px-3 py-2 text-sm text-slate-300">
                  {e.title && <b className="block text-slate-100">{e.title}</b>}
                  {e.description && <span className="whitespace-pre-wrap">{e.description}</span>}
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
      {more && rows && (
        <div>
          <button type="button" className={btnGhost} onClick={() => load(q, rows[rows.length - 1].createdAt)}>
            Show older
          </button>
        </div>
      )}
    </div>
  );
}

export default function AnnouncementToolsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const pub = useTool(guildId, "autoPublish");
  const tpl = useTool(guildId, "announceTemplates");
  const ping = useTool(guildId, "pingGuard");
  const approval = useTool(guildId, "announceApproval");
  const archive = useTool(guildId, "announceArchive");
  const translate = useTool(guildId, "translate");

  const all = [pub, tpl, ping, approval, archive, translate];
  if (all.some((t) => t.error)) return <p className="text-rose-400">{all.find((t) => t.error)?.error}</p>;
  if (!pub.value || !tpl.value || !ping.value || !approval.value || !archive.value || !translate.value) return <p className="text-slate-400">Loading…</p>;
  const status = combinedStatus(all.map((t) => t.status));
  const templates = tpl.value.templates;

  return (
    <div>
      <ToolHeader icon="📣" title="Announcement Tools" description="Auto-publish, templates with blanks, ping guard, approval before posting, Translate and 'I read this' buttons, a searchable archive, and editing anything Spartacus posted." />

      <SettingsSection title="📡 Auto-publish" description="Posts in announcement channels are published to servers that follow them, without anyone pressing Publish.">
        <SettingRow label="Auto-publish">
          <ToggleSwitch enabled={pub.value.enabled} onChange={(on) => pub.set({ enabled: on })} label="Auto-publish" />
        </SettingRow>
        <SettingRow label="Bot posts too" help="Publish posts from bots (like Spartacus's own alerts).">
          <ToggleSwitch enabled={pub.value.includeBots} onChange={(on) => pub.set({ includeBots: on })} label="Bot posts too" />
        </SettingRow>
        <SettingRow label="Only these channels" help="Leave empty for every announcement channel." wide>
          <ChannelsPicker guildId={guildId} value={pub.value.channelIds} onChange={(ids) => pub.set({ channelIds: ids })} empty="Every announcement channel." />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="📝 Announcement templates" description="Saved posts with blanks, like a weekly game night. Staff run /announce template, fill in the blanks, and it posts. Write blanks in curly brackets: {game}, {time}.">
        <div className="flex flex-col gap-3 py-3">
          {templates.map((t, n) => {
            const edit = (patch: Partial<typeof t>) => tpl.set({ templates: templates.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
            const blanks = templateBlanks(t.text);
            return (
              <div key={n} className={card}>
                <input className={input} placeholder="Template name, e.g. Game night" maxLength={60} value={t.name} onChange={(e) => edit({ name: e.target.value })} aria-label="Template name" />
                <textarea className={`${input} min-h-[100px]`} maxLength={2000} placeholder="Game night: {game} at {time} tonight. React to join!" value={t.text} onChange={(e) => edit({ text: e.target.value })} aria-label="Template text" />
                <p className="text-xs text-slate-500">{blanks.length ? `Blanks to fill in: ${blanks.join(", ")} (up to 5)` : "No blanks: it posts as it is."}</p>
                <div className="grid gap-2 md:grid-cols-2">
                  <div>
                    <span className="text-xs text-slate-400">Posts in</span>
                    <ChannelSelect guildId={guildId} value={t.channelId} onChange={(id) => edit({ channelId: id || null })} placeholder="Where the command is used" />
                  </div>
                  <div>
                    <span className="text-xs text-slate-400">Ping a role (optional)</span>
                    <RoleSelect guildId={guildId} value={t.pingRoleId} onChange={(id) => edit({ pingRoleId: id || null })} placeholder="No ping" />
                  </div>
                </div>
                <div className="flex flex-wrap gap-6 text-sm text-slate-300">
                  <label className="flex items-center gap-2">
                    <ToggleSwitch enabled={t.readButton} onChange={(on) => edit({ readButton: on })} label='"I read this" button' size="sm" />
                    &quot;I read this&quot; button
                  </label>
                  <label className="flex items-center gap-2">
                    <ToggleSwitch enabled={t.translateButton} onChange={(on) => edit({ translateButton: on })} label="Translate button" size="sm" />
                    Translate button
                  </label>
                </div>
                <div>
                  <RemoveButton onClick={() => tpl.set({ templates: templates.filter((_, i) => i !== n) })} label="Remove this template" />
                </div>
              </div>
            );
          })}
          <p className="text-xs text-slate-500">A template is only saved once it has a name and text.</p>
          <div>
            <button type="button" className={btnGhost} disabled={templates.length >= 25} onClick={() => tpl.set({ templates: [...templates, { id: Math.random().toString(36).slice(2, 10), name: "", channelId: null, text: "", pingRoleId: null, readButton: false, translateButton: false }] })}>
              + Add a template
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="🔕 Ping guard" description="Stops @everyone, @here and big role pings from going out too often. A ping inside the wait time is removed right away and the person is told when they can ping again. Admins and the owner are never stopped.">
        <SettingRow label="Ping guard">
          <ToggleSwitch enabled={ping.value.enabled} onChange={(on) => ping.set({ enabled: on })} label="Ping guard" />
        </SettingRow>
        <SettingRow label="Wait between pings (minutes)">
          <NumberInput label="Minutes" value={ping.value.cooldownMinutes} min={5} max={1440} onChange={(n) => ping.set({ cooldownMinutes: n })} />
        </SettingRow>
        <SettingRow label="A big role has at least (members)">
          <NumberInput label="Members" value={ping.value.bigRole} min={10} max={100000} onChange={(n) => ping.set({ bigRole: n })} />
        </SettingRow>
        <SettingRow label="Never stop these roles" wide>
          <RolesPicker guildId={guildId} value={ping.value.exemptRoleIds} onChange={(ids) => ping.set({ exemptRoleIds: ids })} />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="✅ Announcement approval" description="Staff write a draft with /announce draft. It goes to a review channel, and an approver taps Approve and post (or Send back with a note).">
        <SettingRow label="Approval">
          <ToggleSwitch enabled={approval.value.enabled} onChange={(on) => approval.set({ enabled: on })} label="Approval" />
        </SettingRow>
        <SettingRow label="Review channel" required>
          <ChannelSelect guildId={guildId} value={approval.value.reviewChannelId} onChange={(id) => approval.set({ reviewChannelId: id || null })} placeholder="Pick a staff channel" />
        </SettingRow>
        <SettingRow label="Approvers" help="Members with Manage Server can always approve." wide>
          <RolesPicker guildId={guildId} value={approval.value.approverRoleIds} onChange={(ids) => approval.set({ approverRoleIds: ids })} />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🌐 Translate button" description="A Translate button under posts shows them in the reader's own Discord language, only to them. Uses AI, counted on the AI Usage page.">
        <SettingRow label="Allow translation">
          <ToggleSwitch enabled={translate.value.enabled} onChange={(on) => translate.set({ enabled: on })} label="Allow translation" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🗄️ Announcement archive" description="Saves every post in announcement channels, even ones deleted later, so you can search them here.">
        <SettingRow label="Save announcements">
          <ToggleSwitch enabled={archive.value.enabled} onChange={(on) => archive.set({ enabled: on })} label="Save announcements" />
        </SettingRow>
        <SettingRow label="Only these channels" help="Leave empty for every announcement channel." wide>
          <ChannelsPicker guildId={guildId} value={archive.value.channelIds} onChange={(ids) => archive.set({ channelIds: ids })} empty="Every announcement channel." />
        </SettingRow>
        <Archive guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="✏️ Edit a Spartacus message" description="Fix a typo or update any message Spartacus posted, even weeks later.">
        <BotMessageEditor guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="⌨️ Commands" description="For staff with Manage Messages.">
        <CommandList
          items={[
            { cmd: "/announce template", what: "post a saved template, filling in its blanks" },
            { cmd: "/announce draft", what: "write a post for an approver to check first" },
            { cmd: "/announce broadcast", what: "post one message to up to 10 channels; edit one copy here to update all" },
            { cmd: "/announce schedule", what: 'write it now, it posts later ("Fri 6 PM", "in 2h"). Shows on the Announcements page' },
            { cmd: "Message tools", what: 'long-press a Spartacus message → Apps → Message tools: add an "I read this" or Translate button' },
          ]}
        />
      </SettingsSection>

      <SaveStatus status={status} onSave={() => Promise.all(all.map((t) => t.save()))} />
    </div>
  );
}

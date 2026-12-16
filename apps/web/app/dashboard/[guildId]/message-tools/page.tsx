"use client";

import Link from "next/link";
import { combinedStatus, useTool } from "../../../../lib/useTool";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ToggleSwitch } from "../../../../components/ui/ToggleSwitch";
import { SaveStatus } from "../../../../components/ui/SaveStatus";
import { SettingRow, SettingsSection } from "../../../../components/ui/Settings";
import { BotMessageEditor } from "../../../../components/tools/BotMessageEditor";
import { btnGhost, card, CommandList, input, RemoveButton, ToolHeader } from "../../../../components/tools/ToolBits";

export default function MessageToolsPage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const saved = useTool(guildId, "savedReplies");
  const pins = useTool(guildId, "pinArchive");

  const all = [saved, pins];
  if (all.some((t) => t.error)) return <p className="text-rose-400">{all.find((t) => t.error)?.error}</p>;
  if (!saved.value || !pins.value) return <p className="text-slate-400">Loading…</p>;
  const status = combinedStatus(all.map((t) => t.status));
  const replies = saved.value.replies;

  return (
    <div>
      <ToolHeader icon="✉️" title="Message Tools" description="Saved replies, a pin archive, a smarter /purge, send-later, quotes, reposting deleted messages, and changing words in every Spartacus post at once." />

      <SettingsSection title="💬 Saved replies" description="Answers you type a lot. Anyone runs /tag and picks one from the list; it posts the text (and can mention someone).">
        <div className="flex flex-col gap-3 py-3">
          {replies.map((r, n) => {
            const edit = (patch: Partial<typeof r>) => saved.set({ replies: replies.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
            return (
              <div key={n} className={card}>
                <input className={input} placeholder="Short name, e.g. rules" maxLength={32} value={r.name} onChange={(e) => edit({ name: e.target.value })} aria-label="Reply name" />
                <textarea className={`${input} min-h-[80px]`} maxLength={2000} placeholder="Please read #rules before posting. Thanks!" value={r.text} onChange={(e) => edit({ text: e.target.value })} aria-label="Reply text" />
                <div>
                  <RemoveButton onClick={() => saved.set({ replies: replies.filter((_, i) => i !== n) })} label="Remove this reply" />
                </div>
              </div>
            );
          })}
          <p className="text-xs text-slate-500">Names become lowercase with dashes. A reply is only saved once it has a name and text.</p>
          <div>
            <button type="button" className={btnGhost} disabled={replies.length >= 100} onClick={() => saved.set({ replies: [...replies, { name: "", text: "" }] })}>
              + Add a saved reply
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="📌 Pin archive" description="Discord stops at 50 pins in a channel. When a channel gets full, Spartacus copies the oldest pin to your archive channel and unpins it, so there's always room.">
        <SettingRow label="Pin archive">
          <ToggleSwitch enabled={pins.value.enabled} onChange={(on) => pins.set({ enabled: on })} label="Pin archive" />
        </SettingRow>
        <SettingRow label="Archive channel" required>
          <ChannelSelect guildId={guildId} value={pins.value.archiveChannelId} onChange={(id) => pins.set({ archiveChannelId: id || null })} placeholder="Pick a channel" />
        </SettingRow>
        <SettingRow label="Copy every new pin" help="Also copy each pin to the archive the moment it's pinned, not only when the channel is full.">
          <ToggleSwitch enabled={pins.value.copyEveryPin} onChange={(on) => pins.set({ copyEveryPin: on })} label="Copy every new pin" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="✏️ Edit anything Spartacus posted" description="Paste a message link to change its words or its embed.">
        <BotMessageEditor guildId={guildId} />
      </SettingsSection>

      <SettingsSection title="↩️ Repost a deleted message" description="When the Deleted messages log is on, each log has a Repost it button. Staff with Manage Messages tap it and the message goes back where it was, under the person's name and picture.">
        <p className="py-3 text-sm text-slate-400">
          Turn on deleted-message logs on the{" "}
          <Link className="text-neon-blue underline" href={`/dashboard/${guildId}/moderation`}>
            Moderation page
          </Link>{" "}
          (Audit Log tab, &quot;Message deleted&quot;)
          . Messages deleted before a restart can't be reposted.
        </p>
      </SettingsSection>

      <SettingsSection title="🧹 Self-deleting messages" description="Clear a channel on a timer, or delete messages after a set time.">
        <p className="py-3 text-sm text-slate-400">
          This lives on the{" "}
          <Link className="text-neon-blue underline" href={`/dashboard/${guildId}/moderation`}>
            Moderation page
          </Link>{" "}
          under the Auto Purge tab
          .
        </p>
      </SettingsSection>

      <SettingsSection title="⌨️ Commands" description="Staff commands need Manage Messages.">
        <CommandList
          items={[
            { cmd: "/tag name [for]", what: "Post a saved reply" },
            { cmd: "/purge amount [user contains links images bots after preview]", what: "Delete only matching messages. Preview counts them first. Pinned messages are always kept." },
            { cmd: "/msg later channel when text", what: 'Post later, e.g. "Fri 6 PM" or "in 2h". Shows on the Announcements page.' },
            { cmd: "/msg quote link", what: "Show a message as a neat quote card" },
            { cmd: "/msg replace find with", what: "Change text (like an old link) in every recent Spartacus post. Shows how many first." },
            { cmd: "Message tools › Move / Copy", what: "Right-click a message › Apps › Message tools" },
          ]}
        />
      </SettingsSection>

      <SaveStatus status={status} onSave={() => Promise.all(all.map((t) => t.save()))} />
    </div>
  );
}

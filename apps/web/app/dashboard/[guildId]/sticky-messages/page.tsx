"use client";

import { useEffect, useState } from "react";
import { NeonCard } from "../../../../components/ui/NeonCard";
import { ChannelSelect } from "../../../../components/ui/ChannelSelect";
import { ModuleHeader } from "../../../../components/ui/ModuleHeader";
import { ModuleMessage, designFrom } from "../../../../components/embedCreator/ModuleMessage";
import { useConfirm } from "../../../../components/ui/ConfirmDialog";
import { Required } from "../../../../components/ui/Required";
import { FormError } from "../../../../components/ui/FormError";
import { DateTimeZoneField } from "../../../../components/ui/DateTimeZoneField";
import { useDiscordNames } from "../../../../components/ui/DiscordMarkdown";
import { api, type StickyMessageInput, type StickyMessageRow } from "../../../../lib/api";

type Tab = "active" | "create";

const EMPTY_FORM: StickyMessageInput = {
  label: "",
  repostAfter: 1,
  stopAt: null,
  content: "",
  embedEnabled: false,
  embedTitle: "",
  embedDescription: "",
  embedColor: "#5865F2",
  buttons: [],
  embedExtra: {},
  savedEmbedId: null,
};

const stopIsPast = (f: StickyMessageInput) => !!f.stopAt && new Date(f.stopAt).getTime() <= Date.now();

// A saved embed is a whole message by itself, so the text is optional then.
function hasMessage(f: StickyMessageInput) {
  return !!f.savedEmbedId || !!f.content.trim() || !!f.embedTitle?.trim() || !!f.embedDescription?.trim();
}

// "Repost after": how many messages people send before the sticky moves
// back to the bottom. 1 = after every message.
const REPOST_PICKS = [1, 3, 5, 10, 20];
function RepostAfter({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const set = (n: number) => onChange(Math.max(1, Math.min(100, Math.round(n) || 1)));
  const step = "w-11 h-11 shrink-0 rounded-lg border border-white/10 bg-base-950 text-lg text-slate-200 hover:border-neon-blue/50 disabled:opacity-40";
  return (
    <div className="mb-4">
      <label htmlFor="sticky-repost-after" className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
        Repost after
      </label>
      <div className="flex items-center gap-2 max-w-xs">
        <button type="button" className={step} aria-label="Fewer messages" disabled={value <= 1} onClick={() => set(value - 1)}>
          −
        </button>
        <div className="flex-1 flex items-center justify-center gap-2 h-11 rounded-lg border border-white/10 bg-base-950">
          <input
            id="sticky-repost-after"
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            className="w-12 bg-transparent text-center text-lg font-semibold tabular-nums outline-none"
            value={value}
            onChange={(e) => set(Number(e.target.value))}
          />
          <span className="text-sm text-slate-400">{value === 1 ? "message" : "messages"}</span>
        </div>
        <button type="button" className={step} aria-label="More messages" disabled={value >= 100} onClick={() => set(value + 1)}>
          +
        </button>
      </div>
      <div className="flex flex-wrap gap-2 mt-2">
        {REPOST_PICKS.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => set(n)}
            className={`min-h-[36px] px-3 rounded-full border text-sm ${n === value ? "border-neon-blue bg-neon-blue/15 text-neon-blue" : "border-white/10 text-slate-300 hover:border-white/25"}`}
          >
            {n === 1 ? "Every message" : n}
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-600 mt-2">
        {value === 1
          ? "Reposts at the bottom after every message."
          : `Waits until ${value} messages have been sent, then reposts at the bottom. Good for busy channels.`}
      </p>
    </div>
  );
}

// "Stop after": when the sticky removes itself. Quick picks count from now;
// "Pick a date" sets an exact time.
const STOP_PICKS: Array<[string, number]> = [
  ["1 hour", 60],
  ["6 hours", 360],
  ["1 day", 1440],
  ["3 days", 4320],
  ["1 week", 10080],
];
function StopAfter({ value, onChange }: { value: string | null; onChange: (iso: string | null) => void }) {
  const [custom, setCustom] = useState(false);
  const chip = (on: boolean) =>
    `min-h-[36px] px-3 rounded-full border text-sm ${on ? "border-neon-blue bg-neon-blue/15 text-neon-blue" : "border-white/10 text-slate-300 hover:border-white/25"}`;
  const past = value ? new Date(value).getTime() <= Date.now() : false;
  return (
    <div className="mb-4">
      <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Stop after</label>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={chip(!value && !custom)} onClick={() => { setCustom(false); onChange(null); }}>
          Never
        </button>
        {STOP_PICKS.map(([name, mins]) => (
          <button key={name} type="button" className={chip(false)} onClick={() => { setCustom(false); onChange(new Date(Date.now() + mins * 60_000).toISOString()); }}>
            {name}
          </button>
        ))}
        <button type="button" className={chip(custom)} onClick={() => setCustom(true)}>
          Pick a date
        </button>
      </div>
      {custom && (
        <div className="mt-3">
          <DateTimeZoneField value={value ?? ""} onChange={(iso) => onChange(iso || null)} clearable />
        </div>
      )}
      <p className={`text-xs mt-2 ${past ? "text-rose-400" : "text-slate-600"}`}>
        {!value
          ? "Stays until you remove it."
          : past
            ? "That time has already passed. Pick a later one, or Never."
            : `Stops ${new Date(value).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}. The bot deletes the post and removes the sticky then.`}
      </p>
    </div>
  );
}

// The full field set — shared by the Active tab's inline editor and the
// Create tab's fresh draft, wired to whichever value/onChange the caller
// passes in.
function StickyFields({
  guildId,
  channelId,
  onChannelChange,
  channelLocked,
  ownKey,
  form,
  onChange,
}: {
  guildId: string;
  channelId: string | null;
  onChannelChange: (id: string | null) => void;
  channelLocked: boolean;
  ownKey: string;
  form: StickyMessageInput;
  onChange: (patch: Partial<StickyMessageInput>) => void;
}) {
  return (
    <>
      <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
        Channel
        <Required />
      </label>
      <ChannelSelect
        guildId={guildId}
        value={channelId}
        onChange={onChannelChange}
        kind="text"
        placeholder={channelLocked ? undefined : "Select a channel…"}
      />
      {channelLocked && <p className="text-xs text-slate-600 -mt-3 mb-4">Channel can't be changed once created.</p>}

      <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Name</label>
      <input
        className="w-full bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
        value={form.label ?? ""}
        maxLength={80}
        placeholder="e.g. R6 stats command"
        onChange={(e) => onChange({ label: e.target.value })}
      />
      <p className="text-xs text-slate-600 mt-1 mb-4">Only shows here in the list. It's never posted in Discord.</p>

      <RepostAfter value={form.repostAfter ?? 1} onChange={(n) => onChange({ repostAfter: n })} />

      <StopAfter value={form.stopAt ?? null} onChange={(stopAt) => onChange({ stopAt })} />

      <ModuleMessage
        key={ownKey}
        guildId={guildId}
        title="Sticky message"
        description="Reposted at the bottom of the channel after new messages."
        ownerKey={`sticky:${ownKey}`}
        savedEmbedId={form.savedEmbedId ?? null}
        onSavedEmbedChange={(id) => onChange({ savedEmbedId: id })}
        seed={() =>
          form.embedEnabled
            ? designFrom({
                content: form.content,
                title: form.embedTitle,
                description: form.embedDescription,
                color: form.embedColor,
                extra: form.embedExtra,
                links: form.buttons,
              })
            : designFrom({ content: form.content, links: form.buttons })
        }
      />
    </>
  );
}

export default function StickyMessagesPage({ params }: { params: { guildId: string } }) {
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>("active");
  const [rows, setRows] = useState<StickyMessageRow[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [channelId, setChannelId] = useState<string | null>(null);
  const [form, setForm] = useState<StickyMessageInput>(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  const [draftChannelId, setDraftChannelId] = useState<string | null>(null);
  const [draft, setDraft] = useState<StickyMessageInput>(EMPTY_FORM);
  // Names a new sticky's own embed until it's saved.
  const [draftKey, setDraftKey] = useState(() => `new-${Date.now().toString(36)}`);
  const [createError, setCreateError] = useState<string | null>(null);

  function refresh() {
    api.getStickyMessages(params.guildId).then(setRows);
  }
  useEffect(refresh, [params.guildId]);
  const [embedNames, setEmbedNames] = useState<Record<string, string>>({});
  useEffect(() => {
    api
      .getSavedEmbeds(params.guildId)
      .then((list) => setEmbedNames(Object.fromEntries(list.map((e) => [e.id, e.name]))))
      .catch(() => null);
  }, [params.guildId]);
  const channelNames = useDiscordNames(params.guildId)?.channels ?? {};
  // What a sticky is called in the list: its name, else whatever best describes it.
  const titleOf = (r: StickyMessageRow) =>
    r.label?.trim() ||
    r.embedTitle?.trim() ||
    (r.savedEmbedId && embedNames[r.savedEmbedId] ? `Saved embed: ${embedNames[r.savedEmbedId]}` : "") ||
    r.content.replace(/[#*_`>~|]/g, "").trim() ||
    "Untitled sticky";

  function resetDraft() {
    setDraftChannelId(null);
    setDraft(EMPTY_FORM);
    setDraftKey(`new-${Date.now().toString(36)}`);
    setCreateError(null);
  }

  function openEdit(row: StickyMessageRow) {
    setEditingId(row.id);
    setChannelId(row.channelId);
    setForm({
      label: row.label ?? "",
      repostAfter: row.repostAfter ?? 1,
      stopAt: row.stopAt ?? null,
      content: row.content,
      embedEnabled: row.embedEnabled,
      embedTitle: row.embedTitle ?? "",
      embedDescription: row.embedDescription ?? "",
      embedColor: row.embedColor ?? "#5865F2",
      buttons: row.buttons,
      embedExtra: row.embedExtra ?? {},
      savedEmbedId: row.savedEmbedId ?? null,
    });
    setError(null);
  }

  async function saveEdit() {
    if (!editingId) return;
    if (!hasMessage(form)) {
      setError("Write a message or pick a saved embed before saving.");
      return;
    }
    if (stopIsPast(form)) {
      setError("The stop time has already passed. Pick a later one, or Never.");
      return;
    }
    setError(null);
    await api.updateStickyMessage(params.guildId, editingId, form);
    setEditingId(null);
    refresh();
  }

  async function create() {
    if (!draftChannelId || !hasMessage(draft)) {
      setCreateError("Select a channel, then write a message or pick a saved embed.");
      return;
    }
    if (stopIsPast(draft)) {
      setCreateError("The stop time has already passed. Pick a later one, or Never.");
      return;
    }
    setCreateError(null);
    await api.addStickyMessage(params.guildId, draftChannelId, draft);
    resetDraft();
    setTab("active");
    refresh();
  }

  async function remove(id: string) {
    if (!(await confirm("Delete this sticky message?"))) return;
    await api.deleteStickyMessage(params.guildId, id);
    if (editingId === id) setEditingId(null);
    refresh();
  }

  const [resendingId, setResendingId] = useState<string | null>(null);
  async function resend(id: string) {
    setResendingId(id);
    await api.resendStickyMessage(params.guildId, id).catch(() => null);
    setResendingId(null);
  }

  return (
    <div>
      <ModuleHeader
        guildId={params.guildId}
        moduleKey="STICKY_MESSAGES"
        title="Sticky Messages"
        description="The bot reposts this message to the bottom of the channel after people send messages there. You pick how many."
      />

      <div className="flex gap-1 mb-5 border-b border-white/5">
        <button
          onClick={() => setTab("active")}
          className={[
            "px-4 py-2 text-sm border-b-2 transition-colors",
            tab === "active" ? "border-neon-blue text-neon-blue" : "border-transparent text-slate-500 hover:text-slate-300",
          ].join(" ")}
        >
          Active Stickies
        </button>
        <button
          onClick={() => {
            resetDraft();
            setTab("create");
          }}
          className={[
            "px-4 py-2 text-sm border-b-2 transition-colors",
            tab === "create" ? "border-neon-blue text-neon-blue" : "border-transparent text-slate-500 hover:text-slate-300",
          ].join(" ")}
        >
          + Create New
        </button>
      </div>

      {tab === "active" &&
        (rows.length === 0 ? (
          <NeonCard>
            <div className="text-center py-10">
              <p className="text-sm text-slate-400 mb-1">No sticky messages yet.</p>
              <p className="text-xs text-slate-600 mb-4">Create one to keep a message pinned to the bottom of a channel.</p>
              <button onClick={() => setTab("create")} className="neon-button-sm">
                + Create New
              </button>
            </div>
          </NeonCard>
        ) : (
          <div className="space-y-3">
            {rows.map((r) => (
              <NeonCard key={r.id}>
                <div className="flex items-center justify-between gap-3">
                  <button className="min-w-0 flex-1 text-left" onClick={() => (editingId === r.id ? setEditingId(null) : openEdit(r))}>
                    <span className="text-slate-300 truncate block">{titleOf(r)}</span>
                    <span className="text-slate-600 text-xs">
                      {[
                        channelNames[r.channelId] ? `#${channelNames[r.channelId].name}` : null,
                        r.savedEmbedId ? "Saved embed" : r.embedEnabled ? "Embed" : "Text",
                        r.buttons.length > 0 ? `${r.buttons.length} button${r.buttons.length === 1 ? "" : "s"}` : null,
                        (r.repostAfter ?? 1) > 1 ? `Every ${r.repostAfter} messages` : null,
                        r.stopAt ? `Stops ${new Date(r.stopAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </button>
                  <div className="flex items-center gap-3 shrink-0">
                    <button onClick={() => resend(r.id)} disabled={resendingId === r.id} className="text-slate-500 hover:text-neon-blue text-xs disabled:opacity-50">
                      {resendingId === r.id ? "Resending…" : "Resend"}
                    </button>
                    <button onClick={() => (editingId === r.id ? setEditingId(null) : openEdit(r))} className="text-slate-500 hover:text-neon-blue text-xs">
                      {editingId === r.id ? "Close" : "Edit"}
                    </button>
                    <button onClick={() => remove(r.id)} className="text-slate-500 hover:text-rose-400 text-xs">
                      Remove
                    </button>
                  </div>
                </div>

                {editingId === r.id && (
                  <div className="mt-4 pt-4 border-t border-white/5">
                    <StickyFields
                      guildId={params.guildId}
                      channelId={channelId}
                      onChannelChange={setChannelId}
                      channelLocked
                      ownKey={r.id}
                      form={form}
                      onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
                    />
                    <button onClick={saveEdit} className="neon-button">
                      Save Changes
                    </button>
                    <FormError message={error} />
                  </div>
                )}
              </NeonCard>
            ))}
          </div>
        ))}

      {tab === "create" && (
        <NeonCard>
          <p className="font-medium mb-3">Add Sticky</p>
          <StickyFields
            guildId={params.guildId}
            channelId={draftChannelId}
            onChannelChange={setDraftChannelId}
            channelLocked={false}
            ownKey={draftKey}
            form={draft}
            onChange={(patch) => setDraft((d) => ({ ...d, ...patch }))}
          />
          <button onClick={create} className="neon-button">
            Set Sticky
          </button>
          <FormError message={createError} />
        </NeonCard>
      )}
    </div>
  );
}

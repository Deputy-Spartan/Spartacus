"use client";

import { useEffect, useState } from "react";
import { NeonCard } from "../ui/NeonCard";
import { PanelHeader } from "../ui/PanelHeader";
import { ChannelSelect } from "../ui/ChannelSelect";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { DateTimeZoneField } from "../ui/DateTimeZoneField";
import { FormError } from "../ui/FormError";
import { Required } from "../ui/Required";
import { useConfirm } from "../ui/ConfirmDialog";
import { ModuleMessage } from "../embedCreator/ModuleMessage";
import { OPTION_COLORS, RsvpOptionsEditor } from "../ui/RsvpOptionsEditor";
import { MAX_RSVP_OPTIONS, type RsvpOption } from "@spartacus/shared";
import { api, type EmbedCreatorEmbed, type EmbedCreatorState, type SquadInput, type SquadRow } from "../../lib/api";

type Design = Pick<EmbedCreatorState, "content" | "embeds" | "components">;

function uid(prefix: string) {
  return prefix + Math.random().toString(36).slice(2, 9);
}
function starterEmbed(): EmbedCreatorEmbed {
  return { id: uid("e"), color: "#FF6B1A", title: "🛡️ Squad up!", description: "Need a full squad. Pick your role below.", fields: [] };
}
const STARTER: RsvpOption[] = [
  { key: "front", emoji: "⚔️", label: "Frontline", color: "red", going: true },
  { key: "loot", emoji: "💰", label: "Loot Runner", color: "green", going: true },
  { key: "support", emoji: "🛡️", label: "Support", color: "blue", going: true },
  { key: "out", emoji: "❌", label: "Can't make it", color: "grey", going: false },
];
function emptyForm(): SquadInput {
  return {
    channelId: "",
    creatorData: { content: "", embeds: [starterEmbed()], components: [] },
    savedEmbedId: null,
    rsvpOptions: STARTER.map((o) => ({ ...o })),
    maxSignups: 6,
    startsAt: null,
    vcEnabled: false,
    vcCategoryId: null,
  };
}

function spotsTaken(row: SquadRow) {
  const going = new Set(row.rsvpOptions.filter((o) => o.going).map((o) => o.key));
  return row.signups.filter((s) => going.has(s.choice)).length;
}
function titleOf(row: SquadRow) {
  return row.creatorData?.embeds?.find((e) => e.title)?.title || row.creatorData?.content || "Squad Sign-up";
}

// Events › Squad Sign-ups: a post with sign-up buttons, a spot limit that
// locks when full, and an optional private voice channel at the start time.
export function SquadSignups({ guildId, onBack }: { guildId: string; onBack: () => void }) {
  const confirm = useConfirm();
  const [rows, setRows] = useState<SquadRow[]>([]);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState<SquadInput>(emptyForm);
  const [formKey, setFormKey] = useState(() => `new-${Date.now().toString(36)}`);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = () => {
    api.getSquads(guildId).then(setRows);
  };
  useEffect(refresh, [guildId]);

  function startNew() {
    setForm(emptyForm());
    setFormKey(`new-${Date.now().toString(36)}`);
    setEditing("new");
    setError(null);
    setNotice(null);
  }
  function startEdit(r: SquadRow, copy = false) {
    setForm({
      channelId: r.channelId,
      creatorData: r.creatorData ?? { content: "", embeds: [starterEmbed()], components: [] },
      savedEmbedId: r.savedEmbedId ?? null,
      rsvpOptions: r.rsvpOptions.map((o) => ({ ...o })),
      maxSignups: r.maxSignups ?? null,
      startsAt: copy ? null : r.startsAt,
      vcEnabled: r.vcEnabled,
      vcCategoryId: r.vcCategoryId ?? null,
    });
    setFormKey(`${copy ? "copy" : "edit"}-${r.id}-${Date.now().toString(36)}`);
    setEditing(copy ? "new" : r.id);
    setError(null);
    setNotice(null);
  }

  async function save() {
    if (!form.channelId) return setError("Pick a channel to post in.");
    if (form.rsvpOptions.length === 0) return setError("Add at least one sign-up button.");
    if (form.rsvpOptions.some((o) => !o.label.trim())) return setError("Give every button a name (or remove the empty one).");
    if (form.vcEnabled && !form.startsAt) return setError("Set a start time so the squad voice channel knows when to open.");
    setError(null);
    setSaving(true);
    try {
      if (editing && editing !== "new") await api.updateSquad(guildId, editing, form);
      else await api.addSquad(guildId, form);
      setNotice(editing === "new" ? "✅ Posting it in the channel within about 15 seconds." : "✅ Saved. The post updates in Discord within about 15 seconds.");
      setEditing(null);
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save this sign-up.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(r: SquadRow) {
    if (!(await confirm("Delete this sign-up? The post and its squad voice channel are removed from Discord too."))) return;
    await api.deleteSquad(guildId, r.id);
    refresh();
  }

  const goingCount = form.rsvpOptions.filter((o) => o.going).length;

  if (editing) {
    return (
      <div>
        <PanelHeader title={editing === "new" ? "New Squad Sign-up" : "Edit Squad Sign-up"} onBack={() => setEditing(null)} />
        <div className="max-w-3xl">
          <NeonCard className="mb-4">
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">
              Channel
              <Required />
            </label>
            <ChannelSelect guildId={guildId} value={form.channelId || null} onChange={(channelId) => setForm({ ...form, channelId })} />
          </NeonCard>

          <NeonCard className="mb-4">
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Sign-up buttons</label>
            <p className="text-xs text-slate-600 mb-2">
              Up to {MAX_RSVP_OPTIONS} buttons, 5 per row. Each one gets its own name list on the post. Turn off &quot;Takes a spot&quot; for buttons like
              &quot;Can&apos;t make it&quot;.
            </p>
            <RsvpOptionsEditor guildId={guildId} options={form.rsvpOptions} onChange={(rsvpOptions) => setForm({ ...form, rsvpOptions })} goingLabel="Takes a spot" />
          </NeonCard>

          <NeonCard className="mb-4">
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <ToggleSwitch enabled={form.maxSignups !== null} onChange={(on) => setForm({ ...form, maxSignups: on ? 6 : null })} label="Limit the spots" />
              Limit the spots
            </label>
            {form.maxSignups !== null && (
              <div className="mt-3 flex items-center gap-3">
                <input
                  type="number"
                  min={1}
                  max={250}
                  aria-label="Number of spots"
                  className="w-24 bg-base-950 border border-white/10 rounded-lg p-2.5 text-sm"
                  value={form.maxSignups}
                  onChange={(e) => setForm({ ...form, maxSignups: Math.max(1, Math.min(250, Number(e.target.value) || 1)) })}
                />
                <span className="text-sm text-slate-400">spots</span>
              </div>
            )}
            <p className="text-xs text-slate-600 mt-2">
              {form.maxSignups !== null
                ? `Once ${form.maxSignups} people are in, it locks: nobody new can join. If someone drops out, their spot opens up again.`
                : "No limit. Anyone can sign up."}
              {goingCount === 0 && " No button takes a spot yet, so nobody would count toward the limit."}
            </p>
          </NeonCard>

          <NeonCard className="mb-4">
            <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Start time (optional)</label>
            <DateTimeZoneField value={form.startsAt ?? ""} onChange={(v) => setForm({ ...form, startsAt: v || null, vcEnabled: v ? form.vcEnabled : false })} clearable />
            <p className="text-xs text-slate-600 mt-2">Shows on the post with a countdown.</p>

            <label className={`flex items-center gap-2 text-sm mt-4 ${form.startsAt ? "text-slate-300" : "text-slate-600"}`}>
              <ToggleSwitch
                enabled={form.vcEnabled}
                onChange={(vcEnabled) => (form.startsAt ? setForm({ ...form, vcEnabled }) : setError("Set a start time first."))}
                label="Make a private squad voice channel at the start time"
              />
              Make a private squad voice channel at the start time
            </label>
            {form.vcEnabled && (
              <div className="mt-3">
                <p className="text-xs text-slate-500 mb-2">
                  Only the people who took a spot can join it. Anyone who signs up later is let in too. The bot pings the squad when it opens, and deletes the
                  channel once everyone has left for 15 minutes. If nobody joins, it waits an hour. If it closes too early, tap Reopen voice.
                </p>
                <label className="text-xs uppercase tracking-wide text-slate-500 block mb-2">Put it in this category (optional)</label>
                <ChannelSelect guildId={guildId} kind="category" value={form.vcCategoryId} onChange={(vcCategoryId) => setForm({ ...form, vcCategoryId: vcCategoryId || null })} />
                <p className="text-xs text-slate-600 mt-1">No roles needed. Spartacus just needs the Manage Channels permission.</p>
              </div>
            )}
          </NeonCard>

          {/* The post design: same editor as Announcements. */}
        </div>
        <ModuleMessage
          key={formKey}
          guildId={guildId}
          title="Sign-up post"
          description="What gets posted. The start time, spots and name lists are added to the first embed, with the buttons under it."
          ownerKey={`squad:${formKey}`}
          savedEmbedId={form.savedEmbedId}
          onSavedEmbedChange={(savedEmbedId) => setForm((f) => ({ ...f, savedEmbedId }))}
          seed={() => ({ content: "", embeds: [starterEmbed()], components: [] })}
          tokens={[
            { token: "{start}", description: "The start time" },
            { token: "{starts_in}", description: "The start time, as a countdown" },
          ]}
          tokenValues={{ "{start}": form.startsAt ? new Date(form.startsAt).toLocaleString() : "Saturday 8:00 PM", "{starts_in}": "in 2 days" }}
          moduleButtons={form.rsvpOptions.map((o) => ({ label: o.label || "Button", emoji: o.emoji || null, style: OPTION_COLORS.find((c) => c.value === o.color)?.style }))}
          reservedRows={Math.ceil(form.rsvpOptions.length / 5)}
          inline={{
            value: form.creatorData as Design,
            onChange: (next) => setForm((f) => ({ ...f, creatorData: { ...f.creatorData, ...next } })),
          }}
        >
          <button onClick={save} disabled={saving} className="neon-button">
            {saving ? "Saving…" : editing === "new" ? "Post Sign-up" : "Save Changes"}
          </button>
          <FormError message={error} />
        </ModuleMessage>
      </div>
    );
  }

  const now = Date.now();
  return (
    <div>
      <PanelHeader title="Squad Sign-ups" onBack={onBack} />
      <NeonCard>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <p className="text-sm text-slate-400 max-w-xl">
            Post sign-up buttons that add names to the post. Set a number of spots and it locks when full. Add a start time to open a private voice channel for
            just the squad.
          </p>
          <button onClick={startNew} className="neon-button-sm">
            + New Sign-up
          </button>
        </div>
        {notice && <p className="text-xs text-emerald-400 mb-3">{notice}</p>}
        {rows.length === 0 ? (
          <p className="text-sm text-slate-500 py-4 text-center">No sign-ups yet.</p>
        ) : (
          <div className="space-y-3">
            {rows.map((r) => {
              const taken = spotsTaken(r);
              const full = r.maxSignups !== null && taken >= r.maxSignups;
              const past = r.startsAt ? new Date(r.startsAt).getTime() < now : false;
              return (
                <div key={r.id} className={`rounded-lg p-3 bg-base-950 border-l-2 ${full ? "border-amber-400" : "border-neon-blue"} ${past ? "opacity-70" : ""}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{titleOf(r)}</p>
                      <p className="text-xs text-slate-500 mt-1">
                        {r.maxSignups !== null ? `${full ? "🔒 Full" : "👥"} ${taken}/${r.maxSignups} spots` : `👥 ${taken} signed up`}
                        {r.startsAt ? ` · starts ${new Date(r.startsAt).toLocaleString()}` : ""}
                        {r.vcEnabled ? (r.vcChannelId && !r.vcClosedAt ? " · 🔊 voice open" : r.vcClosedAt ? " · voice closed" : " · 🔊 voice at start") : ""}
                        {!r.messageId ? " · posting…" : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {r.vcEnabled && r.vcClosedAt && (
                        <button
                          onClick={async () => {
                            const ok = await api.reopenSquadVoice(guildId, r.id).then(() => true).catch(() => false);
                            setNotice(ok ? "Reopening the squad voice. It shows up in Discord in about 15 seconds." : "Couldn't reopen it. Try again in a moment.");
                            refresh();
                          }}
                          className="text-neon-blue hover:text-white text-xs font-medium"
                        >
                          Reopen voice
                        </button>
                      )}
                      <button onClick={() => startEdit(r, true)} className="text-neon-blue hover:text-white text-xs font-medium">
                        Repost
                      </button>
                      <button onClick={() => startEdit(r)} className="text-slate-500 hover:text-neon-blue text-xs">
                        Edit
                      </button>
                      <button onClick={() => remove(r)} className="text-slate-500 hover:text-rose-400 text-xs">
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </NeonCard>
    </div>
  );
}

"use client";

import { useState } from "react";
import { LIVE_VARIABLES } from "@spartacus/shared";
import { api, type EmbedCreatorPresetRow } from "../../lib/api";
import { combinedStatus, useTool } from "../../lib/useTool";
import { ChannelSelect } from "../ui/ChannelSelect";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { SaveStatus } from "../ui/SaveStatus";
import { NumberInput, SettingRow, SettingsSection } from "../ui/Settings";
import { btnGhost, card, input, RemoveButton } from "../tools/ToolBits";

const newId = () => Math.random().toString(36).slice(2, 10);

function PresetPick({ presets, value, onChange }: { presets: EmbedCreatorPresetRow[]; value: string; onChange: (id: string) => void }) {
  return (
    <select className={input} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Saved embed">
      <option value="">Pick a saved embed…</option>
      {presets.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

export function EmbedToolsTab({ guildId, presets }: { guildId: string; presets: EmbedCreatorPresetRow[] }) {
  const lib = useTool(guildId, "embedLibrary");
  const live = useTool(guildId, "liveEmbeds");
  const books = useTool(guildId, "embedBooks");
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({});
  // Boards and guides only save once they have a saved embed and channel; drafts live here until then.
  const [draftBoards, setDraftBoards] = useState<{ id: string; presetId: string; channelId: string; minutes: number }[]>([]);

  const all = [lib, live, books];
  if (all.some((t) => t.error)) return <p className="text-rose-400">{all.find((t) => t.error)?.error}</p>;
  if (!lib.value || !live.value || !books.value) return <p className="text-slate-400">Loading…</p>;
  const brand = lib.value.brand;
  const boards = [...live.value.boards, ...draftBoards.filter((d) => !live.value!.boards.some((b) => b.id === d.id))];

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setMsg((m) => ({ ...m, [key]: { ok: true, text: "Working…" } }));
    try {
      await Promise.all(all.map((t) => t.save()));
      await fn();
      setMsg((m) => ({ ...m, [key]: { ok: true, text: ok } }));
    } catch (e) {
      setMsg((m) => ({ ...m, [key]: { ok: false, text: e instanceof Error ? e.message : "That didn't work." } }));
    }
  };
  const note = (k: string) => msg[k] && <p className={`text-xs ${msg[k].ok ? "text-emerald-400" : "text-rose-400"}`}>{msg[k].text}</p>;

  const setBoard = (id: string, patch: Partial<(typeof boards)[number]>) => {
    const next = boards.map((b) => (b.id === id ? { ...b, ...patch } : b));
    setDraftBoards(next);
    live.set({ boards: next.filter((b) => b.presetId && b.channelId) });
  };

  return (
    <div>
      <SettingsSection title="🎨 Brand defaults" description="Your colors and footer. Every new embed you start in the Embed Creator begins with these.">
        <SettingRow label="Color">
          <input type="color" className="h-9 w-16 rounded border border-white/10 bg-transparent" value={brand.color || "#f97316"} onChange={(e) => lib.set({ brand: { ...brand, color: e.target.value } })} aria-label="Brand color" />
        </SettingRow>
        <SettingRow label="Footer text" wide>
          <input className={`${input} w-full`} maxLength={200} placeholder="Outpost Gaming · play fair" value={brand.footerText} onChange={(e) => lib.set({ brand: { ...brand, footerText: e.target.value } })} aria-label="Footer text" />
        </SettingRow>
        <SettingRow label="Footer icon link" wide>
          <input className={`${input} w-full`} placeholder="https://…png" value={brand.footerIconUrl} onChange={(e) => lib.set({ brand: { ...brand, footerIconUrl: e.target.value } })} aria-label="Footer icon link" />
        </SettingRow>
        <SettingRow label="Author name" wide>
          <input className={`${input} w-full`} maxLength={100} placeholder="Leave empty for none" value={brand.authorName} onChange={(e) => lib.set({ brand: { ...brand, authorName: e.target.value } })} aria-label="Author name" />
        </SettingRow>
        <SettingRow label="Author icon link" wide>
          <input className={`${input} w-full`} placeholder="https://…png" value={brand.authorIconUrl} onChange={(e) => lib.set({ brand: { ...brand, authorIconUrl: e.target.value } })} aria-label="Author icon link" />
        </SettingRow>
      </SettingsSection>

      <SettingsSection title="🔄 Self-updating boards" description="A saved embed that refreshes itself, like a server stats board. Use live variables (below) in it.">
        <SettingRow label="Self-updating boards">
          <ToggleSwitch enabled={live.value.enabled} onChange={(on) => live.set({ enabled: on })} label="Self-updating boards" />
        </SettingRow>
        <div className="flex flex-col gap-3 py-3">
          {boards.map((b) => (
            <div key={b.id} className={card}>
              <PresetPick presets={presets} value={b.presetId} onChange={(id) => setBoard(b.id, { presetId: id })} />
              <div className="grid gap-2 md:grid-cols-2">
                <ChannelSelect guildId={guildId} value={b.channelId || null} onChange={(id) => setBoard(b.id, { channelId: id || "" })} placeholder="Post in…" />
                <NumberInput label="Refresh every (minutes)" value={b.minutes} min={5} max={1440} onChange={(n) => setBoard(b.id, { minutes: n })} />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button type="button" className={btnGhost} disabled={!b.presetId || !b.channelId} onClick={() => run(b.id, () => api.refreshEmbedBoard(guildId, b.id), "Posted / refreshed now.")}>
                  Post or refresh now
                </button>
                <RemoveButton
                  onClick={() => {
                    const next = boards.filter((x) => x.id !== b.id);
                    setDraftBoards(next);
                    live.set({ boards: next.filter((x) => x.presetId && x.channelId) });
                  }}
                  label="Remove this board"
                />
              </div>
              {note(b.id)}
            </div>
          ))}
          <div>
            <button type="button" className={btnGhost} disabled={boards.length >= 10} onClick={() => setDraftBoards([...boards, { id: newId(), presetId: "", channelId: "", minutes: 10 }])}>
              + Add a board
            </button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="📖 Page-flip guides" description="One post with a page menu, like a help guide. Each page is a saved embed. When someone picks a page, only they see it, with Back and Next buttons.">
        <div className="flex flex-col gap-3 py-3">
          {books.value.books.map((bk, n) => {
            const edit = (patch: Partial<typeof bk>) => books.set({ books: books.value!.books.map((x, i) => (i === n ? { ...x, ...patch } : x)) });
            return (
              <div key={bk.id} className={card}>
                <input className={input} maxLength={80} placeholder="Guide name, e.g. Server help" value={bk.name} onChange={(e) => edit({ name: e.target.value })} aria-label="Guide name" />
                <ChannelSelect guildId={guildId} value={bk.channelId} onChange={(id) => edit({ channelId: id || null })} placeholder="Post in…" />
                {bk.pages.map((p, pn) => (
                  <div key={pn} className="grid gap-2 md:grid-cols-[1fr_1fr_auto]">
                    <input className={input} maxLength={80} placeholder={`Page ${pn + 1} name`} value={p.label} onChange={(e) => edit({ pages: bk.pages.map((x, i) => (i === pn ? { ...x, label: e.target.value } : x)) })} aria-label={`Page ${pn + 1} name`} />
                    <PresetPick presets={presets} value={p.presetId} onChange={(id) => edit({ pages: bk.pages.map((x, i) => (i === pn ? { ...x, presetId: id } : x)) })} />
                    <RemoveButton onClick={() => edit({ pages: bk.pages.filter((_, i) => i !== pn) })} label="Remove page" />
                  </div>
                ))}
                <div className="flex flex-wrap items-center gap-3">
                  <button type="button" className={btnGhost} disabled={bk.pages.length >= 25 || presets.length === 0} onClick={() => edit({ pages: [...bk.pages, { presetId: presets[0].id, label: `Page ${bk.pages.length + 1}` }] })}>
                    + Add a page
                  </button>
                  <button type="button" className={btnGhost} disabled={!bk.channelId} onClick={() => run(bk.id, () => api.postEmbedBook(guildId, bk.id), "Posted.")}>
                    Post it
                  </button>
                  <RemoveButton onClick={() => books.set({ books: books.value!.books.filter((_, i) => i !== n) })} label="Remove this guide" />
                </div>
                {note(bk.id)}
              </div>
            );
          })}
          {presets.length === 0 ? (
            <p className="text-xs text-slate-500">Save some embeds first. Each one becomes a page.</p>
          ) : (
            <div>
              <button type="button" className={btnGhost} disabled={books.value.books.length >= 10} onClick={() => books.set({ books: [...books.value!.books, { id: newId(), name: "New guide", channelId: null, pages: [{ presetId: presets[0].id, label: "Page 1" }] }] })}>
                + Add a guide
              </button>
            </div>
          )}
        </div>
      </SettingsSection>

      <SettingsSection title="🔢 Live variables" description="Type these anywhere in an embed. They fill in when it's posted, and refresh on self-updating boards. (Discord doesn't tell bots who is online, so there's no online count.)">
        <ul className="grid gap-1 py-3 text-sm md:grid-cols-2">
          {LIVE_VARIABLES.map((v) => (
            <li key={v.token}>
              <code className="rounded bg-white/5 px-1.5 py-0.5 text-neon-blue">{v.token}</code> <span className="text-slate-400">{v.what}</span>
            </li>
          ))}
        </ul>
      </SettingsSection>

      <SettingsSection title="📝 Form buttons" description="Add a button to any embed, set its action to Open a form, and write up to 5 questions. Answers post to the staff channel you pick.">
        <p className="py-3 text-sm text-slate-400">Set it up under Buttons &amp; Select Menus while building an embed (All options view).</p>
      </SettingsSection>

      <SaveStatus status={combinedStatus(all.map((t) => t.status))} onSave={() => Promise.all(all.map((t) => t.save()))} />
    </div>
  );
}

"use client";

import { useState } from "react";
import { importMessageJson, type ImportedMessage } from "@spartacus/shared";
import { api, type EmbedCreatorState } from "../../lib/api";
import { useConfirm } from "../ui/ConfirmDialog";

const uid = (p: string) => p + Math.random().toString(36).slice(2, 9);

// Turns pasted JSON or an AI-read screenshot into the builder's own state.
export function toBuilderState(m: ImportedMessage, keep: EmbedCreatorState): EmbedCreatorState {
  return {
    ...keep,
    content: m.content,
    embeds: (m.embeds.length ? m.embeds : [{ fields: [] }]).map((e) => ({ ...e, color: e.color ?? "#7B99BC", fields: e.fields ?? [], id: uid("e") })),
    components: m.buttons.map((row) => ({
      id: uid("r"),
      type: "buttons" as const,
      items: row.map((b) =>
        b.style === "link" && b.url
          ? { id: uid("b"), kind: "link" as const, label: b.label, url: b.url, emoji: b.emoji }
          : { id: uid("b"), kind: "button" as const, label: b.label, style: b.style === "link" ? ("secondary" as const) : b.style, emoji: b.emoji },
      ),
    })),
  };
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function BuilderExtras({ guildId, state, setState, presetId }: { guildId: string; state: EmbedCreatorState; setState: (s: EmbedCreatorState) => void; presetId?: string }) {
  const confirm = useConfirm();
  const [panel, setPanel] = useState<null | "json" | "history">(null);
  const [json, setJson] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [history, setHistory] = useState<{ at: string; by: string; data: EmbedCreatorState }[] | null>(null);

  const replace = async (next: EmbedCreatorState, what: string) => {
    const hasWork = state.content || state.embeds.some((e) => e.title || e.description || e.fields.length);
    if (hasWork && !(await confirm(`This replaces what's in the builder now with ${what}.`, { title: "Replace the builder?", confirmLabel: "Replace" }))) return false;
    setState(next);
    return true;
  };

  async function importJson() {
    const r = importMessageJson(json);
    if ("error" in r) return setNote({ ok: false, text: r.error });
    if (await replace(toBuilderState(r, state), "the imported message")) {
      setNote({ ok: true, text: `Imported ${r.embeds.length} embed${r.embeds.length === 1 ? "" : "s"} with ${r.embeds.reduce((n, e) => n + e.fields.length, 0)} fields and ${r.buttons.flat().length} buttons.` });
      setPanel(null);
      setJson("");
    }
  }

  async function fromImage(file: File) {
    if (file.size > 5_000_000) return setNote({ ok: false, text: "Pick a picture under 5 MB." });
    setBusy(true);
    setNote({ ok: true, text: "Reading the picture… (about 10 seconds)" });
    try {
      const data = await new Promise<string>((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(String(r.result).split(",")[1] ?? "");
        r.onerror = () => rej(new Error("Couldn't read that file."));
        r.readAsDataURL(file);
      });
      const out = await api.embedFromImage(guildId, data, file.type);
      if (await replace(toBuilderState(out, state), "the embed built from your picture")) setNote({ ok: true, text: "Built from your picture. Check the words, then save or post." });
      else setNote(null);
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't build from that picture." });
    }
    setBusy(false);
  }

  async function testDm() {
    setBusy(true);
    try {
      await api.sendEmbedTestDm(guildId, { content: state.content, embeds: state.embeds });
      setNote({ ok: true, text: "Sent to your DMs. Check how it looks on your phone." });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't DM you." });
    }
    setBusy(false);
  }

  async function openHistory() {
    if (!presetId) return;
    setPanel(panel === "history" ? null : "history");
    setHistory(null);
    setHistory(await api.getEmbedHistory(guildId, presetId).catch(() => []));
  }

  const chip = "rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-neon-blue/40 disabled:opacity-40";
  return (
    <div className="mb-4 rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={chip} onClick={() => setPanel(panel === "json" ? null : "json")}>
          📋 Import JSON
        </button>
        <label className={`${chip} cursor-pointer`}>
          🖼️ From a screenshot
          <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" disabled={busy} onChange={(e) => e.target.files?.[0] && void fromImage(e.target.files[0])} />
        </label>
        <button type="button" className={chip} disabled={busy} onClick={testDm}>
          📱 Send me a test
        </button>
        {presetId && (
          <button type="button" className={chip} onClick={openHistory}>
            🕘 History
          </button>
        )}
      </div>

      {panel === "json" && (
        <div className="mt-3 flex flex-col gap-2">
          <textarea className="min-h-[140px] rounded-lg border border-white/10 bg-base-950 p-2.5 font-mono text-xs" placeholder='{"content": "Hi", "embeds": [{"title": "Rules", "description": "…"}]}' value={json} onChange={(e) => setJson(e.target.value)} aria-label="Message JSON" />
          <p className="text-[11px] text-slate-500">Works with JSON from Discohook and other embed makers, a raw Discord message, or a single embed.</p>
          <div>
            <button type="button" className="neon-button-sm" disabled={!json.trim()} onClick={importJson}>
              Import
            </button>
          </div>
        </div>
      )}

      {panel === "history" && (
        <div className="mt-3">
          {!history ? (
            <p className="text-xs text-slate-400">Loading…</p>
          ) : history.length === 0 ? (
            <p className="text-xs text-slate-500">No older versions yet. Each save from now on keeps the version before it (last 20).</p>
          ) : (
            <ul className="divide-y divide-white/5">
              {history.map((h, n) => (
                <li key={n} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <span className="text-slate-300">
                    {when(h.at)} <span className="text-slate-500">· replaced by {h.by} · {h.data.embeds?.[0]?.title || h.data.content?.slice(0, 40) || "untitled"}</span>
                  </span>
                  <button
                    type="button"
                    className="text-neon-blue hover:underline"
                    onClick={async () => {
                      if (await replace({ ...state, content: h.data.content ?? "", embeds: h.data.embeds ?? [], components: h.data.components ?? [] }, `the version from ${when(h.at)}`)) {
                        setNote({ ok: true, text: `Restored the ${when(h.at)} version. It saves by itself in a moment.` });
                        setPanel(null);
                      }
                    }}
                  >
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {note && <p className={`mt-2 text-xs ${note.ok ? "text-emerald-400" : "text-rose-400"}`}>{note.text}</p>}
    </div>
  );
}

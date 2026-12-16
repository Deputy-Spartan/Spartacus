"use client";

import { useState } from "react";
import { api, type BotMessageEmbed, type BotMessageView } from "../../lib/api";
import { ToggleSwitch } from "../ui/ToggleSwitch";
import { btnBlue, btnGhost, input, Msg } from "./ToolBits";

// Edit any message Spartacus posted: paste its link, change the text or
// embed, save. Posts sent to several channels can be updated together.
export function BotMessageEditor({ guildId }: { guildId: string }) {
  const [link, setLink] = useState("");
  const [view, setView] = useState<BotMessageView | null>(null);
  const [content, setContent] = useState("");
  const [embed, setEmbed] = useState<BotMessageEmbed | null>(null);
  const [markEdited, setMarkEdited] = useState(true);
  const [allCopies, setAllCopies] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | undefined>();

  async function open() {
    setBusy(true);
    setMsg(undefined);
    try {
      const v = await api.getBotMessage(guildId, link.trim());
      setView(v);
      setContent(v.content.replace(/\n-# ✏️ edited .*$/u, ""));
      setEmbed(v.embed);
    } catch (e) {
      setView(null);
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    try {
      const r = await api.saveBotMessage(guildId, { link: link.trim(), content, embed, markEdited, allCopies });
      setMsg({ ok: true, text: r.saved > 1 ? `Saved. Updated ${r.saved} copies.` : "Saved. The message in Discord was updated." });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  const setE = (patch: Partial<BotMessageEmbed>) => setEmbed((e) => (e ? { ...e, ...patch } : e));

  return (
    <div className="flex flex-col gap-3 py-3">
      <div className="flex flex-wrap gap-2">
        <input className={`${input} flex-1 min-w-[260px]`} placeholder="Paste a message link (right-click the message → Copy Message Link)" value={link} onChange={(e) => setLink(e.target.value)} aria-label="Message link" />
        <button type="button" className={btnBlue} disabled={busy || !link.trim()} onClick={open}>
          {busy && !view ? "Opening…" : "Open"}
        </button>
      </div>
      {view && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-slate-400">
            Message in #{view.channelName}
            {view.moreEmbeds ? ` · it has ${view.moreEmbeds} more embed(s), which stay as they are` : ""}
          </p>
          <label className="flex flex-col gap-1 text-sm text-slate-300">
            Text
            <textarea className={`${input} min-h-[110px]`} maxLength={1900} value={content} onChange={(e) => setContent(e.target.value)} />
          </label>
          {embed ? (
            <div className="flex flex-col gap-2 rounded-lg border-l-4 bg-white/[0.03] p-3" style={{ borderColor: embed.color }}>
              <input className={input} placeholder="Embed title" maxLength={256} value={embed.title} onChange={(e) => setE({ title: e.target.value })} aria-label="Embed title" />
              <textarea className={`${input} min-h-[120px]`} placeholder="Embed text" maxLength={4000} value={embed.description} onChange={(e) => setE({ description: e.target.value })} aria-label="Embed text" />
              <div className="flex flex-wrap gap-2">
                <input type="color" className="h-10 w-14 rounded bg-transparent" value={embed.color} onChange={(e) => setE({ color: e.target.value })} aria-label="Embed color" />
                <input className={`${input} flex-1`} placeholder="Footer" maxLength={2048} value={embed.footer} onChange={(e) => setE({ footer: e.target.value })} aria-label="Footer" />
              </div>
              <input className={input} placeholder="Image link (https://…)" value={embed.image} onChange={(e) => setE({ image: e.target.value })} aria-label="Image link" />
              <div>
                <button type="button" className={btnGhost} onClick={() => setEmbed({ title: "", description: "", color: "#f97316", footer: "", image: "", url: "" })}>
                  Clear the embed
                </button>
              </div>
            </div>
          ) : (
            <div>
              <button type="button" className={btnGhost} onClick={() => setEmbed({ title: "", description: "", color: "#f97316", footer: "", image: "", url: "" })}>
                + Add an embed
              </button>
            </div>
          )}
          <label className="flex items-center gap-3 text-sm text-slate-300">
            <ToggleSwitch enabled={markEdited} onChange={setMarkEdited} label='Add "edited" with today&apos;s date' size="sm" />
            Add a small &quot;edited Dec 16&quot; line
          </label>
          {view.copies > 0 && (
            <label className="flex items-center gap-3 text-sm text-slate-300">
              <ToggleSwitch enabled={allCopies} onChange={setAllCopies} label="Update every copy" size="sm" />
              Also update the {view.copies} other copies (it was posted to several channels)
            </label>
          )}
          <div>
            <button type="button" className={btnBlue} disabled={busy} onClick={save}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        </div>
      )}
      <Msg m={msg} />
    </div>
  );
}

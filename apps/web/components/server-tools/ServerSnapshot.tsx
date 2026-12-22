"use client";

import { useState } from "react";
import { api } from "../../lib/api";
import { btnBlue, btnGhost, Msg } from "../tools/ToolBits";

type Note = { ok: boolean; text: string } | undefined;

// One button that reads the whole server (roles, categories, channels, who
// can see/post where, last activity, what Spartacus uses) into plain text you
// can copy or download and hand to whoever is helping tidy the server.
export function ServerSnapshot({ guildId }: { guildId: string }) {
  const [busy, setBusy] = useState(false);
  const [snap, setSnap] = useState<{ text: string; name: string; takenAt: string } | null>(null);
  const [note, setNote] = useState<Note>();

  async function take() {
    setBusy(true);
    setNote({ ok: true, text: "Reading the server… big servers can take up to a minute." });
    try {
      const s = await api.getServerSnapshot(guildId);
      setSnap(s);
      setNote({ ok: true, text: `Done: ${s.text.split("\n").length} lines.` });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't take the snapshot." });
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!snap) return;
    try {
      await navigator.clipboard.writeText(snap.text);
      setNote({ ok: true, text: "Copied. Paste it wherever you need it." });
    } catch {
      setNote({ ok: false, text: "Your browser blocked copying. Use Download instead." });
    }
  }

  function download() {
    if (!snap) return;
    const url = URL.createObjectURL(new Blob([snap.text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${snap.name.replace(/[^\w-]+/g, "-")}-snapshot-${snap.takenAt.slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnBlue} onClick={take} disabled={busy}>
          {busy ? "Reading…" : snap ? "Take a new snapshot" : "📸 Take snapshot"}
        </button>
        {snap && (
          <>
            <button type="button" className={btnGhost} onClick={copy}>
              Copy all
            </button>
            <button type="button" className={btnGhost} onClick={download}>
              Download .txt
            </button>
          </>
        )}
      </div>
      <Msg m={note} />
      {snap && (
        <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap rounded-lg border border-white/10 bg-black/30 p-3 text-xs leading-relaxed text-slate-300">
          {snap.text}
        </pre>
      )}
    </div>
  );
}

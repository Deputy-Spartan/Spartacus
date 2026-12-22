"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { useConfirm } from "../ui/ConfirmDialog";
import { btnBlue, btnGhost, Msg } from "../tools/ToolBits";
import { SettingsSection } from "../ui/Settings";

type Data = Awaited<ReturnType<typeof api.getServerCleanup>>;
type Note = { ok: boolean; text: string } | undefined;

// The clean-up picked from the snapshot review: Check lists each step and
// whether it's still to do; Apply does them all (owner only), with a backup first.
// Shows nothing on servers without a plan.
export function ServerCleanup({ guildId }: { guildId: string }) {
  const confirm = useConfirm();
  const [data, setData] = useState<Data | null>(null);
  const [note, setNote] = useState<Note>();
  const [busy, setBusy] = useState(false);
  const poll = useRef<ReturnType<typeof setTimeout>>();

  async function check(quiet = false) {
    if (!quiet) setNote({ ok: true, text: "Checking the server…" });
    try {
      const d = await api.getServerCleanup(guildId);
      setData(d);
      if (d.job?.running) {
        poll.current = setTimeout(() => check(true), 2500);
        setNote({ ok: true, text: "Working… this can take a minute or two. You can leave this page." });
      } else if (!quiet) setNote(undefined);
      else if (d.job) setNote(d.job.error ? { ok: false, text: d.job.error } : { ok: true, text: "Finished. The list below shows what's left (should be nothing)." });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't check." });
    }
  }
  useEffect(() => {
    api.getServerCleanup(guildId).then(setData).catch(() => setData({ available: false }));
    return () => clearTimeout(poll.current);
  }, [guildId]);

  if (!data?.available) return null;
  const todo = (data.steps ?? []).filter((s) => s.todo);
  const job = data.job;

  async function apply() {
    const ok = await confirm(
      "This changes your Discord server: it moves, renames, makes and deletes channels and roles as listed. A backup is saved first (Server Backup page), but deleted channels lose their messages.",
      { title: `Apply ${todo.length} clean-up steps?` },
    );
    if (!ok) return;
    setBusy(true);
    try {
      await api.applyServerCleanup(guildId);
      await check(true);
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : "Couldn't start the clean-up." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <SettingsSection title="🧹 Server clean-up" description="The clean-up you picked from the snapshot review. ✅ steps are done; Apply does the rest in one go (server owner only). A backup is saved first.">
    <div className="flex flex-col gap-3">
      {(data.blockers ?? []).map((b) => (
        <p key={b} className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-sm text-amber-200">⚠️ {b}</p>
      ))}
      {!job?.running && (
        <ul className="flex flex-col gap-2">
          {(data.steps ?? []).map((s) => (
            <li key={s.id} className="flex gap-2 text-sm">
              <span aria-hidden>{s.todo ? "⬜" : "✅"}</span>
              <span>
                <span className={s.todo ? "text-slate-200" : "text-slate-500 line-through"}>{s.label}</span>
                {s.todo && <span className="block text-xs text-slate-500">{s.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnBlue} onClick={apply} disabled={busy || !!job?.running || !todo.length || !!data.blockers?.length}>
          {job?.running ? "Working…" : todo.length ? `🧹 Apply clean-up (${todo.length} steps)` : "All done"}
        </button>
        <button type="button" className={btnGhost} onClick={() => check()} disabled={!!job?.running}>
          Check again
        </button>
      </div>
      <Msg m={note} />
      {job && job.log.length > 0 && (
        <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-lg border border-white/10 bg-black/30 p-3 text-xs leading-relaxed text-slate-300">
          {job.log.map((l) => `• ${l}`).join("\n")}
        </pre>
      )}
    </div>
    </SettingsSection>
  );
}

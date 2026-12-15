"use client";

import { useEffect, useRef, useState } from "react";
import { CYCLE_DEFAULTS, CYCLE_EFFECTS, CYCLE_KINDS, CYCLE_NAMES, CYCLE_SECONDS, CANVAS_SIZES, TALL_H, TALL_SIZES, TALL_W, cycleMode, cycleShared, type CycleKind, type CycleMode, type OverlayCycle } from "@spartacus/shared";
import { NeonCard } from "../../../../../components/ui/NeonCard";
import { PageGuideButton } from "../../../../../components/nav/PageGuideButton";
import { ShowOnStream, pushVisibility, useOverlayVisibility } from "../../../../../components/streaming/ShowOnStream";
import { CanvasPicker, Choices, EditorSplit, ObsCard, OBS_H, OBS_W, PreviewPane, ScreenTop, TALL_NOTE, WIDE_NOTE, Toggle, button, hint, spotFor, useScreen } from "../../../../../components/streaming/CounterParts";
import { useAutoSave } from "../../../../../lib/useAutoSave";
import { api } from "../../../../../lib/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

const MODES: Array<[CycleMode, string, string]> = [
  ["off", "Off", "bg-slate-600 text-white"],
  ["always", "Always", "bg-sky-500 text-white"],
  ["cycle", "Cycle", "bg-amber-400 text-slate-900"],
];

// Streaming › Overlays › Overlay cycle: counters and boxes take turns in one
// OBS spot. Off hides one, Always keeps it in its own OBS source, Cycle puts
// it in the turn-taking spot (and hides its own source so it never shows twice).
export default function OverlayCyclePage({ params }: { params: { guildId: string } }) {
  const guildId = params.guildId;
  const [cycle, setCycle] = useState<OverlayCycle | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const frame = useRef<HTMLIFrameElement | null>(null);
  const { vis, shown } = useOverlayVisibility(guildId);
  // Wide and Tall each keep their own look (effect, dots, bar, spot, size); what's in it and the timing are the same.
  const scr = useScreen(cycle, setCycle, cycleShared);

  useEffect(() => {
    api.getOverlayCycle(guildId).then(setCycle).catch(() => setFailed(true));
  }, [guildId]);

  const status = useAutoSave(cycle, async () => {
    if (cycle) await api.saveOverlayCycle(guildId, cycle);
  });

  if (failed) return <p className="text-rose-300">Couldn&apos;t load the overlay cycle. Refresh the page to try again.</p>;
  if (!cycle) return <p className="text-slate-400">Loading…</p>;

  const tall = scr.tall;
  const view = scr.shown ?? cycle;
  const update = (patch: Partial<OverlayCycle>) => scr.edit(patch);

  async function setMode(id: CycleKind, mode: CycleMode) {
    setBusy(id);
    setErr("");
    try {
      const r = await api.setCycleMode(guildId, id, mode);
      setCycle((c) => (c ? { ...c, list: r.cycle.list } : r.cycle));
      pushVisibility(r.visibility);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't change it. Try again.");
    } finally {
      setBusy(null);
    }
  }
  const move = (i: number, by: number) => {
    const list = [...cycle.list];
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    update({ list });
  };

  const src = `/overlays/cycle.html?${new URLSearchParams({ preview: "1", g: guildId, api: API_URL, ...(tall ? { vert: "1" } : {}) })}`;
  // Where you dragged it and its size aren't settings to put back here (their own controls do that).
  const { list: _l, ox: _x, oy: _y, tx: _tx, ty: _ty, zw: _zw, zt: _zt, canvasW: _cw, canvasH: _ch, tallW: _tw, tallH: _th, vt: _vt, ...defaults } = CYCLE_DEFAULTS;
  const changed = (Object.keys(defaults) as Array<keyof typeof defaults>).some((k) => view[k] !== defaults[k]);

  return (
    <div className="max-w-6xl">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold">🔄 Overlay cycle</h1>
          <p className="text-slate-400 text-sm mt-1">Your counters and boxes take turns in one spot on stream.</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <ShowOnStream guildId={guildId} id="cycle" />
          <PageGuideButton guildId={guildId} inline />
        </div>
      </div>

      <ScreenTop {...scr.top} />

      <EditorSplit
        preview={
          <PreviewPane
            src={src}
            w={tall ? cycle.tallW || TALL_W : cycle.canvasW || OBS_W}
            h={tall ? cycle.tallH || TALL_H : cycle.canvasH || OBS_H}
            frameRef={frame}
            status={status}
            tall={tall}
            onTall={scr.setTall}
            move={spotFor(cycle, tall, update)}
            note="Live: what's in the cycle right now. The checkered part is see-through on stream."
            canvas={
              <CanvasPicker
                w={tall ? cycle.tallW || TALL_W : cycle.canvasW || OBS_W}
                h={tall ? cycle.tallH || TALL_H : cycle.canvasH || OBS_H}
                tall={tall}
                sizes={tall ? TALL_SIZES : CANVAS_SIZES}
                onPick={(w, h) => update(tall ? { tallW: w, tallH: h } : { canvasW: w, canvasH: h })}
                note={tall ? TALL_NOTE : WIDE_NOTE}
              />
            }
          />
        }
      >
        <NeonCard>
          <p className="font-medium">🧩 Your overlays</p>
          <p className={`${hint} mb-2`}>
            <b className="text-slate-300">Off</b> hides it. <b className="text-slate-300">Always</b> keeps it on stream in its own browser source. <b className="text-slate-300">Cycle</b> puts it in the turn-taking spot, and its own browser source hides so it never shows twice.
          </p>
          <div className="divide-y divide-white/5">
            {CYCLE_KINDS.map((id) => {
              const mode = cycleMode(cycle, shown(id), id);
              return (
                <div key={id} className="flex flex-wrap items-center gap-2 py-2">
                  <span className="flex-1 min-w-[140px] text-sm font-medium">{CYCLE_NAMES[id]}</span>
                  <div className="inline-flex rounded-lg border border-white/10 p-0.5" role="radiogroup" aria-label={`${CYCLE_NAMES[id]}: Off, Always or Cycle`}>
                    {MODES.map(([m, name, on]) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={mode === m}
                        disabled={!vis || busy === id}
                        onClick={() => mode !== m && setMode(id, m)}
                        className={`text-xs font-semibold px-2.5 py-1.5 rounded-md transition-colors disabled:opacity-50 ${mode === m ? on : "text-slate-400 hover:text-white"}`}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          {err && <p className="text-sm text-rose-300 mt-2">{err}</p>}
        </NeonCard>

        <NeonCard>
          <p className="font-medium">🔢 Turn order</p>
          {cycle.list.length ? (
            <ol className="mt-2 space-y-1.5">
              {cycle.list.map((id, i) => (
                <li key={id} className="flex items-center gap-2 rounded-lg border border-white/10 px-2.5 py-1.5">
                  <span className="w-5 text-xs text-slate-500 tabular-nums">{i + 1}</span>
                  <span className="flex-1 text-sm">{CYCLE_NAMES[id]}</span>
                  <button className={`${button} !px-2 !py-1`} disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${CYCLE_NAMES[id]} up`}>
                    ↑
                  </button>
                  <button className={`${button} !px-2 !py-1`} disabled={i === cycle.list.length - 1} onClick={() => move(i, 1)} aria-label={`Move ${CYCLE_NAMES[id]} down`}>
                    ↓
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <p className={`${hint} mt-1`}>Nothing cycles yet. Set two or more overlays above to Cycle.</p>
          )}
        </NeonCard>

        <NeonCard>
          <p className="font-medium">⚙️ How it cycles</p>
          <label className="block mt-3">
            <span className="text-sm">Time on each: {view.sec} sec</span>
            <input type="range" className="w-full mt-2" min={CYCLE_SECONDS.min} max={CYCLE_SECONDS.max} step={1} value={view.sec} onChange={(e) => update({ sec: Number(e.target.value) })} />
          </label>
          <Choices title="Change effect" items={CYCLE_EFFECTS} value={view.fx} onPick={(fx) => update({ fx })} />
          <div className="grid sm:grid-cols-2 gap-2 mt-4">
            <Toggle on={view.dots} name="Dots" desc="A dot for each overlay under the box. The gold one is showing." onChange={(dots) => update({ dots })} />
            <Toggle on={view.bar} name="Time bar" desc="A thin bar that fills up until the next one." onChange={(bar) => update({ bar })} />
            <Toggle on={view.shuffle} name="Random order" desc="Mixes up the order each time round." onChange={(shuffle) => update({ shuffle })} />
            <Toggle on={view.jump} name="Show changes right away" desc="When a number changes, like +1 kill, that overlay comes up straight away." onChange={(jump) => update({ jump })} />
          </div>
          {changed && (
            <button className={`${button} mt-3`} onClick={() => update(defaults)}>
              Back to the default settings
            </button>
          )}
        </NeonCard>

        <ObsCard
          path={`/overlay/cycle/${guildId}`}
          w={cycle.canvasW}
          h={cycle.canvasH}
          tw={cycle.tallW}
          th={cycle.tallH}
          note={<p className={`${hint} mt-3`}>Each overlay keeps its own look and size from its own page. Your other overlay sources can stay in your streaming app: the ones set to Cycle hide there by themselves.</p>}
        />
      </EditorSplit>
    </div>
  );
}

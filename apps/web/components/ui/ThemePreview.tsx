"use client";

import type { DashboardTheme } from "../../lib/api";

// A small picture of each theme, drawn with the theme's own look.
const PREVIEW: Record<string, { bg: string; side: string; card: React.CSSProperties }> = {
  studio: { bg: "#1c1d20", side: "#242529", card: { background: "linear-gradient(90deg,#5e7fa6,#7b99bc,#94a3b8) top/100% 3px no-repeat, #2a2c31", border: "1px solid #37393f" } },
  glass: {
    bg: "radial-gradient(120px 80px at 15% 10%, rgba(123,153,188,.45), transparent 70%), radial-gradient(120px 90px at 100% 100%, rgba(94,127,166,.5), transparent 70%), #1c1d20",
    side: "rgba(255,255,255,.08)",
    card: { background: "rgba(255,255,255,.08)", border: "1px solid rgba(255,255,255,.16)" },
  },
  daylight: { bg: "#b9c2cd", side: "#c8d0d9", card: { background: "#d0d7df", border: "1px solid rgba(25,40,60,.16)", boxShadow: "0 2px 6px rgba(25,40,60,.12)" } },
  steel: { bg: "#0b0c0e", side: "#121316", card: { background: "#15171a", border: "1px solid #262930", boxShadow: "0 0 10px rgba(74,149,255,.25)" } },
  midnight: { bg: "#000000", side: "#07080c", card: { background: "#0b0d13", border: "1px solid #1a1e2a", boxShadow: "0 0 10px rgba(79,209,255,.22)" } },
  dusk: { bg: "#1d1a24", side: "#24202d", card: { background: "#2a2534", border: "1px solid #3b3448", boxShadow: "0 0 10px rgba(185,162,255,.2)" } },
  clean: { bg: "#0b0c0e", side: "#0f1012", card: { background: "#15171a", border: "1px solid #262930" } },
  frost: {
    bg: "radial-gradient(140px 80px at 85% 0%, rgba(124,196,255,.22), transparent 70%), #0b1018",
    side: "#0f1622",
    card: { background: "linear-gradient(180deg,#1a2433,#151d2a)", border: "1px solid rgba(124,196,255,.35)", boxShadow: "0 0 12px rgba(124,196,255,.3)" },
  },
  vault: { bg: "radial-gradient(140px 80px at 85% 0%, rgba(242,179,61,.25), transparent 70%), #0f131b", side: "#141922", card: { background: "#171d28", border: "1px solid rgba(242,179,61,.4)", boxShadow: "0 0 12px rgba(242,179,61,.3)" } },
  ember: { bg: "radial-gradient(140px 80px at 85% 0%, rgba(255,122,47,.25), transparent 70%), #121010", side: "#181414", card: { background: "#1d1817", border: "1px solid rgba(255,122,47,.4)", boxShadow: "0 0 12px rgba(255,122,47,.3)" } },
  arcade: { bg: "radial-gradient(140px 80px at 85% 0%, rgba(255,63,216,.25), transparent 70%), #120a1f", side: "#170d28", card: { background: "#1c1130", border: "1px solid rgba(255,63,216,.4)", boxShadow: "0 0 12px rgba(255,63,216,.3)" } },
  aurora: { bg: "radial-gradient(140px 80px at 85% 0%, rgba(79,240,181,.25), transparent 70%), #07141a", side: "#0c1d24", card: { background: "#0e222a", border: "1px solid rgba(79,240,181,.4)", boxShadow: "0 0 12px rgba(79,240,181,.3)" } },
  ops: { bg: "radial-gradient(140px 80px at 85% 0%, rgba(198,214,74,.25), transparent 70%), #151711", side: "#1a1d15", card: { background: "#1f2319", border: "1px solid rgba(198,214,74,.4)", boxShadow: "0 0 12px rgba(198,214,74,.3)" } },
  blood: { bg: "radial-gradient(140px 80px at 85% 0%, rgba(255,59,78,.25), transparent 70%), #0b0708", side: "#110a0b", card: { background: "#160d0f", border: "1px solid rgba(255,59,78,.4)", boxShadow: "0 0 12px rgba(255,59,78,.3)" } },
  synth: { bg: "radial-gradient(140px 80px at 85% 0%, rgba(255,155,61,.25), transparent 70%), #1a0b2e", side: "#1f0c36", card: { background: "#24103e", border: "1px solid rgba(255,155,61,.4)", boxShadow: "0 0 12px rgba(255,155,61,.3)" } },
  carbon: { bg: "radial-gradient(140px 80px at 85% 0%, rgba(255,45,45,.25), transparent 70%), #0d0e10", side: "#121315", card: { background: "#16181b", border: "1px solid rgba(255,45,45,.4)", boxShadow: "0 0 12px rgba(255,45,45,.3)" } },
  toxic: { bg: "radial-gradient(140px 80px at 85% 0%, rgba(125,255,58,.25), transparent 70%), #080b08", side: "#0c100c", card: { background: "#0f140f", border: "1px solid rgba(125,255,58,.4)", boxShadow: "0 0 12px rgba(125,255,58,.3)" } },
  arctic: { bg: "radial-gradient(140px 80px at 85% 0%, rgba(47,124,246,.25), transparent 70%), #eaf1f8", side: "#f4f8fc", card: { background: "#ffffff", border: "1px solid rgba(47,124,246,.4)", boxShadow: "0 0 12px rgba(47,124,246,.3)" } },
  spartan: { bg: "radial-gradient(140px 80px at 50% 110%, rgba(156,42,28,.35), transparent 70%), #120e0b", side: "#17120e", card: { background: "#1d1712", border: "1px solid rgba(215,154,74,.4)", boxShadow: "0 0 12px rgba(215,154,74,.3)" } },
  galaxy: { bg: "radial-gradient(120px 70px at 20% 20%, rgba(143,123,255,.35), transparent 70%), radial-gradient(100px 60px at 90% 90%, rgba(63,182,255,.25), transparent 70%), #070814", side: "#0c0d22", card: { background: "#101128", border: "1px solid rgba(143,123,255,.4)", boxShadow: "0 0 12px rgba(143,123,255,.3)" } },
  storm: { bg: "linear-gradient(180deg, rgba(150,180,220,.2), transparent 60%), #0c1015", side: "#10151b", card: { background: "#141a22", border: "1px solid rgba(159,210,255,.35)", boxShadow: "0 0 12px rgba(159,210,255,.25)" } },
  matrix: { bg: "repeating-linear-gradient(90deg, rgba(51,255,102,.12) 0 2px, transparent 2px 10px), #030603", side: "#050a05", card: { background: "#06100a", border: "1px solid rgba(51,255,102,.4)", boxShadow: "0 0 12px rgba(51,255,102,.3)" } },
  sakura: { bg: "radial-gradient(140px 80px at 85% 0%, rgba(255,143,196,.28), transparent 70%), #160d15", side: "#1b111a", card: { background: "#21151f", border: "1px solid rgba(255,143,196,.4)", boxShadow: "0 0 12px rgba(255,143,196,.3)" } },
  ocean: { bg: "linear-gradient(180deg, rgba(63,214,255,.22), transparent 60%), #04121c", side: "#061a28", card: { background: "#08202f", border: "1px solid rgba(63,214,255,.4)", boxShadow: "0 0 12px rgba(63,214,255,.3)" } },
  desert: { bg: "radial-gradient(140px 80px at 0% 50%, rgba(232,168,90,.25), transparent 70%), #17130e", side: "#1c1711", card: { background: "#221c15", border: "1px solid rgba(232,168,90,.4)", boxShadow: "0 0 12px rgba(232,168,90,.3)" } },
  lava: { bg: "radial-gradient(70px 70px at 25% 70%, rgba(255,106,61,.45), transparent 70%), radial-gradient(80px 80px at 80% 25%, rgba(224,40,122,.45), transparent 70%), #140a14", side: "#1c0d1c", card: { background: "#1e0e1e", border: "1px solid rgba(255,106,61,.4)", boxShadow: "0 0 12px rgba(255,106,61,.3)" } },
  spooky: { bg: "radial-gradient(60px 60px at 85% 15%, rgba(255,230,180,.3), transparent 70%), #0c0a08", side: "#120f0b", card: { background: "#17130e", border: "1px solid rgba(255,138,31,.4)", boxShadow: "0 0 12px rgba(255,138,31,.3)" } },
  holiday: { bg: "radial-gradient(4px 5px at 10px 6px, #ff4d5e, transparent) 0 0/30px 12px repeat-x, radial-gradient(4px 5px at 25px 6px, #5fe08a, transparent) 0 0/30px 12px repeat-x, #0a1410", side: "#0d1914", card: { background: "#112019", border: "1px solid rgba(255,77,94,.4)", boxShadow: "0 0 12px rgba(255,77,94,.3)" } },
  jackpot: { bg: "#121316", side: "#0f1013", card: { background: "#1b1d22", border: "2px solid #2c2f36", boxShadow: "inset 0 0 0 1px rgba(249,201,51,.12)" } },
};

export function ThemePreview({ id, small }: { id: DashboardTheme; small?: boolean }) {
  const p = PREVIEW[id as keyof typeof PREVIEW] ?? PREVIEW.studio;
  const card = { ...p.card, borderRadius: 8 };
  return (
    <div className={`${small ? "h-14 p-1.5 gap-1" : "h-20 p-2 gap-1.5"} rounded-lg overflow-hidden flex`} style={{ background: p.bg }} aria-hidden="true">
      <div className={`${small ? "w-4" : "w-6"} rounded`} style={{ background: p.side }} />
      <div className={`flex-1 grid grid-cols-2 ${small ? "gap-1" : "gap-1.5"}`}>
        <div style={card} />
        <div style={card} />
        <div style={card} className="col-span-2" />
      </div>
    </div>
  );
}

"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, type DashboardTheme, type UserPrefs } from "./api";
import { PREFS_CACHE_KEY as CACHE_KEY, DEFAULT_THEME, FORGED, FORGED_VAR_NAMES, LIGHT_THEMES, PAID_THEMES, THEME_IDS, accentVars, forgedVars } from "./themeScript";

// The theme is saved to the person's account (so it follows them to every
// device) and also remembered in this browser, so the page can paint in the
// right theme before the account answers. `accent` is each theme's own
// accent color, used until the person picks their own.
// `paid`: only for people with a paid subscription (the API checks too: apps/api routes/me.ts PAID_THEMES).
export type ThemeInfo = { id: DashboardTheme; name: string; blurb: string; accent: string; paid?: boolean; colors?: (typeof FORGED)[number] };
export const THEMES: ThemeInfo[] = [
  { id: "studio", name: "Studio", blurb: "Solid and bold: an accent bar on every card, filled buttons.", accent: "#7b99bc" },
  { id: "glass", name: "Glass", blurb: "Frosted see-through panels over a colorful glow, with a sheen on hover.", accent: "#7b99bc" },
  { id: "daylight", name: "Daylight", blurb: "A soft light theme: cloudy gray page, darker metal buttons, dark text.", accent: "#7b99bc" },
  { id: "steel", name: "Steel", blurb: "Near-black with brushed steel and an electric blue glow, to match the S logo.", accent: "#4a95ff" },
  { id: "midnight", name: "Midnight", blurb: "True black for OLED phone screens, with a cool cyan glow. Easy on battery.", accent: "#4fd1ff" },
  { id: "dusk", name: "Dusk", blurb: "Soft purple-gray, calm for late nights. Matches the purple group icons.", accent: "#b9a2ff" },
  { id: "jackpot", name: "Jackpot", blurb: "Charcoal and gold, like the stream counters: chunky headings, bold bordered buttons that press in.", accent: "#f9c933" },
  { id: "clean", name: "Clean", blurb: "Like the test pages: near-black, flat cards, solid blue buttons, no glow.", accent: "#4a95ff" },
  { id: "frost", name: "Frost", blurb: "Cool blue-gray with an icy glow and fun motion: floating specks, cards that light up, buttons and switches that press in, tap ripples, counting numbers and confetti.", accent: "#7cc4ff", paid: true },
  { id: "vault", name: "Gold Vault", blurb: "Dark navy and gold, like the ROB RUN Tool. Gold coins drift up behind the page.", accent: "#f2b33d", paid: true },
  { id: "ember", name: "Ember Forge", blurb: "Charcoal and molten orange. Sparks rise from a glowing forge at the bottom.", accent: "#ff7a2f", paid: true },
  { id: "arcade", name: "Neon Arcade", blurb: "Deep purple with pink and cyan neon, TV scanlines, blinking stars and blocky headings.", accent: "#ff3fd8", paid: true },
  { id: "aurora", name: "Aurora", blurb: "Dark teal with northern lights moving across the top and gentle snow. Calm and soft.", accent: "#4ff0b5", paid: true },
  { id: "ops", name: "Outpost Ops", blurb: "Olive drab, stencil letters and a radar sweeping in the corner.", accent: "#c6d64a", paid: true },
  { id: "blood", name: "Blood Moon", blurb: "Black and crimson with a slowly pulsing red moon and falling ash.", accent: "#ff3b4e", paid: true },
  { id: "synth", name: "Synthwave", blurb: "An 80s sunset with a glowing neon grid floor rolling toward you.", accent: "#ff9b3d", paid: true },
  { id: "carbon", name: "Carbon Racing", blurb: "Carbon fiber weave, racing red and speed lines streaking past.", accent: "#ff2d2d", paid: true },
  { id: "toxic", name: "Toxic", blurb: "Black and acid green, bubbles rising and a glitchy page title.", accent: "#7dff3a", paid: true },
  { id: "arctic", name: "Arctic Day", blurb: "A bright icy light theme with soft blue shadows and gentle snow, for daytime.", accent: "#2f7cf6", paid: true },
  { id: "spartan", name: "Spartan Bronze", blurb: "Bronze and deep crimson with old-style headings. Embers drift up like a camp fire.", accent: "#d79a4a", paid: true },
  { id: "galaxy", name: "Galaxy", blurb: "A purple-blue nebula with twinkling stars and a shooting star every few seconds.", accent: "#8f7bff", paid: true },
  { id: "storm", name: "Thunderstorm", blurb: "Dark slate with rain falling and a lightning flash now and then.", accent: "#9fd2ff", paid: true },
  { id: "matrix", name: "Code Rain", blurb: "Pitch black with green code streaming down behind your cards.", accent: "#33ff66", paid: true },
  { id: "sakura", name: "Sakura Night", blurb: "Dark plum with pink cherry blossom petals drifting down.", accent: "#ff8fc4", paid: true },
  { id: "ocean", name: "Deep Ocean", blurb: "Navy and teal with light rays from the surface and bubbles rising.", accent: "#3fd6ff", paid: true },
  { id: "desert", name: "Desert Storm", blurb: "Warm sand and rust with dust blowing sideways across the page.", accent: "#e8a85a", paid: true },
  { id: "lava", name: "Lava Lamp", blurb: "Big soft glowing blobs slowly drifting and melting together.", accent: "#ff6a3d", paid: true },
  { id: "spooky", name: "Haunted", blurb: "Black and pumpkin orange with a bat flying across and a foggy glow.", accent: "#ff8a1f", paid: true },
  { id: "holiday", name: "Holiday Lights", blurb: "Deep green and red with twinkling lights along the top and snow.", accent: "#ff4d5e", paid: true },
  ...FORGED.map((t) => ({ id: t[0], name: t[1], blurb: t[2], accent: t[10], colors: t })),
];
// A theme that's no longer offered (Forged A–Z, the gladiator six…) falls back to Studio.
const known = (t: string | undefined) => (t && THEME_IDS.includes(t) ? t : DEFAULT_THEME);

// Ready-made accent colors to pick from (any other color works too).
export const ACCENTS: Array<{ hex: string; name: string }> = [
  { hex: "#7b99bc", name: "Slate blue" },
  { hex: "#4a95ff", name: "Electric blue" },
  { hex: "#4fd1ff", name: "Cyan" },
  { hex: "#4fd69c", name: "Mint" },
  { hex: "#e0b252", name: "Gold" },
  { hex: "#ff8a3d", name: "Orange" },
  { hex: "#ef5b5b", name: "Red" },
  { hex: "#f472b6", name: "Pink" },
  { hex: "#b9a2ff", name: "Lavender" },
];

export const DEFAULT_PREFS: UserPrefs = { theme: DEFAULT_THEME, accent: null, compact: false, reduceMotion: false, displayName: null, glow: "normal", texture: true };

export function applyPrefs(p: Pick<UserPrefs, "theme" | "reduceMotion"> & Partial<Pick<UserPrefs, "accent" | "compact" | "glow" | "texture">>) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const theme = known(p.theme);
  root.dataset.theme = theme;
  if (LIGHT_THEMES.includes(theme)) root.dataset.tone = "light";
  else delete root.dataset.tone;
  // Paid themes share the Frost look and effects (globals.css html[data-plook]).
  if (PAID_THEMES.includes(theme)) root.dataset.plook = "1";
  else delete root.dataset.plook;
  // The shared look plus this theme's colors.
  FORGED_VAR_NAMES.forEach((k) => root.style.removeProperty(k));
  const forged = forgedVars(theme);
  if (forged) {
    root.dataset.look = "forged";
    for (const [k, v] of Object.entries(forged)) root.style.setProperty(k, v);
  } else delete root.dataset.look;
  if (p.glow && p.glow !== "normal") root.dataset.glow = p.glow;
  else delete root.dataset.glow;
  if (p.texture === false) root.dataset.texture = "off";
  else delete root.dataset.texture;
  if (p.reduceMotion) root.dataset.motion = "reduce";
  else delete root.dataset.motion;
  if (p.compact) root.dataset.density = "compact";
  else delete root.dataset.density;
  const a = p.accent ? accentVars(p.accent) : null;
  if (a) {
    root.style.setProperty("--accent-rgb", a.main);
    root.style.setProperty("--accent2-rgb", a.deep);
  } else if (forged) {
    root.style.setProperty("--accent-rgb", forged["--accent-rgb"]);
    root.style.setProperty("--accent2-rgb", forged["--accent2-rgb"]);
  } else {
    root.style.removeProperty("--accent-rgb");
    root.style.removeProperty("--accent2-rgb");
  }
}

function remember(p: UserPrefs) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(p));
  } catch {
    // Private windows can refuse; the account copy still works.
  }
}

function cached(): UserPrefs {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (raw) {
      const p = { ...DEFAULT_PREFS, ...JSON.parse(raw) };
      return { ...p, theme: known(p.theme) };
    }
  } catch {
    // fall through
  }
  return DEFAULT_PREFS;
}

interface PrefsContext {
  prefs: UserPrefs;
  save: (patch: Partial<UserPrefs>) => Promise<string | null>;
}

const Ctx = createContext<PrefsContext>({ prefs: DEFAULT_PREFS, save: async () => null });

export function UserPrefsProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefs] = useState<UserPrefs>(DEFAULT_PREFS);

  useEffect(() => {
    const local = cached();
    setPrefs(local);
    applyPrefs(local);
    api
      .getMyPrefs()
      .then((p) => {
        const full = { ...DEFAULT_PREFS, ...p };
        full.theme = known(full.theme);
        setPrefs(full);
        applyPrefs(full);
        remember(full);
      })
      .catch(() => null);
  }, []);

  // Shows the change straight away, then saves it to the account. If the
  // save fails, it goes back and returns the reason.
  const save = useCallback(
    async (patch: Partial<UserPrefs>) => {
      const before = prefs;
      const next = { ...prefs, ...patch };
      setPrefs(next);
      applyPrefs(next);
      try {
        const saved = await api.saveMyPrefs(patch);
        if (!saved || typeof saved !== "object" || !("theme" in saved)) throw new Error((saved as { error?: string })?.error ?? "Couldn't save that.");
        // An API from before accent/compact existed leaves them out; keep this browser's.
        if (saved.accent === undefined) saved.accent = next.accent ?? null;
        if (saved.compact === undefined) saved.compact = next.compact ?? false;
        if (saved.glow === undefined) saved.glow = next.glow ?? "normal";
        if (saved.texture === undefined) saved.texture = next.texture ?? true;
        if (saved.paid === undefined) saved.paid = next.paid;
        setPrefs(saved);
        applyPrefs(saved);
        remember(saved);
        return null;
      } catch (err) {
        setPrefs(before);
        applyPrefs(before);
        return err instanceof Error ? err.message : "Couldn't save that.";
      }
    },
    [prefs]
  );

  return <Ctx.Provider value={{ prefs, save }}>{children}</Ctx.Provider>;
}

export const useUserPrefs = () => useContext(Ctx);

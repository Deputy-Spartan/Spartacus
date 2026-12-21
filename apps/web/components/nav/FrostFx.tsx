"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useUserPrefs } from "../../lib/userPrefs";
import { PAID_THEMES } from "../../lib/themeScript";

// The paid themes' extras (Frost and the others), on top of their CSS in globals.css:
// - a ripple spreads from where you click a button
// - big numbers count up when a page opens
// - line charts draw themselves in
// - a small burst of confetti from main buttons
// Nothing runs for any other theme, or with Reduce motion on (account or device).
export function FrostFx() {
  const { prefs } = useUserPrefs();
  const pathname = usePathname();
  const on = PAID_THEMES.includes(prefs.theme) && !prefs.reduceMotion;

  // Ripples and confetti.
  useEffect(() => {
    if (!on || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const click = (e: MouseEvent) => {
      const b = (e.target as Element | null)?.closest?.(".sp-shell button, .sp-shell a.neon-button, .sp-shell a.neon-button-sm") as HTMLElement | null;
      if (!b || b.getAttribute("role") === "switch" || (b as HTMLButtonElement).disabled) return;
      const r = b.getBoundingClientRect();
      if (getComputedStyle(b).position === "static") b.style.position = "relative";
      // A box the size of the button clips the ripple, so the button itself keeps its overflow.
      const box = document.createElement("span");
      box.className = "frost-rip-box";
      const rip = document.createElement("span");
      const d = Math.max(r.width, r.height);
      rip.className = "frost-rip";
      rip.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
      box.append(rip);
      b.append(box);
      setTimeout(() => box.remove(), 650);
      if (b.classList.contains("neon-button") && e.clientX) confetti(e.clientX, e.clientY);
    };
    document.addEventListener("click", click, true);
    return () => document.removeEventListener("click", click, true);
  }, [on]);

  // Count-up numbers and drawn lines, each time a page opens.
  useEffect(() => {
    if (!on || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setTimeout(() => {
      const main = document.querySelector(".sp-shell main");
      if (!main) return;
      countUp(main);
      drawLines(main);
    }, 350);
    return () => clearTimeout(t);
  }, [on, pathname]);

  return null;
}

const NUM = /^(\s*)([\d,]+)(\.\d+)?(\s*)$/;

// Big stat numbers (text-2xl and up) count up from 0. Only the text node's
// value changes, and it stops the moment the page shows a new value.
function countUp(root: Element) {
  const els = root.querySelectorAll<HTMLElement>(".text-2xl, .text-3xl, .text-4xl, .text-5xl");
  els.forEach((el) => {
    const node = [...el.childNodes].find((n) => n.nodeType === 3 && NUM.test(n.nodeValue ?? "")) as Text | undefined;
    if (!node) return;
    const m = NUM.exec(node.nodeValue!)!;
    const end = Number(m[2].replace(/,/g, "") + (m[3] ?? ""));
    if (!Number.isFinite(end) || end < 2) return;
    const dec = m[3] ? m[3].length - 1 : 0;
    const comma = m[2].includes(",");
    const fmt = (v: number) => m[1] + (comma ? v.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec }) : v.toFixed(dec)) + m[4];
    const final = node.nodeValue!;
    let last = fmt(0);
    node.nodeValue = last;
    const t0 = performance.now();
    const step = (now: number) => {
      if (node.nodeValue !== last) return; // the page changed it: leave it alone
      const p = Math.min(1, (now - t0) / 900);
      last = p >= 1 ? final : fmt(end * (1 - (1 - p) ** 3));
      node.nodeValue = last;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// Line charts (unfilled SVG lines) draw themselves from left to right.
function drawLines(root: Element) {
  root.querySelectorAll<SVGGeometryElement>("svg path, svg polyline").forEach((p) => {
    const cs = getComputedStyle(p);
    if (cs.fill !== "none" || cs.stroke === "none" || cs.strokeDasharray !== "none") return;
    let len = 0;
    try {
      len = p.getTotalLength();
    } catch {
      return;
    }
    if (len < 40) return; // icons, not charts
    p.animate([{ strokeDasharray: `${len}`, strokeDashoffset: `${len}` }, { strokeDasharray: `${len}`, strokeDashoffset: "0" }], { duration: 1200, easing: "ease-out" });
  });
}

function confetti(x: number, y: number) {
  const colors = ["rgb(var(--accent-rgb))", "rgb(var(--accent2-rgb))", "#ffffff", "#5fe0b5"];
  for (let i = 0; i < 18; i++) {
    const c = document.createElement("i");
    c.className = "frost-confetti";
    c.style.cssText = `left:${x}px;top:${y}px;background:${colors[i % 4]};--fx:${(Math.random() - 0.5) * 220}px;--fy:${-50 - Math.random() * 140}px`;
    document.body.append(c);
    setTimeout(() => c.remove(), 1200);
  }
}

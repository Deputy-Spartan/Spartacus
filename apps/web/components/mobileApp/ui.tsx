"use client";

// Small building blocks for the phone app (app/app). Styles are in app/app/app.css.
import type { ReactNode } from "react";

// A glossy app-style icon tile. `h` is the hue (0-360).
export function Tile({ e, h = 215, size }: { e: ReactNode; h?: number; size?: "sm" | "lg" | "xl" }) {
  return (
    <span className={`ma-em ${size ?? ""}`} style={{ ["--h" as string]: h }}>
      {e}
    </span>
  );
}

// The app's on/off control (iPhone style). Same job as the dashboard's ToggleSwitch: never a check box.
export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={`ma-sw ${on ? "on" : ""}`}
      onClick={(ev) => {
        ev.stopPropagation();
        onChange(!on);
      }}
    />
  );
}

const AV_COLORS = ["#5865f2", "#248046", "#9b59b6", "#d83c3e", "#e67e22", "#1abc9c", "#3498db", "#c27c0e"];
export function avatarColor(id: string) {
  let n = 0;
  for (const ch of id) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
  return AV_COLORS[n % AV_COLORS.length];
}

export function Avatar({ id, name, url, xl }: { id: string; name: string; url?: string | null; xl?: boolean }) {
  return (
    <span className={`ma-av ${xl ? "xl" : ""}`} style={{ ["--c" as string]: avatarColor(id) }}>
      {url ? <img src={url} alt="" /> : (name[0] ?? "?").toUpperCase()}
    </span>
  );
}

export function Row({ icon, title, sub, right, onClick, href }: { icon?: ReactNode; title: ReactNode; sub?: ReactNode; right?: ReactNode; onClick?: () => void; href?: string }) {
  const inner = (
    <>
      {icon}
      <span className="ma-t">
        {title}
        {sub != null && <small>{sub}</small>}
      </span>
      {right ?? (onClick || href ? <span className="ma-chev">›</span> : null)}
    </>
  );
  if (href) return <a className="ma-row" href={href}>{inner}</a>;
  if (onClick) return <button type="button" className="ma-row" onClick={onClick}>{inner}</button>;
  return <div className="ma-row">{inner}</div>;
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="ma-sheet" onClick={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div role="dialog" aria-label={title}>
        <div className="ma-grab" />
        <b style={{ display: "block", marginBottom: 8 }}>{title}</b>
        {children}
      </div>
    </div>
  );
}

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="ma-skel" />
      ))}
    </>
  );
}

export function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

// Inside the iPhone app a discord:// link opens the Discord app; on the web the normal link does.
export function inNativeApp() {
  return typeof navigator !== "undefined" && /SpartacusApp/.test(navigator.userAgent);
}
export function discordLink(guildId: string, channelId?: string | null) {
  const path = `/channels/${guildId}${channelId ? `/${channelId}` : ""}`;
  return inNativeApp() ? `discord://-${path}` : `https://discord.com${path}`;
}

// The Spartacus S (same picture as the site icon).
export const SLOGO = <img src="/icon-192.png" alt="" width="100%" height="100%" style={{ display: "block", objectFit: "cover" }} />;

export const LIVE_ART = (
  <svg viewBox="0 0 104 60" width="104" height="60" style={{ display: "block" }} aria-hidden="true">
    <defs>
      <linearGradient id="ma-sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#ff9a55" />
        <stop offset=".55" stopColor="#8a3460" />
        <stop offset="1" stopColor="#1d1532" />
      </linearGradient>
      <radialGradient id="ma-sun">
        <stop offset="0" stopColor="#fff3c4" />
        <stop offset="1" stopColor="#ffb35c" stopOpacity="0" />
      </radialGradient>
    </defs>
    <rect width="104" height="60" fill="url(#ma-sky)" />
    <circle cx="74" cy="24" r="16" fill="url(#ma-sun)" />
    <path d="M0 38h9v-7h7v9h6v-14h9v9h7v-5h11v12h7v-17h9v12h7v-5h6v-8h8v16h11V60H0z" fill="#2a1b3a" />
    <path d="M0 46h14v-5h10v6h12v-9h10v8h14v-4h12v7h14v-6h18V60H0z" fill="#120c1d" />
    <path d="M58 60l3-12 6-3 2-6h4l1 5 5 3 2 13z" fill="#07050c" />
    <g stroke="#fff" strokeWidth="1.2" opacity=".85">
      <path d="M40 22v4M40 30v4M34 28h4M42 28h4" />
    </g>
    <rect x="4" y="4" width="24" height="11" rx="2.5" fill="#e5384b" />
    <text x="16" y="12.3" fontSize="7.5" fontWeight="800" fill="#fff" textAnchor="middle" fontFamily="Inter,sans-serif">
      LIVE
    </text>
  </svg>
);

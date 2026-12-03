"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

// On full dashboard pages opened from the phone app, a "‹ App" button back to
// the tab you came from. Hidden for everyone else.
export function BackToApp({ guildId }: { guildId: string }) {
  const [href, setHref] = useState<string | null>(null);
  useEffect(() => {
    let back: string | null = null;
    try {
      back = sessionStorage.getItem("spartacus_from_app");
    } catch {}
    if (!back && /SpartacusApp/.test(navigator.userAgent)) back = `/app/${guildId}`;
    // Only for this server: switching servers in the dashboard drops it.
    setHref(back && back.startsWith(`/app/${guildId}`) ? back : null);
  }, [guildId]);
  if (!href) return null;
  return (
    <Link
      href={href}
      style={{
        position: "fixed",
        left: 12,
        bottom: "calc(84px + env(safe-area-inset-bottom, 0px))",
        zIndex: 60,
        display: "flex",
        alignItems: "center",
        gap: 6,
        padding: "10px 16px",
        borderRadius: 999,
        font: "600 15px Inter, system-ui, sans-serif",
        color: "#10151c",
        background: "linear-gradient(180deg,#9ab6d5,#6c8aad)",
        boxShadow: "inset 0 1px 0 rgba(255,255,255,.4), 0 6px 18px rgba(0,0,0,.45)",
      }}
    >
      ‹ App
    </Link>
  );
}

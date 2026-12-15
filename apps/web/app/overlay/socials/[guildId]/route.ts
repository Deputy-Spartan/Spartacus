import { NextResponse } from "next/server";

// The link OBS opens for Streaming › Socials Overlay. It reads the saved
// settings and sends OBS on to the overlay page (public/overlays) with them,
// so changing them on the dashboard never needs a new link in OBS.
export const dynamic = "force-dynamic";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

type Settings = {
  platforms: Array<{ id: string; name: string; on?: boolean }>;
  style: string;
  pos: string;
  size: number;
  hold: number;
  every: number;
  move?: { x: number; y: number; tx: number; ty: number; zt?: number; cw?: number; ch?: number; tw?: number; th?: number; vs?: string; vp?: string; vh?: number; von?: string[] | null };
  updatedAt: string | null;
};

export async function GET(req: Request, { params }: { params: { guildId: string } }) {
  const q = new URLSearchParams({ g: params.guildId, api: API_URL });
  // ?vert=1 is the link for a 1080x1920 (TikTok) canvas: names stacked.
  if (new URL(req.url).searchParams.get("vert") === "1") q.set("vert", "1");
  let file = "sticker";
  try {
    const res = await fetch(`${API_URL}/public/socials-overlay/${encodeURIComponent(params.guildId)}`, { cache: "no-store" });
    if (res.ok) {
      const s = (await res.json()) as Settings;
      // The tall link has its own style, spot on screen, time up and size once you set them.
      const vert = q.get("vert") === "1";
      const m = vert ? s.move : undefined;
      file = (m?.vs || s.style) === "gold" ? "gold" : "sticker";
      // Which names show: the Tall link keeps its own list once you set one.
      const list = s.platforms.filter((p) => (m?.von ? m.von.includes(p.id) : p.on !== false));
      q.set("show", list.map((p) => p.id).join(","));
      for (const p of s.platforms) q.set(p.id, p.name);
      q.set("pos", m?.vp || s.pos);
      q.set("size", String((vert && s.move?.zt) || s.size));
      // The canvas you picked for this link (the overlay checks OBS matches it).
      const cw = vert ? s.move?.tw : s.move?.cw, ch = vert ? s.move?.th : s.move?.ch;
      if (cw && ch) {
        q.set("cw", String(cw));
        q.set("ch", String(ch));
      }
      q.set("hold", String(m?.vh !== undefined && m.vh >= 0 ? m.vh : s.hold));
      q.set("every", String(s.every));
      // Where you dragged it on the dashboard (the wide and tall links each have their own).
      const ox = Number(vert ? s.move?.tx : s.move?.x) || 0, oy = Number(vert ? s.move?.ty : s.move?.y) || 0;
      if (ox || oy) {
        q.set("ox", String(ox));
        q.set("oy", String(oy));
      }
      if (s.updatedAt) q.set("v", s.updatedAt);
    }
  } catch {
    // API asleep: the page loads empty and reloads itself once settings answer
  }
  if (!q.has("show")) q.set("show", "");
  return NextResponse.redirect(new URL(`/overlays/${file}.html?${q}`, req.url), 307);
}

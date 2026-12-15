import { NextResponse } from "next/server";

// The link OBS opens for Streaming › K/D Counter. The overlay page itself
// checks kills and deaths every second, so this only hands it the server and API.
export const dynamic = "force-dynamic";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";

export async function GET(req: Request, { params }: { params: { guildId: string } }) {
  const q = new URLSearchParams({ kind: "kd", g: params.guildId, api: API_URL });
  // ?vert=1 is the Tall link, for a 1080x1920 (vertical / TikTok) canvas.
  if (new URL(req.url).searchParams.get("vert") === "1") q.set("vert", "1");
  return NextResponse.redirect(new URL(`/overlays/counter.html?${q}`, req.url), 307);
}

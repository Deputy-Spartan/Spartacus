import sharp from "sharp";
import { LOCK_IMAGE_DECODE_SIDE, type LockImagePixels } from "@spartacus/shared";

// Channel Locks › Image rules: download a posted picture and decode it the
// same way the dashboard does (RGB on black, at most 1024 on its longest
// side). Discord's media proxy shrinks it first, so even a big screenshot
// is a small download.

const MAX_BYTES = 12 * 1024 * 1024;

async function download(url: string): Promise<Buffer | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const len = Number(res.headers.get("content-length") || 0);
  if (len > MAX_BYTES) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length > MAX_BYTES ? null : buf;
}

/** The pixels of a picture at a URL, or null when it can't be read. */
// The bot asks the proxy for a much smaller copy than the dashboard decodes:
// fingerprints are 64x64 averages and the search works at 256, so the
// scores come out the same (checked on real screenshots) and the download
// is several times smaller.
const BOT_SIDE = Math.min(LOCK_IMAGE_DECODE_SIDE, 384);

export async function decodeImageUrl(url: string, proxyUrl?: string): Promise<LockImagePixels | null> {
  const S = BOT_SIDE;
  let buf: Buffer | null = null;
  if (proxyUrl) {
    const small = `${proxyUrl}${proxyUrl.includes("?") ? "&" : "?"}width=${S}&height=${S}`;
    buf = await download(small).catch(() => null);
  }
  if (!buf) buf = await download(url).catch(() => null);
  if (!buf) return null;
  try {
    const { data, info } = await sharp(buf, { limitInputPixels: 80_000_000 })
      .flatten({ background: "#000000" })
      .resize(S, S, { fit: "inside", withoutEnlargement: true })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return { px: data, channels: 3, width: info.width, height: info.height };
  } catch {
    return null;
  }
}

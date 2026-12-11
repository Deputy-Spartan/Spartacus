import sharp from "sharp";
import { LOCK_IMAGE_SIZE, lockImageFingerprint, type LockImageFingerprint } from "@spartacus/shared";

// Channel Locks › Image rules: download a posted picture and fingerprint it
// the same way the dashboard does (64x64 RGB on black). Discord's media
// proxy shrinks it first, so even a big screenshot is a small download.

const MAX_BYTES = 12 * 1024 * 1024;

async function download(url: string): Promise<Buffer | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const len = Number(res.headers.get("content-length") || 0);
  if (len > MAX_BYTES) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length > MAX_BYTES ? null : buf;
}

/** The fingerprint of a picture at a URL, or null when it can't be read. */
export async function fingerprintImageUrl(url: string, proxyUrl?: string): Promise<LockImageFingerprint | null> {
  let buf: Buffer | null = null;
  if (proxyUrl) {
    const small = `${proxyUrl}${proxyUrl.includes("?") ? "&" : "?"}width=256&height=256`;
    buf = await download(small).catch(() => null);
  }
  if (!buf) buf = await download(url).catch(() => null);
  if (!buf) return null;
  try {
    const raw = await sharp(buf, { limitInputPixels: 80_000_000 })
      .flatten({ background: "#000000" })
      .resize(LOCK_IMAGE_SIZE, LOCK_IMAGE_SIZE, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer();
    return lockImageFingerprint(raw, 3);
  } catch {
    return null;
  }
}

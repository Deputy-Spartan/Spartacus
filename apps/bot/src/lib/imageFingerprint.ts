import sharp from "sharp";
import { LOCK_IMAGE_DECODE_SIDE, type LockImagePixels } from "@spartacus/shared";

// Channel Locks › Image rules: download a posted picture and decode it to RGB
// on black. Discord's media proxy can shrink it first, but it is sometimes
// slow, so the original file is fetched too if the small copy hasn't arrived
// quickly, and whichever decodes first wins.

const MAX_BYTES = 12 * 1024 * 1024;
const TIMEOUT_MS = 6000;
const HEAD_START_MS = 600; // the small copy's head start before the original is also fetched

// The bot asks the proxy for a much smaller copy than the dashboard decodes:
// fingerprints are 64x64 averages and the search works at 256, so the
// scores come out the same (checked on real screenshots) and the download
// is several times smaller.
const BOT_SIDE = Math.min(LOCK_IMAGE_DECODE_SIDE, 384);

async function download(url: string, signal: AbortSignal): Promise<Buffer | null> {
  // Ends on its own timeout or when another copy has already won.
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  const onStop = () => ctl.abort();
  signal.addEventListener("abort", onStop, { once: true });
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) return null;
    const len = Number(res.headers.get("content-length") || 0);
    if (len > MAX_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return buf.length > MAX_BYTES ? null : buf;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onStop);
  }
}

async function decode(buf: Buffer): Promise<LockImagePixels | null> {
  try {
    const S = BOT_SIDE;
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

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
  });

/** The pixels of a picture at a URL, or null when it can't be read. */
export async function decodeImageUrl(url: string, proxyUrl?: string): Promise<LockImagePixels | null> {
  const started = Date.now();
  const stop = new AbortController();
  const smallFailed = new AbortController(); // ends the original's wait early
  const tries: { name: string; url: string; delay: number }[] = [];
  if (proxyUrl) tries.push({ name: "small", url: `${proxyUrl}${proxyUrl.includes("?") ? "&" : "?"}width=${BOT_SIDE}&height=${BOT_SIDE}`, delay: 0 });
  tries.push({ name: "original", url, delay: proxyUrl ? HEAD_START_MS : 0 });

  const result = await new Promise<{ px: LockImagePixels; name: string } | null>((resolve) => {
    let left = tries.length;
    const fail = () => { if (--left === 0) resolve(null); };
    for (const t of tries) {
      void (async () => {
        if (t.delay) await wait(t.delay, smallFailed.signal);
        if (stop.signal.aborted) return fail();
        const buf = await download(t.url, stop.signal).catch(() => null);
        const px = buf && !stop.signal.aborted ? await decode(buf) : null;
        if (px) resolve({ px, name: t.name });
        else {
          if (t.name === "small") smallFailed.abort();
          fail();
        }
      })();
    }
  });
  stop.abort();
  smallFailed.abort();
  const ms = Date.now() - started;
  if (ms > 1500 || !result) console.warn(`[channelLocks] picture ${result ? `read from the ${result.name} copy` : "couldn't be read"} in ${ms} ms`);
  return result?.px ?? null;
}

import { Router } from "express";
import multer from "multer";
import { prisma } from "@spartacus/db";
import { requireAuth, type AuthedRequest } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { publicApiBase } from "./publicSchedule";
import { getGuildPictures } from "../lib/discordRest";

const router = Router();

const MAX_BYTES = 8 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES },
});

// Only real pictures Discord can show: checked by the file's first bytes,
// not its name (an SVG or HTML file could run scripts from our address).
const KINDS: Array<{ ext: string; mime: string; test: (b: Buffer) => boolean }> = [
  { ext: "png", mime: "image/png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { ext: "jpg", mime: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: "gif", mime: "image/gif", test: (b) => b.subarray(0, 4).toString("latin1") === "GIF8" },
  { ext: "webp", mime: "image/webp", test: (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP" },
];

export function imageKind(buf: Buffer) {
  return KINDS.find((k) => buf.length >= 12 && k.test(buf)) ?? null;
}

// Backs every "Upload" button next to a picture link across the dashboard.
// The picture is kept here and gets a link that never expires (Discord's own
// attachment links stop working after about a day).
router.post("/guilds/:guildId/upload-image", requireAuth, requireGuildPermission, (req, res, next) => {
  upload.single("file")(req, res, (err: unknown) => {
    if (err) {
      const big = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
      return res.status(400).json({ error: big ? "That picture is too big. The limit is 8 MB." : "The upload didn't work. Try again." });
    }
    next();
  });
}, async (req: AuthedRequest, res) => {
  if (!req.file) return res.status(400).json({ error: "No picture was received." });
  const kind = imageKind(req.file.buffer);
  if (!kind) return res.status(400).json({ error: "Use a PNG, JPG, GIF or WEBP picture." });

  const row = await prisma.uploadedImage.create({
    data: { guildId: req.params.guildId, userId: req.user?.id ?? null, mime: kind.mime, size: req.file.size, data: req.file.buffer },
    select: { id: true },
  });
  res.status(201).json({ url: `${publicApiBase(req)}/img/${row.id}.${kind.ext}` });
});

// The "Pick" library next to every picture link: this server's pictures on
// Discord, everything uploaded here, and pictures its saved embeds use.
router.get("/guilds/:guildId/picture-library", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  const [discord, uploads, presets] = await Promise.all([
    getGuildPictures(guildId).catch(() => null),
    prisma.uploadedImage.findMany({ where: { guildId }, orderBy: { createdAt: "desc" }, take: 60, select: { id: true, mime: true, createdAt: true } }),
    prisma.embedCreatorPreset.findMany({ where: { guildId }, select: { name: true, data: true }, take: 200 }),
  ]);
  const extOf = (mime: string) => KINDS.find((k) => k.mime === mime)?.ext ?? "png";
  const base = publicApiBase(req);
  const uploaded = uploads.map((u) => ({ name: `Uploaded ${u.createdAt.toISOString().slice(0, 10)}`, url: `${base}/img/${u.id}.${extOf(u.mime)}` }));

  // Picture links already in saved embeds (not placeholders like {avatar}).
  const seen = new Set(uploaded.map((u) => u.url));
  const used: Array<{ name: string; url: string }> = [];
  for (const p of presets) {
    const embeds = ((p.data as { embeds?: Array<Record<string, unknown>> } | null)?.embeds ?? []).slice(0, 10);
    for (const e of embeds) {
      for (const key of ["thumbnailUrl", "imageUrl", "authorIconUrl", "footerIconUrl"]) {
        const url = typeof e[key] === "string" ? (e[key] as string).trim() : "";
        if (/^https:\/\/\S+$/i.test(url) && !seen.has(url)) {
          seen.add(url);
          used.push({ name: p.name, url });
        }
      }
    }
  }

  res.json({
    server: discord?.server ?? [],
    uploads: uploaded,
    used: used.slice(0, 80),
    emojis: discord?.emojis ?? [],
    stickers: discord?.stickers ?? [],
  });
});

// Public: Discord (and anyone with the link) loads the picture from here.
export const publicImagesRouter = Router();
publicImagesRouter.get("/img/:file", async (req, res) => {
  const id = req.params.file.replace(/\.[a-z]+$/i, "");
  if (!/^[a-z0-9]{10,40}$/i.test(id)) return res.status(404).end();
  const img = await prisma.uploadedImage.findUnique({ where: { id }, select: { mime: true, data: true } });
  if (!img) return res.status(404).end();
  res.set({
    "Content-Type": img.mime,
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "cross-origin",
  });
  res.send(Buffer.from(img.data));
});

export default router;

import { Router } from "express";
import { guildHasFeature, prisma } from "@spartacus/db";
import { MODULE_KEYS, MODULE_TIER, moduleFeature, type ModuleKey } from "@spartacus/shared";
import { lockedMessage } from "../middleware/planGate";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";
import { getBotClient } from "../lib/botClient";

const router = Router();

// GET /guilds/:guildId/modules — full toggle state for the Modules grid
router.get("/guilds/:guildId/modules", requireAuth, requireGuildPermission, async (req, res) => {
  const { guildId } = req.params;
  const rows = await prisma.moduleToggle.findMany({ where: { guildId } });

  const state = Object.fromEntries(
    MODULE_KEYS.map((key) => {
      const row = rows.find((r) => r.key === key);
      return [key, { enabled: row?.enabled ?? false, config: row?.config ?? null }];
    })
  );

  res.json(state);
});

// PATCH /guilds/:guildId/modules/:key — { enabled: boolean, config?: object }
router.patch(
  "/guilds/:guildId/modules/:key",
  requireAuth,
  requireGuildPermission,
  async (req, res) => {
    const { guildId, key } = req.params;
    const { enabled, config } = req.body as { enabled: boolean; config?: object };

    if (!MODULE_KEYS.includes(key as any)) {
      return res.status(400).json({ error: "Unknown module key" });
    }

    // Paid modules can be switched off any time, but only switched on with the plan.
    const tier = MODULE_TIER[key as ModuleKey];
    if (enabled && tier && !(await guildHasFeature(guildId, moduleFeature(key as ModuleKey), tier))) {
      return res.status(402).json({ error: lockedMessage(tier), locked: tier });
    }

    const updated = await prisma.moduleToggle.upsert({
      where: { guildId_key: { guildId, key: key as any } },
      create: { guildId, key: key as any, enabled, config: config ?? undefined },
      update: { enabled, ...(config !== undefined ? { config } : {}) },
    });

    // Channel Lock AutoMod rules follow the module switch.
    if (key === "CHANNEL_LOCKS") {
      const client = getBotClient();
      if (client) void import("@spartacus/bot").then((m) => m.syncGuildLockAutomod(client, guildId)).catch(() => null);
    }

    res.json(updated);
  }
);

export default router;

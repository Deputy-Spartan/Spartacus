import { Router } from "express";
import { prisma } from "@spartacus/db";
import { cleanLockRoleIds } from "@spartacus/shared";
import { requireAuth } from "../middleware/requireAuth";
import { requireGuildPermission } from "../middleware/requireGuildPermission";

const router = Router();
const SNOWFLAKE = /^\d{15,25}$/;
const NAME = /^[a-z0-9_-]{1,32}$/;

// Every slash command the server has: Spartacus's own, the server's custom
// commands, its LFG commands and the Invite Tracker's command. Each with its
// on/off, its role lock (a role list, or a role and higher), its section and
// its sub-commands. Used by the All commands tab.
router.get("/guilds/:guildId/command-toggles", requireAuth, requireGuildPermission, async (req, res) => {
  const guildId = req.params.guildId;
  // Imported lazily so a bot-side startup error (e.g. missing intents)
  // can't take this route down with it — this only needs the command
  // registry, not a live gateway connection.
  const { commands, sectionOfCommand } = await import("@spartacus/bot");
  const [toggles, customCommands, lfg, invites] = await Promise.all([
    prisma.commandToggle.findMany({ where: { guildId } }),
    prisma.customSlashCommand.findMany({ where: { guildId } }),
    prisma.lfgCommand.findMany({ where: { guildId } }),
    prisma.inviteTrackerConfig.findUnique({ where: { guildId } }),
  ]);
  const byName = new Map(toggles.map((t) => [t.commandName, t]));
  const state = (name: string) => {
    const t = byName.get(name);
    return { enabled: t?.enabled !== false, minRoleId: t?.minRoleId ?? null, roleIds: cleanLockRoleIds(t?.roleIds) };
  };

  type Opt = { type: number; name: string; description?: string; options?: Opt[] };
  const builtIn = [...commands.values()].map((c) => {
    const json = c.data.toJSON();
    const opts = (json.options ?? []) as Opt[];
    const subs = opts.flatMap((o) => (o.type === 1 ? [o.name] : o.type === 2 ? (o.options ?? []).filter((x) => x.type === 1).map((x) => `${o.name} ${x.name}`) : []));
    return {
      name: json.name,
      description: json.description,
      moduleKey: c.moduleKey ?? null,
      section: sectionOfCommand(json.name),
      subs,
      staff: json.default_member_permissions != null,
      ...state(json.name),
    };
  });

  const custom = customCommands.map((c) => ({
    name: c.name,
    description: c.description,
    moduleKey: "CUSTOM_COMMANDS",
    section: { emoji: "⭐", name: "This server's commands" },
    subs: [] as string[],
    staff: c.access === "MODS" || c.access === "ADMINS",
    ...state(c.name),
  }));

  const groups = lfg.map((c) => ({
    name: c.trigger,
    description: c.description,
    moduleKey: "LFG",
    section: { emoji: "👥", name: "Looking for group" },
    subs: [] as string[],
    staff: false,
    ...state(c.trigger),
  }));

  const invite = invites?.commandName
    ? [{ name: invites.commandName, description: "See your invites and the invite leaderboard", moduleKey: "INVITE_TRACKING", section: { emoji: "👋", name: "Community" }, subs: [] as string[], staff: false, ...state(invites.commandName) }]
    : [];

  // One entry per name (a custom command can't share a built-in's name anyway).
  const seen = new Set<string>();
  const all = [...builtIn, ...invite, ...groups, ...custom].filter((c) => (seen.has(c.name) ? false : (seen.add(c.name), true)));
  res.json(all.sort((a, b) => a.name.localeCompare(b.name)));
});

// The change asked for: on/off and/or the lock. A role list and a min role
// can't both be set: setting one clears the other.
function changeOf(b: { enabled?: unknown; minRoleId?: unknown; roleIds?: unknown }) {
  const data: { enabled?: boolean; minRoleId?: string | null; roleIds?: string[] } = {};
  if (typeof b.enabled === "boolean") data.enabled = b.enabled;
  if ("minRoleId" in b) data.minRoleId = typeof b.minRoleId === "string" && SNOWFLAKE.test(b.minRoleId) ? b.minRoleId : null;
  if ("roleIds" in b) data.roleIds = cleanLockRoleIds(b.roleIds);
  if (data.roleIds?.length) data.minRoleId = null;
  else if (data.minRoleId) data.roleIds = [];
  return data;
}

async function apply(guildId: string, name: string, data: ReturnType<typeof changeOf>) {
  return prisma.commandToggle.upsert({
    where: { guildId_commandName: { guildId, commandName: name } },
    create: { guildId, commandName: name, enabled: data.enabled ?? true, minRoleId: data.minRoleId ?? null, roleIds: data.roleIds ?? [] },
    update: data,
  });
}

// Change one command's on/off and/or its lock.
router.patch("/guilds/:guildId/command-toggles/:name", requireAuth, requireGuildPermission, async (req, res) => {
  if (!NAME.test(req.params.name)) return res.status(400).json({ error: "That isn't a command name." });
  res.json(await apply(req.params.guildId, req.params.name, changeOf(req.body ?? {})));
});

// The same change for many commands at once (a whole section).
router.patch("/guilds/:guildId/command-toggles", requireAuth, requireGuildPermission, async (req, res) => {
  const names = Array.isArray(req.body?.names) ? [...new Set((req.body.names as unknown[]).filter((n): n is string => typeof n === "string" && NAME.test(n)))].slice(0, 200) : [];
  if (!names.length) return res.status(400).json({ error: "Pick some commands first." });
  const data = changeOf(req.body ?? {});
  await prisma.$transaction(names.map((name) => prisma.commandToggle.upsert({
    where: { guildId_commandName: { guildId: req.params.guildId, commandName: name } },
    create: { guildId: req.params.guildId, commandName: name, enabled: data.enabled ?? true, minRoleId: data.minRoleId ?? null, roleIds: data.roleIds ?? [] },
    update: data,
  })));
  res.json({ ok: true, count: names.length });
});

export default router;

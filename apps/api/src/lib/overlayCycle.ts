import { Prisma, prisma } from "@spartacus/db";
import { OVERLAY_CYCLE_KEY, cleanCycle, inCycle, type OverlayCycle } from "@spartacus/shared";
import { loadVisibility } from "./overlayVisibility";

// Streaming › Overlays › Overlay cycle: which counters and boxes take turns in
// the cycle source. One that cycles hides from its own OBS source.

export async function loadCycle(guildId: string): Promise<OverlayCycle> {
  const row = await prisma.streamDeckState.findUnique({ where: { guildId_key: { guildId, key: OVERLAY_CYCLE_KEY } } }).catch(() => null);
  return cleanCycle(row?.value);
}
export async function saveCycle(guildId: string, c: OverlayCycle) {
  const value = { ...cleanCycle(c) };
  // vt (the Tall look) is plain JSON values, already cleaned.
  const json = value as unknown as Prisma.InputJsonObject;
  await prisma.streamDeckState.upsert({
    where: { guildId_key: { guildId, key: OVERLAY_CYCLE_KEY } },
    create: { guildId, key: OVERLAY_CYCLE_KEY, value: json },
    update: { value: json },
  });
  return value;
}

// For an overlay's own OBS source: hidden when switched off, or when the cycle shows it instead.
export async function hiddenOnOwn(guildId: string, id: string) {
  const [vis, c] = await Promise.all([loadVisibility(guildId), loadCycle(guildId)]);
  return vis[id] === false || inCycle(c, id);
}

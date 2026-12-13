import cron from "node-cron";
import { Client, EmbedBuilder, type BaseMessageOptions } from "discord.js";
import { appPanelComponents, cleanIdList } from "@spartacus/shared";
import { prisma } from "../lib/prisma";
import { isModuleEnabled } from "../lib/moduleGate";
import { logError } from "@spartacus/db";
import { isSendableChannel } from "../lib/channels";
import { resolveSavedEmbed, buildSavedEmbedPayload } from "../lib/savedEmbedRender";

type Panel = Awaited<ReturnType<typeof prisma.applicationPanel.findMany>>[number];

// Sends one panel's message and saves its id. Returns a plain reason when it
// can't, so the dashboard's Repost button can say what's wrong.
async function sendPanel(client: Client, panel: Panel): Promise<string | null> {
  if (!(await isModuleEnabled(panel.guildId, "APPLICATIONS"))) return "The Applications module is turned off.";
  const channel = await client.channels.fetch(panel.channelId).catch(() => null);
  if (!isSendableChannel(channel)) return "Spartacus can't post in that channel. Check it still exists and Spartacus can send messages there.";

  const typeIds = Array.isArray(panel.typeIds) ? (panel.typeIds as string[]) : [];
  const types = typeIds.length ? await prisma.applicationType.findMany({ where: { id: { in: typeIds } } }) : [];
  if (!types.some((t) => t.enabled)) return "Every application on this panel is turned off in Application Types.";

  // A saved embed only ever supplies the embed body — the apply
  // button/select row below is always required.
  const savedEmbed = await resolveSavedEmbed(panel.savedEmbedId);
  const embeds = savedEmbed
    ? (await buildSavedEmbedPayload(panel.guildId, savedEmbed)).embeds
    : [new EmbedBuilder().setColor(0x4c8dff).setTitle(panel.name).setDescription(panel.description || "Click below to apply.")];

  // Keep the panel's own order of types.
  const ordered = typeIds.map((id) => types.find((t) => t.id === id)).filter((t) => t !== undefined);
  // A type switched off everywhere shows as closed.
  const closed = [...cleanIdList(panel.closedTypeIds), ...ordered.filter((t) => !t.enabled).map((t) => t.id)];
  const components = appPanelComponents(panel, ordered, closed) as unknown as NonNullable<BaseMessageOptions["components"]>;

  let failure: unknown = null;
  const message = await channel.send({ embeds, components }).catch((err) => {
    failure = err;
    return null;
  });
  if (!message) {
    logError("bot", failure, panel.guildId);
    return "Discord refused the post. Check Spartacus can send messages and embeds in that channel.";
  }
  await prisma.applicationPanel.update({ where: { id: panel.id }, data: { messageId: message.id } });
  return null;
}

// Posts a panel straight away (the dashboard's Post / Repost button). The
// API has already cleared its old message.
export async function postApplicationPanelNow(client: Client, panelId: string): Promise<string | null> {
  const panel = await prisma.applicationPanel.findUnique({ where: { id: panelId } });
  if (!panel) return "That panel no longer exists.";
  if (panel.paused) return "This panel is closed. Turn on \"Taking applications\" first.";
  if (panel.messageId) return null;
  return sendPanel(client, panel);
}

// Posts (or reposts, after edits clear messageId) the button/dropdown panel
// for any ApplicationPanel that doesn't have a live message yet.
export function startApplicationPanelPosterJob(client: Client) {
  cron.schedule("* * * * *", async () => {
    const pending = await prisma.applicationPanel.findMany({ where: { messageId: null, paused: false }, take: 20 });
    for (const panel of pending) await sendPanel(client, panel).catch((err) => logError("bot", err, panel.guildId));
  });
}

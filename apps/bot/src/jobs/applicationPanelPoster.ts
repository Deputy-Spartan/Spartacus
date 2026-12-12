import cron from "node-cron";
import { Client, EmbedBuilder, type BaseMessageOptions } from "discord.js";
import { appPanelComponents, cleanIdList } from "@spartacus/shared";
import { prisma } from "../lib/prisma";
import { isModuleEnabled } from "../lib/moduleGate";
import { logError } from "@spartacus/db";
import { isSendableChannel } from "../lib/channels";
import { resolveSavedEmbed, buildSavedEmbedPayload } from "../lib/savedEmbedRender";

// Posts (or reposts, after edits clear messageId) the button/dropdown panel
// for any ApplicationPanel that doesn't have a live message yet.
export function startApplicationPanelPosterJob(client: Client) {
  cron.schedule("* * * * *", async () => {
    let loggedThisTick = 0;
    const pending = await prisma.applicationPanel.findMany({ where: { messageId: null, paused: false }, take: 20 });

    for (const panel of pending) {
      if (!(await isModuleEnabled(panel.guildId, "APPLICATIONS"))) continue;
      const channel = await client.channels.fetch(panel.channelId).catch(() => null);
      if (!isSendableChannel(channel)) continue;

      const typeIds = Array.isArray(panel.typeIds) ? (panel.typeIds as string[]) : [];
      const types = typeIds.length
        ? await prisma.applicationType.findMany({ where: { id: { in: typeIds } } })
        : [];
      if (!types.some((t) => t.enabled)) continue;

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

      const message = await channel.send({ embeds, components }).catch((err) => {
        if (loggedThisTick < 5) { logError("bot", err, panel.guildId); loggedThisTick++; }
        return null;
      });
      if (message) await prisma.applicationPanel.update({ where: { id: panel.id }, data: { messageId: message.id } });
    }
  });
}

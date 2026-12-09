import { EmbedBuilder, type BaseMessageOptions } from "discord.js";
import type { SquadPost } from "@prisma/client";
import { sanitizeRsvpOptions, type RsvpOption } from "@spartacus/shared";
import { resolveSavedEmbed, buildSavedEmbedPayload, type SavedEmbedData } from "./savedEmbedRender";
import { rsvpButtonRows, rsvpSignupFields } from "./eventRender";

type Pick = { userId: string; choice: string };

// The people taking a spot: everyone on a button that counts as going.
export function takenSpots(options: RsvpOption[], signups: Pick[]) {
  const going = new Set(options.filter((o) => o.going).map((o) => o.key));
  return signups.filter((s) => going.has(s.choice));
}

// The whole Squad Sign-up post: its design, then on the first embed the
// start time, the spots line and one name list per button, with the
// buttons under the message.
export async function buildSquadPayload(post: SquadPost, signups: Pick[]): Promise<BaseMessageOptions> {
  const ts = post.startsAt ? Math.floor(post.startsAt.getTime() / 1000) : null;
  const tokens = { "{start}": ts ? `<t:${ts}:F>` : "", "{starts_in}": ts ? `<t:${ts}:R>` : "" };
  const design = (await resolveSavedEmbed(post.savedEmbedId)) ?? (post.creatorData as SavedEmbedData | null);
  const base: BaseMessageOptions = design ? await buildSavedEmbedPayload(post.guildId, design, tokens) : { content: "", embeds: [] };

  const options = sanitizeRsvpOptions(post.rsvpOptions);
  const taken = takenSpots(options, signups).length;
  const extra: Array<{ name: string; value: string; inline?: boolean }> = [];
  if (ts) extra.push({ name: "🕒 Starts", value: `<t:${ts}:F> (<t:${ts}:R>)`, inline: true });
  if (post.maxSignups) {
    const full = taken >= post.maxSignups;
    extra.push({ name: full ? "🔒 Full" : "👥 Spots", value: `${taken} / ${post.maxSignups}${full ? " — locked in" : ""}`, inline: true });
  }
  if (post.vcChannelId && !post.vcClosedAt) extra.push({ name: "🔊 Squad voice", value: `<#${post.vcChannelId}>`, inline: true });
  const fields = [...extra, ...rsvpSignupFields(options, signups)];

  const embeds = [...(base.embeds ?? [])];
  const first = embeds.length ? EmbedBuilder.from(embeds[0] as EmbedBuilder) : new EmbedBuilder().setColor(0x00e5ff).setTitle("Squad Sign-up");
  const room = 25 - (first.data.fields?.length ?? 0);
  first.addFields(fields.slice(0, Math.max(0, room)));
  if (embeds.length) embeds[0] = first;
  else embeds.push(first);

  const rows = rsvpButtonRows(options, (key) => `squad:${post.id}:${key}`);
  const own = (base.components ?? []).slice(0, Math.max(0, 5 - rows.length));
  return { content: base.content || undefined, embeds, components: [...own, ...rows] };
}

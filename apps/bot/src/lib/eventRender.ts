import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type BaseMessageOptions } from "discord.js";
import { rsvpOptionName, sanitizeRsvpOptions, type RsvpOption, type RsvpOptionColor } from "@spartacus/shared";
import { applyEmbedExtra } from "./embedExtra";
import { resolveSavedEmbed, buildSavedEmbedPayload } from "./savedEmbedRender";

interface LinkButton {
  label: string;
  url: string;
}

export type RsvpRole = "TANK" | "DPS" | "HEALER" | "ATTENDING" | "ABSENT";

export const RSVP_ROLE_META: Record<RsvpRole, { label: string; fieldName: string; style: ButtonStyle }> = {
  TANK: { label: "Tank", fieldName: "🛡️ Tank", style: ButtonStyle.Primary },
  DPS: { label: "DPS", fieldName: "⚔️ DPS", style: ButtonStyle.Danger },
  HEALER: { label: "Healer", fieldName: "✨ Healer", style: ButtonStyle.Success },
  ATTENDING: { label: "Attending", fieldName: "✅ Attending", style: ButtonStyle.Secondary },
  ABSENT: { label: "Absent", fieldName: "❌ Absent", style: ButtonStyle.Secondary },
};

export interface EventLike {
  id: string;
  title: string;
  description: string | null;
  startTime: Date;
  embedEnabled: boolean;
  embedColor: string | null;
  buttons: unknown;
  enabledRoles: unknown;
  rsvpOptions?: unknown;
  embedExtra?: unknown;
  guildId?: string;
  savedEmbedId?: string | null;
}

function parseEnabledRoles(input: unknown): RsvpRole[] {
  const list = Array.isArray(input) ? (input as string[]) : [];
  const valid = list.filter((r): r is RsvpRole => r in RSVP_ROLE_META);
  return valid.length > 0 ? valid : (["TANK", "DPS", "HEALER", "ATTENDING", "ABSENT"] as RsvpRole[]);
}

function rsvpRow(eventId: string, roles: RsvpRole[]) {
  if (roles.length === 0) return null;
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    roles.map((role) =>
      new ButtonBuilder().setCustomId(`event:${eventId}:${role}`).setLabel(RSVP_ROLE_META[role].label).setStyle(RSVP_ROLE_META[role].style)
    )
  );
}

const OPTION_STYLE: Record<RsvpOptionColor, ButtonStyle> = {
  blue: ButtonStyle.Primary,
  grey: ButtonStyle.Secondary,
  green: ButtonStyle.Success,
  red: ButtonStyle.Danger,
};

// One custom button. A server emoji (<:name:id>) goes in the emoji slot; a
// normal emoji goes in the label text, so a mistyped emoji can never stop
// the event from posting.
function optionButton(customId: string, o: RsvpOption) {
  const button = new ButtonBuilder().setCustomId(customId).setStyle(OPTION_STYLE[o.color]);
  const server = /^<(a?):(\w{2,32}):(\d{15,25})>$/.exec(o.emoji);
  if (server) return button.setEmoji({ id: server[3], name: server[2], animated: server[1] === "a" }).setLabel(o.label.slice(0, 80));
  return button.setLabel(rsvpOptionName(o));
}

// Custom buttons, five to a row. Announcements use these too, with their
// own custom id.
export function rsvpButtonRows(options: RsvpOption[], customIdFor: (key: string) => string) {
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < options.length; i += 5) {
    rows.push(new ActionRowBuilder<ButtonBuilder>().addComponents(options.slice(i, i + 5).map((o) => optionButton(customIdFor(o.key), o))));
  }
  return rows;
}

// One inline embed field per button, listing who picked it.
export function rsvpSignupFields(options: RsvpOption[], signups: Array<{ userId: string; choice?: string | null }>) {
  return options.map((o) => ({
    name: rsvpOptionName(o),
    value:
      signups
        .filter((s) => s.choice === o.key)
        .map((s) => `<@${s.userId}>`)
        .join("\n")
        .slice(0, 1024) || "—",
    inline: true,
  }));
}

function optionRows(eventId: string, options: RsvpOption[]) {
  return rsvpButtonRows(options, (key) => `event:${eventId}:OPT:${key}`);
}

function linkButtonsRow(buttons: unknown) {
  const list = Array.isArray(buttons) ? (buttons as LinkButton[]) : [];
  if (list.length === 0) return null;
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    list.map((b) => new ButtonBuilder().setLabel(b.label).setURL(b.url).setStyle(ButtonStyle.Link))
  );
}

// The RSVP row only includes whichever roles the dashboard left enabled —
// a simple meetup might just want Attending/Absent, not the raid roles —
// plus an optional second row of link buttons. The embed toggle controls
// only whether the decorative info card renders vs a plain-text summary;
// RSVP still works either way.
// Custom RSVP buttons (event.rsvpOptions) replace the built-in role buttons
// when there are any.
export async function buildEventPayload(
  event: EventLike,
  signups: Array<{ userId: string; role: string; choice?: string | null }> = []
): Promise<BaseMessageOptions> {
  const options = sanitizeRsvpOptions(event.rsvpOptions);
  const custom = options.length > 0;
  const roles = custom ? [] : parseEnabledRoles(event.enabledRoles);
  const list = (match: (s: { role: string; choice?: string | null }) => boolean) =>
    signups.filter(match).map((s) => `<@${s.userId}>`).join("\n").slice(0, 1024) || "—";
  const signupFields = custom
    ? options.map((o) => ({ name: rsvpOptionName(o), value: list((s) => s.choice === o.key), inline: true }))
    : roles.map((role) => ({ name: RSVP_ROLE_META[role].fieldName, value: list((s) => !s.choice && s.role === role), inline: true }));
  const rows = [...(custom ? optionRows(event.id, options) : [rsvpRow(event.id, roles)]), linkButtonsRow(event.buttons)].filter(
    (r): r is ActionRowBuilder<ButtonBuilder> => r !== null
  );

  // A post built in the dashboard (or a library embed). The sign-up lists
  // still go on the first embed, and the RSVP buttons under the message.
  const saved = event.guildId ? await resolveSavedEmbed(event.savedEmbedId) : null;
  if (saved) {
    const ts = Math.floor(event.startTime.getTime() / 1000);
    const built = await buildSavedEmbedPayload(event.guildId!, saved, {
      "{title}": event.title,
      "{description}": event.description ?? "",
      "{start}": `<t:${ts}:F>`,
      "{starts_in}": `<t:${ts}:R>`,
    });
    const embeds = [...(built.embeds ?? [])];
    if (embeds.length && signupFields.length) {
      const first = EmbedBuilder.from(embeds[0] as EmbedBuilder);
      const room = 25 - (first.data.fields?.length ?? 0);
      first.addFields(signupFields.slice(0, Math.max(0, room)));
      embeds[0] = first;
    }
    return { content: built.content ?? "", embeds, components: [...(built.components ?? []).slice(0, 5 - rows.length), ...rows] };
  }

  if (!event.embedEnabled) {
    const content = `**${event.title}**\n${event.description ?? ""}\n🕒 <t:${Math.floor(event.startTime.getTime() / 1000)}:F>`;
    return { content, embeds: [], components: rows };
  }

  const embed = new EmbedBuilder()
    .setColor((event.embedColor ?? "#00E5FF") as `#${string}`)
    .setTitle(`⚔️ ${event.title}`)
    .setDescription(event.description ?? "No description provided.")
    .addFields(
      { name: "🕒 Starts", value: `<t:${Math.floor(event.startTime.getTime() / 1000)}:F>`, inline: true },
      ...signupFields
    )
    .setFooter({ text: "Spartacus Event Coordination" });
  applyEmbedExtra(embed, event.embedExtra);

  return { content: "", embeds: [embed], components: rows };
}

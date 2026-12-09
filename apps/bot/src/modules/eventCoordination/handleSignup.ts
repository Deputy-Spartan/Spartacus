import { ButtonInteraction, EmbedBuilder } from "discord.js";
import { prisma } from "../../lib/prisma";
import { buildEventPayload } from "../../lib/eventRender";
import { rsvpOptionName, sanitizeRsvpOptions, type SignupRole } from "@spartacus/shared";
import { setVoiceAccess } from "../../lib/privateVoice";

// If the event's private voice channel is open, let them in or take them off.
async function syncEventVoice(interaction: ButtonInteraction, event: { vcChannelId: string | null; vcClosedAt: Date | null }, role: SignupRole) {
  if (event.vcChannelId && !event.vcClosedAt) await setVoiceAccess(interaction.client, event.vcChannelId, interaction.user.id, role !== "ABSENT");
}

const ROLE_FIELD_LABELS: Record<SignupRole, string> = {
  TANK: "🛡️ Tank",
  DPS: "⚔️ DPS",
  HEALER: "✨ Healer",
  ATTENDING: "✅ Attending",
  ABSENT: "❌ Absent",
  TENTATIVE: "❔ Tentative",
};

export async function handleEventSignupInteraction(interaction: ButtonInteraction) {
  const [, eventId, role, optionKey] = interaction.customId.split(":") as [string, string, string, string | undefined];
  // Answer Discord first: it gives up after 3 seconds ("The application
  // didn't respond in time"), and the database work below can take longer.
  await interaction.deferUpdate();
  if (role === "OPT") return handleCustomOption(interaction, eventId, optionKey ?? "");

  const event = await prisma.event.findUnique({ where: { id: eventId } });
  if (!event) {
    await interaction.followUp({ content: "This event no longer exists.", ephemeral: true });
    return;
  }

  const signupRole = role as SignupRole;
  await prisma.eventSignup.upsert({
    where: { eventId_userId: { eventId, userId: interaction.user.id } },
    create: { eventId, userId: interaction.user.id, role: signupRole },
    update: { role: signupRole, choice: null },
  });
  await syncEventVoice(interaction, event, signupRole);

  if (interaction.message.embeds.length === 0) {
    // Embed disabled for this event — RSVP is still recorded, there's just
    // no info card to update the role counts on.
    await interaction.followUp({ content: `Marked you as **${ROLE_FIELD_LABELS[signupRole]}**.`, ephemeral: true });
    return;
  }

  const signups = await prisma.eventSignup.findMany({ where: { eventId, choice: null } });
  const grouped = signups.reduce<Record<SignupRole, string[]>>(
    (acc, s) => {
      acc[s.role as SignupRole] = [...(acc[s.role as SignupRole] ?? []), `<@${s.userId}>`];
      return acc;
    },
    { TANK: [], DPS: [], HEALER: [], ATTENDING: [], ABSENT: [], TENTATIVE: [] }
  );

  const embed = EmbedBuilder.from(interaction.message.embeds[0]).setFields(
    interaction.message.embeds[0].fields.map((f) => {
      const entry = (Object.entries(ROLE_FIELD_LABELS) as [SignupRole, string][]).find(
        ([, label]) => label === f.name
      );
      if (!entry) return f;
      const [roleKey] = entry;
      const names = grouped[roleKey];
      return { ...f, value: names.length ? names.join("\n") : "—" };
    })
  );

  await interaction.editReply({ embeds: [embed] });
}

// A custom RSVP button (dashboard "RSVP buttons" list). Re-renders the
// whole post from the database so every sign-up list stays correct.
async function handleCustomOption(interaction: ButtonInteraction, eventId: string, key: string) {
  const event = await prisma.event.findUnique({ where: { id: eventId } });
  if (!event) {
    await interaction.followUp({ content: "This event no longer exists.", ephemeral: true });
    return;
  }
  const option = sanitizeRsvpOptions(event.rsvpOptions).find((o) => o.key === key);
  if (!option) {
    await interaction.followUp({ content: "That button was removed from this event.", ephemeral: true });
    return;
  }

  const role: SignupRole = option.going ? "ATTENDING" : "ABSENT";
  await prisma.eventSignup.upsert({
    where: { eventId_userId: { eventId, userId: interaction.user.id } },
    create: { eventId, userId: interaction.user.id, role, choice: option.key },
    update: { role, choice: option.key },
  });
  await syncEventVoice(interaction, event, role);

  if (interaction.message.embeds.length === 0) {
    await interaction.followUp({ content: `Marked you as **${rsvpOptionName(option)}**.`, ephemeral: true });
    return;
  }

  const signups = await prisma.eventSignup.findMany({ where: { eventId } });
  const payload = await buildEventPayload(event, signups);
  await interaction.editReply(payload);
}

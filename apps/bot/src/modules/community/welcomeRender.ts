import { ActionRowBuilder, ButtonBuilder, ButtonStyle, Client, Guild, GuildMember, PartialGuildMember } from "discord.js";
import { prisma } from "../../lib/prisma";
import { buildStickyPayload } from "../../lib/stickyRender";
import { resolveSavedEmbed } from "../../lib/savedEmbedRender";
import { isSendableChannel } from "../../lib/channels";
import type { WelcomeConfig, WelcomeGreeting } from "@prisma/client";

// Placeholders for pictures and numbers: {avatar} (their profile picture),
// {server_icon} and {count} (members now).
function extraTokens(guild: Guild, member: GuildMember | PartialGuildMember): Record<string, string> {
  return {
    "{avatar}": member.user.displayAvatarURL(),
    "{server_icon}": guild.iconURL() ?? "",
    "{count}": guild.memberCount.toLocaleString("en-US"),
  };
}

// Every {placeholder} in the words, not just the first of each.
function fillWords(text: string, tokens: Record<string, string>): string {
  let out = text;
  for (const [k, v] of Object.entries(tokens)) if (!k.includes("avatar") && !k.includes("icon")) out = out.split(k).join(v);
  return out;
}

// Shared by guildMemberAdd.ts (a real join) and sendWelcomeTest below (the
// dashboard's "Send Test" button) so both produce byte-identical output.
export async function buildWelcomePayload(guild: Guild, config: WelcomeConfig, member: GuildMember) {
  const tokens = { "{user}": `<@${member.id}>`, "{server}": guild.name, ...extraTokens(guild, member) };

  const greetings = await prisma.welcomeGreeting.findMany({ where: { guildId: guild.id, enabled: true } });
  const greeting: WelcomeGreeting | null = greetings.length > 0 ? greetings[Math.floor(Math.random() * greetings.length)] : null;

  const text = fillWords(greeting?.text ?? config.welcomeText ?? "Welcome to {server}, {user}!", tokens);

  const saved = await resolveSavedEmbed(config.savedEmbedId);
  // {message} is the greeting text (a random greeting, or the Welcome Message),
  // so a designed embed keeps Random Greetings working.
  const payload = await buildStickyPayload(
    {
      content: config.embedEnabled ? "" : text,
      embedEnabled: config.embedEnabled,
      embedTitle: config.embedTitle,
      embedDescription: text,
      embedColor: config.embedColor,
      buttons: config.buttons,
      embedExtra: config.embedExtra,
    },
    { thumbnailUrl: member.user.displayAvatarURL(), savedEmbed: saved, guildId: guild.id, tokens: { ...tokens, "{message}": text } }
  );

  // Discord never delivers a ping notification for a mention that only
  // appears inside an embed, so add the bare mention back to `content` if
  // embed mode left it empty — see guildMemberAdd.ts for the full reasoning.
  // Servers can turn this off to show the name only inside the embed.
  if (config.pingAboveEmbed !== false && !payload.content?.includes(tokens["{user}"])) {
    payload.content = [tokens["{user}"], payload.content].filter(Boolean).join(" ");
  }

  // A random greeting brings its own wave button; otherwise the welcome's own, when it has one.
  const waveLabel = greeting ? greeting.buttonLabel : config.waveLabel?.trim();
  if (waveLabel) {
    const waveRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId(`welcomewave:${greeting?.id ?? "main"}:${member.id}`).setLabel(waveLabel.slice(0, 80)).setStyle(ButtonStyle.Secondary)
    );
    payload.components = [...(payload.components ?? []), waveRow];
  }

  return payload;
}

// Shared by guildMemberRemove.ts (a real leave) and sendWelcomeTest below.
// `asMention` is only ever true for the test send: a real goodbye uses the
// plain username since a member who already left can't be usefully pinged,
// but the test's "member" is the admin themselves, still in the server, so
// mentioning them (and getting the same real ping Welcome's test gets) is
// what actually proves the message works.
export async function buildGoodbyePayload(guild: Guild, config: WelcomeConfig, member: GuildMember | PartialGuildMember, asMention = false) {
  const tokens = { "{user}": asMention ? `<@${member.id}>` : member.user.username, "{server}": guild.name, ...extraTokens(guild, member) };
  const text = fillWords(config.goodbyeText ?? "{user} has left {server}.", tokens);

  // The goodbye has its own embed now; before that it shared the welcome's.
  const saved = await resolveSavedEmbed(config.goodbyeSavedEmbedId);
  const payload = await buildStickyPayload(
    {
      content: config.embedEnabled ? "" : text,
      embedEnabled: config.embedEnabled,
      embedTitle: config.embedTitle,
      embedDescription: text,
      embedColor: config.embedColor,
      buttons: config.buttons,
      embedExtra: config.embedExtra,
    },
    { savedEmbed: saved, guildId: guild.id, tokens: { ...tokens, "{message}": text } }
  );

  if (asMention && !payload.content?.includes(tokens["{user}"])) {
    payload.content = [tokens["{user}"], payload.content].filter(Boolean).join(" ");
  }

  return payload;
}

// Dashboard's "Send Test" button — posts the real welcome or goodbye
// message to the configured channel using the clicking admin's own account
// standing in for the member, prefixed so it's clearly a test. Reuses the
// exact same render functions a real join/leave uses, so what's previewed
// is exactly what members will see (pings included).
export async function sendWelcomeTest(client: Client, guildId: string, callerId: string, kind: "welcome" | "goodbye"): Promise<{ ok: boolean; error?: string }> {
  const config = await prisma.welcomeConfig.findUnique({ where: { guildId } });
  if (!config?.channelId) return { ok: false, error: "Set a welcome channel first." };

  const guild = await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) return { ok: false, error: "Couldn't load this server." };

  if (kind === "goodbye" && config.leaveEnabled === false) return { ok: false, error: "Leave messages are off. Turn them on in the Channels step." };
  const channelId = kind === "goodbye" ? config.leaveChannelId ?? config.channelId : config.channelId;
  const channel = await guild.channels.fetch(channelId).catch(() => null);
  if (!isSendableChannel(channel)) return { ok: false, error: "The configured channel isn't postable." };

  const member = await guild.members.fetch(callerId).catch(() => null);
  if (!member) return { ok: false, error: "Couldn't find your membership in this server." };

  const payload = kind === "welcome" ? await buildWelcomePayload(guild, config, member) : await buildGoodbyePayload(guild, config, member, true);
  const prefix = `🧪 **Test ${kind === "welcome" ? "welcome" : "goodbye"} message** — only you triggered this, no one actually joined/left.`;
  await channel.send({ ...payload, content: [prefix, payload.content].filter(Boolean).join("\n") });

  return { ok: true };
}

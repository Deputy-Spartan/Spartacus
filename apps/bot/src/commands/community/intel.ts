import { ActionRowBuilder, ButtonBuilder, ButtonStyle, SlashCommandBuilder, type MessageActionRowComponentBuilder } from "discord.js";
import { intelAllowed, intelGame, intelPage, matchNames, type IntelGame } from "@spartacus/shared";
import type { CommandModule } from "../types";
import { intelEntry } from "../../lib/gameIntelData";
import { entryEmbed, gamesHere, intelSettings, placeOf, searchGame, wrongPlace } from "../../modules/community/gameIntel";

// /intel: look up anything from the games turned on in Game Intel. Only the
// games allowed in this channel show up; anywhere else it answers privately.
// A picked suggestion's value is "<game code>|<set>|<id>".

const command: CommandModule = {
  moduleKey: "GAME_INTEL",
  data: new SlashCommandBuilder()
    .setName("intel")
    .setDescription("Look up game info: items, heists, quests, enemies and more")
    .addStringOption((o) => o.setName("search").setDescription("Start typing a name").setRequired(true).setAutocomplete(true).setMaxLength(100))
    .addStringOption((o) => o.setName("game").setDescription("Only needed when more than one game works here").setAutocomplete(true)) as SlashCommandBuilder,

  async autocomplete(i) {
    if (!i.guildId) return void (await i.respond([]).catch(() => null));
    const [s, place] = await Promise.all([intelSettings(i.guildId), placeOf(i.client, i.channelId)]);
    const here = gamesHere(s, place);
    const focused = i.options.getFocused(true);
    const typed = String(focused.value);
    if (focused.name === "game") {
      return void (await i.respond(matchNames(here, typed).map((g) => ({ name: `${g.emoji} ${g.name}`, value: g.code }))).catch(() => null));
    }
    if (!here.length) return void (await i.respond([{ name: "🔒 Game lookups don't work in this channel", value: "__locked" }]).catch(() => null));
    const picked = intelGame(i.options.getString("game") ?? "");
    const games = picked && here.includes(picked) ? [picked] : here.filter((g) => g.sets.length);
    if (typed.trim().length < 2) {
      return void (await i.respond([{ name: `Type 2+ letters to search ${games.map((g) => g.name).join(", ")}`.slice(0, 100), value: "__hint" }]).catch(() => null));
    }
    const found = await Promise.all(games.map(async (g) => (await searchGame(g, typed, 2200)).map((h) => ({ ...h, g }))));
    const many = games.length > 1;
    const best = matchNames(found.flat(), typed, 25);
    await i
      .respond(best.map((h) => ({ name: `${h.e.name} · ${many ? `${h.g.name} · ` : ""}${h.e.cat}`.slice(0, 100), value: `${h.g.code}|${h.set}|${h.e.id}`.slice(0, 100) })))
      .catch(() => null);
  },

  async execute(i) {
    if (!i.guildId) return;
    const [s, place] = await Promise.all([intelSettings(i.guildId), placeOf(i.client, i.channelId)]);
    const here = gamesHere(s, place);
    const value = i.options.getString("search", true);
    const picked = intelGame(i.options.getString("game") ?? "");
    const parts = /^([a-z0-9]{2})\|([a-z0-9-]+)\|(.+)$/.exec(value);
    const game: IntelGame | null = parts ? intelGame(parts[1]) : picked;

    // Wrong channel: a hidden message saying where it works.
    if (game && !intelAllowed(s.games[game.id], place.id, place.parents)) return void (await i.reply({ content: wrongPlace(s, game), ephemeral: true }));
    if (!here.length) return void (await i.reply({ content: wrongPlace(s, null), ephemeral: true }));
    if (value.startsWith("__")) return void (await i.reply({ content: "Start typing a name, then pick one from the list.", ephemeral: true }));

    await i.deferReply();
    let hit: { g: IntelGame; set: string; id: string } | null = parts && game ? { g: game, set: parts[2], id: parts[3] } : null;
    if (!hit) {
      // Typed without picking: the best match in the games that work here.
      const games = game ? [game] : here.filter((g) => g.sets.length);
      for (const g of games) {
        const h = (await searchGame(g, value))[0];
        if (h) {
          hit = { g, set: h.set, id: h.e.id };
          break;
        }
      }
    }
    const e = hit ? await intelEntry(hit.g.id, hit.set, hit.id).catch(() => null) : null;
    if (!hit || !e) return void (await i.editReply(`I couldn't find **${value.slice(0, 80)}**. Start typing and pick one from the list.`));
    const link = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(intelPage(hit.g)).setLabel("Open on MetaForge"));
    await i.editReply({ embeds: [await entryEmbed(hit.g, hit.set, e)], components: [link] });
  },
};

export default command;

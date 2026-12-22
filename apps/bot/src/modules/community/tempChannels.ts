import { ChannelType, Events, VoiceState, type Client, type Guild, type GuildMember, type VoiceChannel } from "discord.js";
import type { TempChannelLobby } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { cleanTempGameChoices, type TempGameChoice } from "@spartacus/shared";
import { tempChannelControls } from "./tempChannelControls";
import { gameCategory, nextTempName, removeEmptyGameCategory } from "./tempGameCategories";
import { logTempCreated, logTempDeleted, noteTempJoin } from "./tempChannelLog";

export const name = Events.VoiceStateUpdate;

// Timers keyed by instance id, capped implicitly by the number of live temp
// channels — never grows unbounded since we clear on channel deletion.
const deleteTimers = new Map<string, ReturnType<typeof setTimeout>>();

export async function execute(oldState: VoiceState, newState: VoiceState) {
  const guildId = newState.guild.id;
  const enabled = await isModuleEnabled(guildId, "TEMP_CHANNELS");
  if (!enabled) return;

  if (newState.channelId && newState.channelId !== oldState.channelId) {
    await handleJoin(newState);
  }
  if (newState.channelId && newState.channelId !== oldState.channelId && newState.channel) {
    void noteTempJoin(newState.channelId, newState.id, newState.channel.members.size);
  }
  if (oldState.channelId && oldState.channelId !== newState.channelId) {
    await handleLeaveCheck(oldState);
  }
}

// Makes a squad channel for a member, from either way in: joining the lobby
// voice channel, or picking a game on the panel. With a game it's named for
// that game, and with Group Squads by Game on it goes in that game's category.
export async function createSquad(guild: Guild, member: GuildMember, lobby: TempChannelLobby, game?: TempGameChoice): Promise<VoiceChannel | null> {
  const parentId = (game && lobby.gameCategories ? (await gameCategory(guild, lobby, game))?.id : null) ?? lobby.categoryId ?? null;
  const name = nextTempName(guild, parentId, game?.nameFormat ?? lobby.nameFormat, member.displayName);
  const created = await guild.channels
    .create({
      name,
      type: ChannelType.GuildVoice,
      parent: parentId ?? undefined,
      userLimit: game?.userLimit || lobby.userLimit || undefined,
      bitrate: lobby.bitrate ? Math.min(lobby.bitrate, guild.maximumBitrate) : undefined,
    })
    .catch(() => null);
  if (!created) {
    await removeEmptyGameCategory(guild, parentId).catch(() => null);
    return null;
  }

  await placeSquad(guild, created, lobby).catch(() => null);

  if (member.voice.channelId) await member.voice.setChannel(created.id).catch(() => null);
  // A game picked on the panel already named the channel, so it skips the game menu.
  const games = lobby.gamePicker && !game ? cleanTempGameChoices(lobby.gameChoices) : [];
  const controlsThreadId = await postControls(guild, created, lobby, member, games, game);

  let textChannelId: string | undefined;
  if (lobby.pairTextChannel) {
    const textChannel = await guild.channels
      .create({
        name: `${name}-text`,
        type: ChannelType.GuildText,
        parent: parentId ?? undefined,
        permissionOverwrites: lobby.hideTextFromNonMembers
          ? [{ id: guild.roles.everyone.id, deny: ["ViewChannel"] }, { id: member.id, allow: ["ViewChannel"] }]
          : undefined,
      })
      .catch(() => null);
    textChannelId = textChannel?.id;
  }

  await prisma.tempChannelInstance.create({
    data: { guildId: guild.id, lobbyId: lobby.id, channelId: created.id, textChannelId, controlsThreadId, ownerId: member.id, name: created.name },
  });
  void logTempCreated(guild, created, lobby, member, { game, textChannelId, controlsThreadId }).catch(() => null);
  return created;
}

// Moves the new squad to the spot picked for the lobby: under the lobby
// channel (the default), the top of the category, or under a picked channel,
// always after any squads already there so they stay in order. A picked
// channel that's gone or in another category means the bottom. Never below
// the server's AFK channel.
async function placeSquad(guild: Guild, squad: VoiceChannel, lobby: TempChannelLobby) {
  const where = lobby.squadPlacement;
  const voice = [...guild.channels.cache.values()]
    .filter((c) => c.parentId === squad.parentId && (c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice) && c.id !== squad.id)
    .sort((a, b) => ("rawPosition" in a && "rawPosition" in b ? a.rawPosition - b.rawPosition : 0) || (BigInt(a.id) < BigInt(b.id) ? -1 : 1));

  let at = voice.length;
  if (where === "TOP") at = 0;
  else if (where !== "BOTTOM") {
    const anchorId = where === "AFTER" ? lobby.placeAfterChannelId : lobby.lobbyChannelId;
    const i = anchorId ? voice.findIndex((c) => c.id === anchorId) : -1;
    if (i >= 0) at = i + 1;
  }
  if (at < voice.length) {
    const squadIds = new Set(
      (await prisma.tempChannelInstance.findMany({ where: { lobbyId: lobby.id }, select: { channelId: true } })).map((i) => i.channelId)
    );
    while (at < voice.length && squadIds.has(voice[at].id)) at += 1;
  }
  const afkAt = guild.afkChannelId ? voice.findIndex((c) => c.id === guild.afkChannelId) : -1;
  if (afkAt >= 0 && at > afkAt) at = afkAt;
  // Discord already put it at the bottom.
  if (at === voice.length) return;

  voice.splice(at, 0, squad);
  await guild.channels.setPositions(voice.map((c, position) => ({ channel: c.id, position })));
}

// Puts the Lock, Rename and Limit buttons in the voice channel's chat, or in
// a private thread only the creator is added to. Falls back to the voice chat
// if the thread can't be made. Returns the thread's id when there is one.
async function postControls(guild: Guild, squad: VoiceChannel, lobby: TempChannelLobby, member: GuildMember, games: TempGameChoice[], picked?: TempGameChoice) {
  const options = { games, ownerId: member.id, picked, guide: lobby.guideButton, guild };
  if (lobby.controlsWhere === "THREAD" && lobby.controlsChannelId) {
    const parent = await guild.channels.fetch(lobby.controlsChannelId).catch(() => null);
    if (parent?.type === ChannelType.GuildText) {
      const thread = await parent.threads
        .create({ name: `🔧 ${squad.name}`.slice(0, 100), type: ChannelType.PrivateThread, invitable: false, autoArchiveDuration: 10080 })
        .catch(() => null);
      if (thread) {
        await thread.members.add(member.id).catch(() => null);
        await thread.send(tempChannelControls(squad.id, { ...options, thread: true })).catch(() => null);
        return thread.id;
      }
    }
  }
  await squad.send(tempChannelControls(squad.id, options)).catch(() => null);
  return undefined;
}

async function handleJoin(state: VoiceState) {
  const lobby = await prisma.tempChannelLobby.findFirst({
    where: { guildId: state.guild.id, lobbyChannelId: state.channelId as string },
  });
  if (!lobby || !lobby.joinToCreate || !state.member) return;
  const squad = await createSquad(state.guild, state.member, lobby);
  // Left while it was still being set up, before the bot knew it was a squad.
  if (squad && squad.members.size === 0) await scheduleEmptyCheck(state.guild, squad.id);
}

// Deletes the squad channel after the lobby's wait if it's still empty, then
// its paired text channel, and its game category once that's empty too.
export async function scheduleEmptyCheck(guild: Guild, channelId: string, delaySec?: number) {
  const instance = await prisma.tempChannelInstance.findFirst({ where: { channelId } });
  if (!instance) return;
  const lobby = await prisma.tempChannelLobby.findUnique({ where: { id: instance.lobbyId } });
  const wait = delaySec ?? lobby?.deleteAfterEmptySec ?? 0;

  const key = instance.id;
  if (deleteTimers.has(key)) clearTimeout(deleteTimers.get(key));

  deleteTimers.set(
    key,
    setTimeout(async () => {
      deleteTimers.delete(key);
      const stillEmpty = await guild.channels.fetch(channelId).catch(() => null);
      if (stillEmpty && stillEmpty.isVoiceBased() && stillEmpty.members.size > 0) return;

      const parentId = stillEmpty?.parentId;
      const lastName = stillEmpty?.name;
      const removed = stillEmpty ? await stillEmpty.delete().then(() => true, () => false) : false;
      if (stillEmpty && !removed) return; // couldn't delete it: try again on the next sweep
      const latest = await prisma.tempChannelInstance.findUnique({ where: { id: instance.id } }).catch(() => null);
      void logTempDeleted(guild, latest ?? instance, lastName ?? latest?.name ?? instance.name, !stillEmpty).catch(() => null);
      for (const id of [instance.textChannelId, instance.controlsThreadId]) {
        if (!id) continue;
        const extra = await guild.channels.fetch(id).catch(() => null);
        await extra?.delete().catch(() => null);
      }
      await prisma.tempChannelInstance.delete({ where: { id: instance.id } }).catch(() => null);
      // The last squad in a game's category takes the category with it.
      await removeEmptyGameCategory(guild, parentId).catch(() => null);
    }, wait * 1000)
  );
}

// Delete timers live in memory, so a bot restart (or a leave missed while the
// bot was offline) leaves empty squads behind. This finds them on start and
// every few minutes after, and forgets squads whose channel was removed by hand.
export function startTempChannelSweep(client: Client) {
  const sweep = async () => {
    const instances = await prisma.tempChannelInstance.findMany().catch(() => []);
    for (const instance of instances) {
      if (deleteTimers.has(instance.id)) continue;
      const guild = client.guilds.cache.get(instance.guildId);
      if (!guild) continue;
      const channel = await guild.channels.fetch(instance.channelId).catch((err) => (err?.code === 10003 ? "gone" : null));
      if (channel === "gone") {
        await scheduleEmptyCheck(guild, instance.channelId, 0);
        continue;
      }
      if (!channel || !channel.isVoiceBased() || channel.members.size > 0) continue;
      // Just made from the panel: give the owner time to join first.
      const age = (Date.now() - instance.createdAt.getTime()) / 1000;
      await scheduleEmptyCheck(guild, instance.channelId, age < 120 ? 120 - age : undefined);
    }
  };
  setTimeout(() => void sweep().catch(() => null), 15_000);
  setInterval(() => void sweep().catch(() => null), 5 * 60_000);
}

async function handleLeaveCheck(state: VoiceState) {
  if (!state.channelId) return;
  const channel = await state.guild.channels.fetch(state.channelId).catch(() => null);
  if (!channel || !channel.isVoiceBased() || channel.members.size > 0) return;
  await scheduleEmptyCheck(state.guild, state.channelId);
}

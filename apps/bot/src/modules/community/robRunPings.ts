import cron from "node-cron";
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, type ButtonInteraction, type Client, type MessageActionRowComponentBuilder } from "discord.js";
import { ROB_RUN_CREDIT, ROB_RUN_REGIONS, ROB_RUN_SOURCE, SERVER_LIFE_MS, cleanGameIntel, headsUpDue, newServersToPing, nextSeen, serverLevel, type RobRunRegion, type RobRunServer, type ServerPingKind, type ServerPings } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isModuleEnabled } from "../../lib/moduleGate";
import { isSendableChannel } from "../../lib/channels";
import { robRunNewest } from "../../lib/gameIntelData";

// 🆕 ROB RUN new server pings. Every 5 minutes Spartacus reads the newest
// servers on MetaForge for the regions and kinds a server picked, and pings
// for any that opened since the last look. Before the scheduled daily
// opening it posts a heads-up. Members can give themselves the ping role
// with 🔔 Notify me (gi:rrping).

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
interface PingState {
  seen: Record<string, number[]>; // "<region>:<kind>" → server ids already handled
  heads: Record<string, number>; // region → the opening the last heads-up was for
  posted: Array<{ c: string; m: string; until: number }>; // pings to delete when their server closes
}
const MAX_PER_RUN = 4; // never flood a channel if many open at once

const regionName = (r: RobRunRegion) => (r === "na" ? "N. America" : ROB_RUN_REGIONS.find((x) => x.id === r)?.name ?? r);
const kindName = (k: ServerPingKind) => (k === "vet" ? "Veterans" : "First-timers");
const t = (ms: number, style = "R") => `<t:${Math.floor(ms / 1000)}:${style}>`;

function cleanState(v: unknown): PingState {
  const o = (v && typeof v === "object" ? v : {}) as Partial<PingState>;
  const seen: Record<string, number[]> = {};
  for (const [k, ids] of Object.entries(o.seen ?? {})) if (Array.isArray(ids)) seen[k] = ids.filter((x) => typeof x === "number");
  const heads: Record<string, number> = {};
  for (const [k, n] of Object.entries(o.heads ?? {})) if (typeof n === "number") heads[k] = n;
  const posted = (Array.isArray(o.posted) ? o.posted : []).filter((p) => p && typeof p.c === "string" && typeof p.m === "string" && typeof p.until === "number").slice(-200);
  return { seen, heads, posted };
}

const notifyButton = () => new ButtonBuilder().setCustomId("gi:rrping").setLabel("Notify me").setEmoji("🔔").setStyle(ButtonStyle.Secondary);

export function newServerMessage(s: RobRunServer, region: RobRunRegion, p: ServerPings, test = false) {
  const kind: ServerPingKind = s.vet ? "vet" : "ft";
  const lv = serverLevel(s.occupancy);
  const embed = new EmbedBuilder()
    .setColor(0x3ba55d)
    .setTitle(`${test ? "🧪 Test: " : "🆕 "}New ${regionName(region)} ${kindName(kind)} server`)
    .setDescription(`**${s.name}** just opened · code **#${s.id}**\n${lv[0]} **${lv[1]}** right now.${s.occupancy === 0 ? " Get in early." : ""}`)
    .addFields(
      { name: "Opened", value: t(s.startTs), inline: true },
      { name: "Opened by", value: s.scheduled ? "The schedule" : "Extra server", inline: true },
      { name: "Closes", value: `About ${t(s.startTs + SERVER_LIFE_MS)}`, inline: true },
    )
    .setFooter({ text: ROB_RUN_CREDIT })
    .setTimestamp(new Date());
  const row: Row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder().setCustomId(`gi:srv:rr:${region}:new:${kind}:0:p`).setLabel("Newest servers").setEmoji("🖥️").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${ROB_RUN_SOURCE}/servers`).setLabel("Open on MetaForge"),
    ...(p.optIn && p.roleId ? [notifyButton()] : []),
  );
  const ping = !test && p.roleId ? `<@&${p.roleId}>` : "";
  return { content: test ? "🧪 This is a test. Nobody was pinged." : ping, embeds: [embed], components: [row], allowedMentions: { roles: ping && p.roleId ? [p.roleId] : [] } };
}

function headsUpMessage(region: RobRunRegion, next: number, p: ServerPings) {
  const kinds = p.kinds.map((k) => `${regionName(region)} ${kindName(k)}`).join(", ");
  const embed = new EmbedBuilder()
    .setColor(0xf0b232)
    .setTitle("⏰ New servers open soon")
    .setDescription(`New **${kinds}** servers open at **${t(next, "t")}**.\nThat's ${t(next)}.`)
    .setFooter({ text: `${ROB_RUN_CREDIT} · You'll get another ping when they're up` })
    .setTimestamp(new Date());
  const row: Row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`${ROB_RUN_SOURCE}/servers`).setLabel("Open on MetaForge"),
    ...(p.optIn && p.roleId ? [notifyButton()] : []),
  );
  return { content: p.roleId ? `<@&${p.roleId}>` : "", embeds: [embed], components: [row], allowedMentions: { roles: p.roleId ? [p.roleId] : [] } };
}

async function channelOf(client: Client, p: ServerPings) {
  if (!p.channelId) return null;
  const ch = await client.channels.fetch(p.channelId).catch(() => null);
  return isSendableChannel(ch) ? ch : null;
}

// One look for one server. `lists` holds what was already loaded this run.
async function checkGuild(client: Client, guildId: string, p: ServerPings, rawState: unknown, load: (r: RobRunRegion, k: ServerPingKind) => Promise<{ servers: RobRunServer[]; next: number | null } | null>) {
  const state = cleanState(rawState);
  const now = Date.now();
  const channel = await channelOf(client, p);
  let changed = false;

  for (const region of p.regions) {
    let next: number | null = null;
    for (const kind of p.kinds) {
      const data = await load(region, kind);
      if (!data) continue;
      next = next ?? data.next;
      const key = `${region}:${kind}`;
      const first = !state.seen[key]; // the first look only learns what's there
      const fresh = first ? [] : newServersToPing(data.servers, state.seen[key], now).slice(-MAX_PER_RUN);
      state.seen[key] = nextSeen(state.seen[key] ?? [], data.servers);
      changed = true;
      if (!channel) continue;
      for (const s of fresh) {
        const sent = await channel.send(newServerMessage(s, region, p)).catch((err) => {
          logError("bot", err, guildId);
          return null;
        });
        if (sent && p.cleanup) state.posted.push({ c: sent.channelId, m: sent.id, until: s.startTs + SERVER_LIFE_MS });
      }
    }
    if (channel && p.headsUp && headsUpDue(next, p.headsUpMins, state.heads[region], now) && next) {
      const sent = await channel.send(headsUpMessage(region, next, p)).catch((err) => {
        logError("bot", err, guildId);
        return null;
      });
      state.heads[region] = next;
      changed = true;
      if (sent && p.cleanup) state.posted.push({ c: sent.channelId, m: sent.id, until: next + 6 * 3600_000 });
    }
  }

  // Old pings whose server has closed.
  if (state.posted.some((x) => x.until < now)) {
    const keep: PingState["posted"] = [];
    for (const x of state.posted) {
      if (x.until >= now) keep.push(x);
      else {
        const ch = await client.channels.fetch(x.c).catch(() => null);
        if (isSendableChannel(ch) && "messages" in ch) await ch.messages.delete(x.m).catch(() => null);
      }
    }
    state.posted = keep;
    changed = true;
  }
  if (changed) await prisma.gameIntelConfig.update({ where: { guildId }, data: { serverPingState: state as unknown as object } }).catch(() => null);
}

let running = false;
export async function runServerPings(client: Client) {
  if (running) return;
  running = true;
  try {
    const rows = await prisma.gameIntelConfig.findMany({ select: { guildId: true, games: true, serverPings: true, serverPingState: true } }).catch(() => []);
    const loaded = new Map<string, Promise<{ servers: RobRunServer[]; next: number | null } | null>>();
    const load = (r: RobRunRegion, k: ServerPingKind) => {
      const key = `${r}:${k}`;
      if (!loaded.has(key)) loaded.set(key, robRunNewest(r, k).catch(() => null));
      return loaded.get(key)!;
    };
    for (const row of rows) {
      const s = cleanGameIntel(row as unknown as Record<string, unknown>);
      if (!s.serverPings.on || !s.games["rob-run"]?.on || !client.guilds.cache.has(row.guildId)) continue;
      if (!(await isModuleEnabled(row.guildId, "GAME_INTEL"))) continue;
      await checkGuild(client, row.guildId, s.serverPings, row.serverPingState, load).catch((err) => logError("bot", err, row.guildId));
    }
  } finally {
    running = false;
  }
}

export function startServerPingJob(client: Client) {
  cron.schedule("*/5 * * * *", () => void runServerPings(client).catch(() => null));
}

// ---- Dashboard buttons ----

async function pingsOf(guildId: string) {
  const row = await prisma.gameIntelConfig.findUnique({ where: { guildId } });
  return cleanGameIntel((row ?? {}) as unknown as Record<string, unknown>).serverPings;
}

// Posts a test ping with the newest matching server. Nobody is pinged.
export async function sendServerPingTest(client: Client, guildId: string): Promise<string | null> {
  if (!(await isModuleEnabled(guildId, "GAME_INTEL"))) return "Turn on Game Intel first.";
  const p = await pingsOf(guildId);
  if (!p.channelId) return "Pick the channel for the pings first.";
  const channel = await channelOf(client, p);
  if (!channel) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
  const region = p.regions[0];
  const data = await robRunNewest(region, p.kinds[0]).catch(() => null);
  const s = data?.servers[0];
  if (!s) return "MetaForge didn't answer. Try again in a minute.";
  const sent = await channel.send(newServerMessage(s, region, p, true)).catch(() => null);
  return sent ? null : "Discord refused the post. Check Spartacus can send messages and embeds there.";
}

// Posts the 🔔 Notify me message in the ping channel.
export async function postServerPingOptIn(client: Client, guildId: string): Promise<string | null> {
  if (!(await isModuleEnabled(guildId, "GAME_INTEL"))) return "Turn on Game Intel first.";
  const p = await pingsOf(guildId);
  if (!p.roleId) return "Pick the ping role first. The button gives members that role.";
  const channel = await channelOf(client, p);
  if (!channel) return p.channelId ? "Spartacus can't post in that channel." : "Pick the channel for the pings first.";
  const kinds = p.regions.flatMap((r) => p.kinds.map((k) => `${regionName(r)} ${kindName(k)}`)).join(", ");
  const embed = new EmbedBuilder()
    .setColor(0x4a95ff)
    .setTitle("🔔 ROB RUN server pings")
    .setDescription(`Want a ping when new **${kinds}** servers open? Tap the button. Tap it again to stop.`)
    .setFooter({ text: ROB_RUN_CREDIT });
  const row: Row = new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(notifyButton().setStyle(ButtonStyle.Success));
  const sent = await channel.send({ embeds: [embed], components: [row] }).catch(() => null);
  return sent ? null : "Discord refused the post. Check Spartacus can send messages and embeds there.";
}

// 🔔 Notify me: gives the ping role, or takes it away.
export async function handleServerPingButton(i: ButtonInteraction) {
  if (!i.guild) return;
  const p = await pingsOf(i.guild.id);
  const role = p.roleId ? await i.guild.roles.fetch(p.roleId).catch(() => null) : null;
  if (!role) return void (await i.reply({ content: "Staff haven't picked a ping role yet.", ephemeral: true }));
  const member = await i.guild.members.fetch(i.user.id).catch(() => null);
  if (!member) return void (await i.reply({ content: "Couldn't find you in this server. Try again.", ephemeral: true }));
  const has = member.roles.cache.has(role.id);
  const ok = await (has ? member.roles.remove(role, "ROB RUN pings: Notify me off") : member.roles.add(role, "ROB RUN pings: Notify me")).then(() => true).catch(() => false);
  if (!ok) return void (await i.reply({ content: "Spartacus couldn't change your role. Staff: give Spartacus Manage Roles and put its role above the ping role.", ephemeral: true }));
  await i.reply({ content: has ? "🔕 Pings off. You won't be notified about new servers." : "✅ You'll get a ping when new servers open. Tap again to stop.", ephemeral: true });
}

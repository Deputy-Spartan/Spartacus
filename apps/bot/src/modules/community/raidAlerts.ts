import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  ContainerBuilder,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  type BaseMessageOptions,
  type ButtonInteraction,
  type MessageActionRowComponentBuilder,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from "discord.js";
import type { RaidAlert, RaidAlertConfig } from "@prisma/client";
import { ALERT_PANEL_PARTS_MAX, RAID_ALERT_UNDO_SECONDS, alertAsksWhere, alertLocations, alertPanelGrouped, alertPanelParts, alertPanelPlan, alertRowsFromConfig, legacyAlertIndex, renderAlertEmbed, type AlertButtonRow } from "@spartacus/shared";
import { logError } from "@spartacus/db";
import { prisma } from "../../lib/prisma";
import { isSendableChannel } from "../../lib/channels";
import { isModuleEnabled } from "../../lib/moduleGate";
import { withLock } from "../../lib/lock";
import { buildSavedEmbedPayload, resolveSavedEmbed } from "../../lib/savedEmbedRender";

// Alert Buttons (was Raid Alerts): one panel with rows of buttons. Each row
// (Raid, Sale Run, ...) pings its own role in its own alerts channel. "Ask
// first" style is one button per row that asks which one, a question and a note.
//
// A server can have several panels. Button ids end with the panel id:
// raid:tap:<row>:<button>:<panel>, raid:ask:<row>:<panel>,
// raid:pick:<row>:<panel>, modal raidask:<row>:<button>:<panel>. Ids without
// a panel (older panels) mean the server's first panel, and ids from before
// rows (raid:tap:<n>, raid:ask, raid:pick, raidask:<n>) still work too.
// A button with several real places asks "Which one?" first:
// raid:loc:<row>:<button>:<place>:<panel>, and raid:where (modal raidwhere)
// to type a place that isn't on the list.

type Row = ActionRowBuilder<MessageActionRowComponentBuilder>;
type Press = ButtonInteraction | StringSelectMenuInteraction | ModalSubmitInteraction;

const GREY = 0x4e5058;
const STYLES: Record<string, ButtonStyle> = { red: ButtonStyle.Danger, green: ButtonStyle.Success, blue: ButtonStyle.Primary, grey: ButtonStyle.Secondary };
const HEX: Record<string, number> = { red: 0xda373c, green: 0x248046, blue: 0x5865f2, grey: GREY };

// Last alert time per panel + row + button, for the cooldown.
const lastAlert = new Map<string, number>();

// The panel by id, or the server's first panel for ids from older panels.
const config = (guildId: string, panelId?: string | null) =>
  panelId ? prisma.raidAlertConfig.findFirst({ where: { id: panelId, guildId } }) : prisma.raidAlertConfig.findFirst({ where: { guildId }, orderBy: { createdAt: "asc" } });
const rowsOf = (cfg: RaidAlertConfig | null) => alertRowsFromConfig(cfg as unknown as Record<string, unknown>);
const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const hex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? parseInt(c.slice(1), 16) : HEX.red);
const coolKey = (panelId: string, g: number, base: string) => `${panelId}:${g}:${base.toLowerCase()}`;
// The cooldown is per place: two different T1 Sale Centers can be called at once.
const spot = (base: string, location: string | null) => (location ? `${base}@${location}` : base);
const withEmoji = (b: ButtonBuilder, emoji: string) => (emoji ? b.setEmoji(emoji) : b);
// A form box that may not be there (the form was opened before a setting changed).
const optionalInput = (i: ModalSubmitInteraction, id: string) => {
  try {
    return i.fields.getTextInputValue(id).trim();
  } catch {
    return "";
  }
};

// "Where is it?" after tapping a button with several places: one button per
// place (up to 4 rows of 5), and "Somewhere else" when typing is allowed.
function whereReply(cfg: RaidAlertConfig, g: number, b: number, r: AlertButtonRow) {
  const places = alertLocations(r, b);
  const rows: Row[] = [];
  for (let n = 0; n < places.length; n += 5) {
    rows.push(
      new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
        places.slice(n, n + 5).map((p, k) => new ButtonBuilder().setCustomId(`raid:loc:${g}:${b}:${n + k}:${cfg.id}`).setLabel(p.slice(0, 80)).setEmoji("📍").setStyle(STYLES[r.color] ?? ButtonStyle.Danger)),
      ),
    );
  }
  if (r.askLocation) rows.push(new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId(`raid:where:${g}:${b}:${cfg.id}`).setLabel(places.length ? "Somewhere else" : "Type where").setEmoji("✏️").setStyle(ButtonStyle.Secondary)));
  const base = r.buttons[b];
  return { content: `${r.emoji} Which **${base}**?`.trim(), components: rows.slice(0, 5) };
}

// ---- The panel ----

// The 😴 Snooze pings button under the panel.
const snoozeRow = () => new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(new ButtonBuilder().setCustomId("raid:snooze").setLabel("Snooze pings").setEmoji("😴").setStyle(ButtonStyle.Secondary));

function panelRows(cfg: RaidAlertConfig): Row[] {
  return rowsOf(cfg).map((r, g) => {
    const row = new ActionRowBuilder<MessageActionRowComponentBuilder>();
    const style = STYLES[r.color] ?? ButtonStyle.Danger;
    if (cfg.style === "ask") row.addComponents(withEmoji(new ButtonBuilder().setCustomId(`raid:ask:${g}:${cfg.id}`).setLabel(r.name.slice(0, 80)).setStyle(style), r.emoji));
    else r.buttons.forEach((name, b) => row.addComponents(withEmoji(new ButtonBuilder().setCustomId(`raid:tap:${g}:${b}:${cfg.id}`).setLabel(name.slice(0, 80)).setStyle(style), r.emoji)));
    return row;
  });
}

// The grouped panel: every place is its own button under its heading, so one tap
// sends the alert. Uses Discord's newer layout (a box with text between rows).
// Button ids: raid:tap:<row>:<button>:<panel>:<place> ("-" = the button itself).
async function groupedPanel(guildId: string, cfg: RaidAlertConfig): Promise<BaseMessageOptions & { flags: number }> {
  const list = rowsOf(cfg);
  // The text on top: the panel's own, or the saved embed's title, text and color.
  let title = cfg.panelTitle;
  let text = cfg.panelText;
  let color = hex(cfg.embedColor);
  const saved = await resolveSavedEmbed(cfg.savedEmbedId);
  if (saved) {
    const first = (await buildSavedEmbedPayload(guildId, saved)).embeds?.[0];
    const e = first ? ("toJSON" in first ? first.toJSON() : first) : null;
    if (e) (title = e.title ?? ""), (text = e.description ?? ""), (color = e.color ?? color);
  }
  const box = new ContainerBuilder().setAccentColor(color).addTextDisplayComponents(new TextDisplayBuilder().setContent([title && `## ${title}`, text].filter(Boolean).join("\n").slice(0, 3900) || "​"));
  for (const s of alertPanelPlan(list)) {
    const r = list[s.g];
    const style = STYLES[r.color] ?? ButtonStyle.Danger;
    if (list.length > 1) {
      box.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Large));
      box.addTextDisplayComponents(new TextDisplayBuilder().setContent(`### ${[r.emoji, r.name].filter(Boolean).join(" ")}`));
    }
    for (const grp of s.groups) {
      if (grp.heading) {
        box.addSeparatorComponents(new SeparatorBuilder());
        box.addTextDisplayComponents(new TextDisplayBuilder().setContent(`**${[r.emoji, grp.heading].filter(Boolean).join(" ")}**${grp.places > 1 ? ` · ${grp.places} places` : ""}`));
      } else if (list.length === 1) box.addSeparatorComponents(new SeparatorBuilder());
      for (const line of grp.lines) {
        box.addActionRowComponents(
          new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
            line.map((x) =>
              x.other
                ? new ButtonBuilder().setCustomId(`raid:where:${s.g}:${x.b}:${cfg.id}`).setLabel("Other").setEmoji("✏️").setStyle(ButtonStyle.Secondary)
                : x.place === null && !grp.heading
                  ? withEmoji(new ButtonBuilder().setCustomId(`raid:tap:${s.g}:${x.b}:${cfg.id}`).setLabel(x.label.slice(0, 80)).setStyle(style), r.emoji)
                  : new ButtonBuilder().setCustomId(`raid:tap:${s.g}:${x.b}:${cfg.id}:${x.place ?? "-"}`).setLabel(x.label.slice(0, 80)).setEmoji(x.place === null ? r.emoji || "📍" : "📍").setStyle(style),
            ),
          ),
        );
      }
    }
  }
  // Room for one more row of buttons (a row and its button count as 2 of Discord's 40).
  if (cfg.snooze && alertPanelParts(list) + 2 <= ALERT_PANEL_PARTS_MAX) box.addActionRowComponents(snoozeRow());
  return { components: [box], flags: MessageFlags.IsComponentsV2, allowedMentions: { parse: [] } };
}

async function panelMessage(guildId: string, cfg: RaidAlertConfig): Promise<BaseMessageOptions> {
  if (cfg.style !== "ask" && alertPanelGrouped(rowsOf(cfg), "tap")) return groupedPanel(guildId, cfg);
  const rows = panelRows(cfg);
  // Discord allows 5 rows of buttons, so Snooze only fits with 4 rows or fewer.
  if (cfg.snooze && rows.length < 5) rows.push(snoozeRow());
  const saved = await resolveSavedEmbed(cfg.savedEmbedId);
  if (saved) {
    const payload = await buildSavedEmbedPayload(guildId, saved);
    const own = (payload.components ?? []).slice(0, 5 - rows.length);
    return { ...payload, components: [...own, ...rows] };
  }
  const embed = new EmbedBuilder().setColor(hex(cfg.embedColor)).setTitle(cfg.panelTitle).setDescription(cfg.panelText);
  // With more than one row, say what each row is for.
  const list = rowsOf(cfg);
  if (list.length > 1) embed.addFields(list.map((r) => ({ name: `${r.emoji} ${r.name}`.trim().slice(0, 256), value: r.roleId ? `Pings <@&${r.roleId}>` : "​", inline: true })));
  return { embeds: [embed], components: rows };
}

// Posts the panel, or updates the one already posted. Returns a problem to
// show on the dashboard, or null when it worked.
export async function syncRaidAlertPanel(client: Client, guildId: string, panelId: string, fresh = false): Promise<string | null> {
  const cfg = await config(guildId, panelId);
  if (!cfg) return "That panel was deleted.";
  if (!cfg?.panelChannelId) return "Pick the channel for the buttons first.";
  if (!(await isModuleEnabled(guildId, "RAID_ALERTS"))) return "Turn on Alert Buttons first.";
  const channel = await client.channels.fetch(cfg.panelChannelId).catch(() => null);
  if (!isSendableChannel(channel)) return "Spartacus can't post in that channel. Check it can see the channel and send messages there.";
  if (cfg.style !== "ask" && alertPanelGrouped(rowsOf(cfg), "tap") && alertPanelParts(rowsOf(cfg)) > ALERT_PANEL_PARTS_MAX) return "Too many place buttons for one panel. Remove some places, or move a row to a new panel.";
  const body = await panelMessage(guildId, cfg);
  const old = cfg.panelMessageId ? await channel.messages.fetch(cfg.panelMessageId).catch(() => null) : null;
  // A message can't switch between the classic look and the grouped one, so post a new one then.
  const sameKind = !!old && old.flags.has(MessageFlags.IsComponentsV2) === ("flags" in body);
  if (old && !fresh && sameKind && (await old.edit(body).catch(() => null))) return null;
  const sent = await channel.send(body).catch((err) => {
    logError("bot", err, guildId);
    return null;
  });
  if (!sent) return "Discord refused the panel. Check Spartacus can send messages and embeds there.";
  await prisma.raidAlertConfig.update({ where: { id: cfg.id }, data: { panelMessageId: sent.id } });
  await old?.delete().catch(() => null);
  return null;
}

// ---- An alert ----

type Extras = Awaited<ReturnType<typeof import("./robRun").heistAlertExtras>>;

// ROB RUN Intel: an alert for a heist also shows its gear. Edits after a tap must
// answer Discord within 3 seconds, so a slow lookup is skipped there.
async function alertBody(a: RaidAlert, r: AlertButtonRow, quick = false) {
  const look = import("./robRun").then((m) => m.heistAlertExtras(a.guildId, [a.location, a.base])).catch(() => null);
  const extras = quick ? await Promise.race([look, new Promise<null>((ok) => setTimeout(() => ok(null), 1200))]) : await look;
  return alertMessage(a, r, extras);
}

function alertMessage(a: RaidAlert, r: AlertButtonRow, extras: Extras = null) {
  const coming = ids(a.coming);
  const e = renderAlertEmbed(
    r,
    {
      button: a.base,
      location: a.location || a.base,
      answer: a.count || (r.question ? "Not said" : ""),
      reporter: `<@${a.reporterId}>`,
      coming: r.onMyWay ? (coming.length ? coming.map((id) => `<@${id}>`).join(" ") : "Nobody yet") : "",
      count: String(coming.length),
      note: a.note ?? "",
    },
    a.over,
  );
  const embed = new EmbedBuilder().setColor(hex(e.color));
  if (e.title) embed.setTitle(e.title);
  if (e.description) embed.setDescription(e.description);
  if (e.fields.length) embed.addFields(e.fields);
  if (e.footer) embed.setFooter({ text: e.footer });
  if (e.timestamp) embed.setTimestamp(a.createdAt);
  if (extras) embed.addFields(extras.fields.slice(0, Math.max(0, 25 - e.fields.length)));
  if (a.over) return { embeds: [embed], components: [] };
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>();
  if (r.onMyWay) row.addComponents(new ButtonBuilder().setCustomId(`raid:omw:${a.id}`).setLabel(`${r.joinLabel} (${coming.length})`.slice(0, 80)).setStyle(ButtonStyle.Primary));
  row.addComponents(new ButtonBuilder().setCustomId(`raid:over:${a.id}`).setLabel(r.doneLabel.slice(0, 80)).setEmoji("✅").setStyle(ButtonStyle.Success));
  return { embeds: [embed], components: extras ? [row, extras.row] : [row] };
}

function canPress(i: Press, cfg: RaidAlertConfig): boolean {
  if (!cfg.pressRoleId) return true;
  const roles = i.member?.roles;
  if (!roles) return false;
  return Array.isArray(roles) ? roles.includes(cfg.pressRoleId) : roles.cache.has(cfg.pressRoleId);
}

// Sends the alert. Returns the alert, or a problem to tell the member.
async function sendAlert(i: Press, cfg: RaidAlertConfig, g: number, r: AlertButtonRow, base: string, location: string | null, count: string | null, note: string | null): Promise<RaidAlert | string> {
  if (!r.alertChannelId || !r.roleId) return `⚠️ ${r.name} isn't set up yet. Ask staff to pick its alerts channel and role.`;
  const key = coolKey(cfg.id, g, spot(base, location));
  const wait = r.cooldownSeconds * 1000 - (Date.now() - (lastAlert.get(key) ?? 0));
  if (r.cooldownSeconds && wait > 0) return `⏳ **${location || base}** was just alerted. You can press again in ${Math.ceil(wait / 1000)}s.`;
  const channel = await i.client.channels.fetch(r.alertChannelId).catch(() => null);
  if (!isSendableChannel(channel)) return "⚠️ Spartacus can't post in the alerts channel. Ask staff to check its permissions.";
  lastAlert.set(key, Date.now());
  const alert = await prisma.raidAlert.create({ data: { guildId: cfg.guildId, panelId: cfg.id, groupIndex: g, base, location, count, note, reporterId: i.user.id, channelId: channel.id } });
  const ping = r.embed.ping ? { content: `<@&${r.roleId}>`, allowedMentions: { roles: [r.roleId] } } : { allowedMentions: { parse: [] } };
  const sent = await channel
    .send({ ...ping, ...(await alertBody(alert, r)) })
    .catch((err) => {
      logError("bot", err, cfg.guildId);
      return null;
    });
  if (!sent) {
    lastAlert.delete(key);
    await prisma.raidAlert.delete({ where: { id: alert.id } }).catch(() => null);
    return "⚠️ Discord refused the alert. Ask staff to check Spartacus can post and mention roles in the alerts channel.";
  }
  return prisma.raidAlert.update({ where: { id: alert.id }, data: { messageId: sent.id } });
}

function sentReply(r: AlertButtonRow, a: RaidAlert, askAnswer: boolean) {
  const ask = askAnswer && r.answers.length > 0;
  const row = new ActionRowBuilder<MessageActionRowComponentBuilder>();
  if (ask) r.answers.forEach((v, n) => row.addComponents(new ButtonBuilder().setCustomId(`raid:ans:${a.id}:${n}`).setLabel(v.slice(0, 80)).setStyle(a.count === v ? ButtonStyle.Primary : ButtonStyle.Secondary)));
  if (r.undo) row.addComponents(new ButtonBuilder().setCustomId(`raid:undo:${a.id}`).setLabel("Undo").setEmoji("↩️").setStyle(ButtonStyle.Secondary));
  const lines = [`✅ Sent! <@&${r.roleId}> pinged in <#${r.alertChannelId}>.`];
  if (ask) lines.push(a.count ? `👍 ${r.question || "Answer"}: **${a.count}**` : `${r.question || "Anything to add"}?`);
  return { content: lines.join("\n"), components: row.components.length ? [row] : [] };
}

async function refreshAlert(client: Client, a: RaidAlert, r: AlertButtonRow) {
  if (!a.messageId) return;
  const channel = await client.channels.fetch(a.channelId).catch(() => null);
  if (!isSendableChannel(channel)) return;
  const msg = await channel.messages.fetch(a.messageId).catch(() => null);
  if (msg) await msg.edit(await alertBody(a, r)).catch(() => null);
}

// ---- Clicks ----

export async function handleRaidAlert(i: Press) {
  const guildId = i.guildId!;
  if (i.isButton() && (i.customId === "raid:snooze" || i.customId.startsWith("raid:snz:"))) {
    const { handleSnoozeButton } = await import("./alertSnooze");
    return handleSnoozeButton(i);
  }
  const parts = i.customId.split(":");
  const [, action, id, value] = parts;
  const gone = "That button was removed. The panel will update soon.";

  // Ask first: the form came back. raidask:<row>:<button>[:<panel>[:<place>]], or raidask:<n> from old panels.
  if (i.isModalSubmit() && i.customId.startsWith("raidask:")) {
    const cfg = await config(guildId, parts[3]);
    if (!cfg) return void (await i.reply({ content: "⚠️ Alert Buttons isn't set up.", ephemeral: true }));
    const [g, b] = parts.length > 2 ? [Number(parts[1]), Number(parts[2])] : legacyAlertIndex(Number(parts[1]));
    const r = rowsOf(cfg)[g];
    const base = r?.buttons[b];
    if (!r || !base) return void (await i.reply({ content: gone, ephemeral: true }));
    await i.deferReply({ ephemeral: true });
    const count = r.question ? i.fields.getTextInputValue("count").trim().slice(0, 40) || null : null;
    const note = i.fields.getTextInputValue("note").trim().slice(0, 500) || null;
    const typed = r.askLocation ? optionalInput(i, "where").slice(0, 100) : "";
    const places = alertLocations(r, b);
    const place = typed || (parts[4] ? places[Number(parts[4])] : places[0]) || null;
    const res = await sendAlert(i, cfg, g, r, base, place, count, note);
    if (typeof res === "string") return void (await i.editReply(res));
    await i.editReply(sentReply(r, res, false));
    return;
  }

  // "Somewhere else": the typed place came back. raidwhere:<row>:<button>:<panel>
  if (i.isModalSubmit() && i.customId.startsWith("raidwhere:")) {
    const cfg = await config(guildId, parts[3]);
    if (!cfg) return void (await i.reply({ content: "⚠️ Alert Buttons isn't set up.", ephemeral: true }));
    if (!canPress(i, cfg)) return void (await i.reply({ content: `🔒 Only <@&${cfg.pressRoleId}> can use these buttons.`, ephemeral: true, allowedMentions: { parse: [] } }));
    const [g, b] = [Number(parts[1]), Number(parts[2])];
    const r = rowsOf(cfg)[g];
    const base = r?.buttons[b];
    if (!r || !base) return void (await i.reply({ content: gone, ephemeral: true }));
    const place = i.fields.getTextInputValue("where").trim().slice(0, 100) || null;
    // From the "Which one?" reply, replace it; from the panel itself, answer privately.
    if (i.isFromMessage() && i.message.flags.has(MessageFlags.Ephemeral)) await i.deferUpdate();
    else await i.deferReply({ ephemeral: true });
    const res = await sendAlert(i, cfg, g, r, base, place, null, null);
    if (typeof res === "string") return void (await i.editReply({ content: res, components: [] }));
    await i.editReply(sentReply(r, res, true));
    return;
  }

  if (action === "tap" || action === "ask" || action === "pick" || action === "loc" || action === "where") {
    // The panel id is last: raid:tap:<row>:<button>:<panel>, raid:ask|pick:<row>:<panel>,
    // raid:loc:<row>:<button>:<place>:<panel>, raid:where:<row>:<button>:<panel>.
    const cfg = await config(guildId, action === "loc" ? parts[5] : action === "tap" || action === "where" ? parts[4] : parts[3]);
    if (!cfg) return void (await i.reply({ content: "⚠️ Alert Buttons isn't set up.", ephemeral: true }));
    if (!canPress(i, cfg)) return void (await i.reply({ content: `🔒 Only <@&${cfg.pressRoleId}> can use these buttons.`, ephemeral: true, allowedMentions: { parse: [] } }));
    const rows = rowsOf(cfg);

    if (action === "ask" && i.isButton()) {
      const g = Number(id ?? 0);
      const r = rows[g];
      if (!r) return void (await i.reply({ content: gone, ephemeral: true }));
      const menu = new StringSelectMenuBuilder()
        .setCustomId(`raid:pick:${g}:${cfg.id}`)
        .setPlaceholder(`Which one? (${r.name})`.slice(0, 150))
        // A button with several places gets one choice per place ("T1 Sale Center · Fairfield").
        .addOptions(
          r.buttons
            .flatMap((b, n) => {
              const places = alertLocations(r, n);
              return places.length > 1 ? places.map((p, k) => ({ label: `${b} · ${p}`.slice(0, 100), value: `${n}:${k}` })) : [{ label: b.slice(0, 100), value: String(n) }];
            })
            .slice(0, 25)
            .map((o) => ({ ...o, ...(r.emoji ? { emoji: r.emoji } : {}) })),
        );
      await i.reply({ content: `${r.emoji} ${r.name}: which one?`.trim(), components: [new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(menu)], ephemeral: true });
      return;
    }

    if (action === "pick" && i.isStringSelectMenu()) {
      // raid:pick:<row> picks a button in that row; old panels sent raid:pick with a straight-through number.
      // The choice is "<button>" or "<button>:<place>".
      const [pickB, pickPlace = ""] = (i.values[0] ?? "").split(":");
      const [g, b] = id !== undefined ? [Number(id), Number(pickB)] : legacyAlertIndex(Number(pickB));
      const r = rows[g];
      if (!r?.buttons[b]) return void (await i.reply({ content: gone, ephemeral: true }));
      const placeName = pickPlace ? alertLocations(r, b)[Number(pickPlace)] : undefined;
      const inputs = [];
      if (r.askLocation) {
        const w = new TextInputBuilder().setCustomId("where").setLabel(pickPlace ? "Somewhere else? (blank = what you picked)" : "Where is it?").setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(100);
        const places = alertLocations(r, b);
        if (places.length) w.setPlaceholder(places.join(", ").slice(0, 100));
        inputs.push(new ActionRowBuilder<TextInputBuilder>().addComponents(w));
      }
      if (r.question) {
        const q = new TextInputBuilder().setCustomId("count").setLabel(r.question.slice(0, 45)).setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(40);
        if (r.answers.length) q.setPlaceholder(r.answers.join(", ").slice(0, 100));
        inputs.push(new ActionRowBuilder<TextInputBuilder>().addComponents(q));
      }
      inputs.push(new ActionRowBuilder<TextInputBuilder>().addComponents(new TextInputBuilder().setCustomId("note").setLabel("Anything else?").setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(500)));
      const modal = new ModalBuilder()
        .setCustomId(`raidask:${g}:${b}:${cfg.id}:${pickPlace}`)
        .setTitle(`${r.emoji} ${placeName ? `${r.buttons[b]} · ${placeName}` : r.buttons[b]}`.trim().slice(0, 45))
        .addComponents(...inputs);
      await i.showModal(modal);
      return;
    }

    if (action === "tap") {
      const [g, b] = value !== undefined ? [Number(id), Number(value)] : legacyAlertIndex(Number(id));
      const r = rows[g];
      const base = r?.buttons[b];
      if (!r || !base) return void (await i.reply({ content: gone, ephemeral: true }));
      // Grouped panels say which place: raid:tap:<row>:<button>:<panel>:<place>, "-" = the button itself.
      const placeId = parts[5];
      const places = alertLocations(r, b);
      const place = placeId !== undefined && placeId !== "-" ? places[Number(placeId)] : places[0];
      if (placeId !== undefined && placeId !== "-" && !place) return void (await i.reply({ content: "That place was changed. The panel will update soon.", ephemeral: true }));
      // Panels posted before the grouped layout: ask which place first.
      if (placeId === undefined && value !== undefined && alertAsksWhere(r, b)) return void (await i.reply({ ...whereReply(cfg, g, b, r), ephemeral: true }));
      await i.deferReply({ ephemeral: true });
      const res = await sendAlert(i, cfg, g, r, base, place ?? null, null, null);
      if (typeof res === "string") return void (await i.editReply(res));
      await i.editReply(sentReply(r, res, true));
      return;
    }

    // A place was picked from "Which one?": send the alert there.
    if (action === "loc" && i.isButton()) {
      const [g, b, n] = [Number(id), Number(value), Number(parts[4])];
      const r = rows[g];
      const base = r?.buttons[b];
      const place = r ? alertLocations(r, b)[n] : undefined;
      if (!r || !base || !place) return void (await i.reply({ content: "That place was changed. Tap the panel button again.", ephemeral: true }));
      await i.deferUpdate();
      const res = await sendAlert(i, cfg, g, r, base, place, null, null);
      if (typeof res === "string") return void (await i.editReply({ content: res, components: [] }));
      await i.editReply(sentReply(r, res, true));
      return;
    }

    // "Somewhere else": a short form to type the place.
    if (action === "where" && i.isButton()) {
      const [g, b] = [Number(id), Number(value)];
      const r = rows[g];
      if (!r?.buttons[b]) return void (await i.reply({ content: gone, ephemeral: true }));
      const w = new TextInputBuilder().setCustomId("where").setLabel("Where is it?").setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(100);
      const places = alertLocations(r, b);
      if (places.length) w.setPlaceholder(`Not ${places.join(", ")}`.slice(0, 100));
      await i.showModal(new ModalBuilder().setCustomId(`raidwhere:${g}:${b}:${cfg.id}`).setTitle(`${r.emoji} ${r.buttons[b]}`.trim().slice(0, 45)).addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(w)));
      return;
    }
    return;
  }

  if (!i.isButton() || !id) return;

  await withLock(`raid:${id}`, async () => {
    const a = await prisma.raidAlert.findUnique({ where: { id } });
    if (!a || a.guildId !== guildId) return void (await i.reply({ content: "That alert is already gone.", ephemeral: true }));
    const r = rowsOf(await config(guildId, a.panelId))[a.groupIndex] ?? rowsOf(null)[0];

    // Quick answer after a tap. "cnt" holds the text itself (old replies), "ans" its number.
    if (action === "cnt" || action === "ans") {
      if (a.reporterId !== i.user.id) return void (await i.reply({ content: "Only the person who sent the alert can change it.", ephemeral: true }));
      const picked = action === "ans" ? (r.answers[Number(value)] ?? null) : value || null;
      const updated = await prisma.raidAlert.update({ where: { id }, data: { count: picked } });
      await i.update(sentReply(r, updated, true));
      await refreshAlert(i.client, updated, r);
      return;
    }

    if (action === "undo") {
      if (a.reporterId !== i.user.id) return void (await i.reply({ content: "Only the person who sent the alert can undo it.", ephemeral: true }));
      if (Date.now() - a.createdAt.getTime() > RAID_ALERT_UNDO_SECONDS * 1000) {
        await i.update({ content: `⏱️ Too late to undo. Tap ✅ ${r.doneLabel} on the alert instead.`, components: [] });
        return;
      }
      if (a.messageId) {
        const channel = await i.client.channels.fetch(a.channelId).catch(() => null);
        if (isSendableChannel(channel)) await channel.messages.delete(a.messageId).catch(() => null);
      }
      await prisma.raidAlert.delete({ where: { id } });
      if (a.panelId) lastAlert.delete(coolKey(a.panelId, a.groupIndex, spot(a.base, a.location)));
      await i.update({ content: "↩️ Alert taken back.", components: [] });
      return;
    }

    if (action === "omw") {
      if (a.over) return void (await i.deferUpdate());
      const coming = ids(a.coming);
      const next = coming.includes(i.user.id) ? coming.filter((x) => x !== i.user.id) : [...coming, i.user.id];
      const updated = await prisma.raidAlert.update({ where: { id }, data: { coming: next } });
      await i.update(await alertBody(updated, r, true));
      return;
    }

    if (action === "over") {
      const updated = await prisma.raidAlert.update({ where: { id }, data: { over: true } });
      await i.update(await alertBody(updated, r, true));
    }
  });
}

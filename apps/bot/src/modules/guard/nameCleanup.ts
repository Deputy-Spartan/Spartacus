import { EmbedBuilder, PermissionFlagsBits, type Guild, type GuildMember, type PartialGuildMember, type PartialUser, type User } from "discord.js";
import type { ServerGuardConfig } from "@spartacus/db";
import { guardConfig, sendStaffAlert } from "./config";

// Name cleanup: names that start with "!" or symbols to jump to the top of
// the member list lose them, fancy unreadable letters become normal ones,
// and names with a blocked word are replaced. Names it can't fix (blank,
// or the member ranks above Spartacus) are sent to staff instead.

const SMALL_CAPS: Record<string, string> = {
  ᴀ: "a", ʙ: "b", ᴄ: "c", ᴅ: "d", ᴇ: "e", ꜰ: "f", ɢ: "g", ʜ: "h", ɪ: "i", ᴊ: "j", ᴋ: "k", ʟ: "l", ᴍ: "m",
  ɴ: "n", ᴏ: "o", ᴘ: "p", ǫ: "q", ʀ: "r", ꜱ: "s", ᴛ: "t", ᴜ: "u", ᴠ: "v", ᴡ: "w", ʏ: "y", ᴢ: "z",
};

export interface NameRules {
  symbols: boolean;
  fancy: boolean;
  blocked: string[];
}

export interface CleanResult {
  name: string;
  reason: string | null; // why it changed, null = left alone
  unreadable: boolean; // nothing readable left: staff should look
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export function cleanName(raw: string, rules: NameRules, userId: string): CleanResult {
  let name = raw;
  const reasons: string[] = [];
  if (rules.fancy) {
    const before = name;
    name = name
      .normalize("NFKC")
      .replace(/[ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡʏᴢ]/g, (ch) => SMALL_CAPS[ch] ?? ch)
      .normalize("NFD")
      .replace(/[̀-ͯ҉]{2,}/g, "") // stacked "glitch" marks
      .normalize("NFC");
    if (name !== before) reasons.push("fancy letters made readable");
  }
  if (rules.symbols) {
    const before = name;
    // Punctuation sorts above letters in the member list; emoji don't, so they stay.
    name = name.replace(/^[\s!-\/:-@\[-`{-~¡-¿]+/u, "").trim();
    if (name !== before.trim()) reasons.push(`removed "${before.slice(0, before.length - name.length).trim() || "symbols"}" used to jump the list`);
  }
  const flat = squash(name.normalize("NFKD"));
  const hit = rules.blocked.map((w) => squash(w)).find((w) => w.length >= 3 && flat.includes(w));
  if (hit) return { name: `Member ${userId.slice(-4)}`, reason: "name had a blocked word", unreadable: false };
  const readable = (name.match(/[\p{L}\p{N}]/gu) ?? []).length >= 2;
  if (!readable) return { name: raw, reason: null, unreadable: true };
  name = name.slice(0, 32);
  return { name, reason: name !== raw ? reasons.join(", ") || "tidied" : null, unreadable: false };
}

const rulesOf = (c: ServerGuardConfig): NameRules => ({ symbols: c.nameFixSymbols, fancy: c.nameFixFancy, blocked: c.nameBlockedWords });

// Names we just set, so our own change doesn't get checked again.
const justSet = new Map<string, number>();

type Outcome = "fixed" | "staff" | "ok";

export async function checkMemberName(member: GuildMember, config: ServerGuardConfig, alert = true): Promise<Outcome> {
  if (member.user.bot || member.id === member.guild.ownerId) return "ok";
  const key = `${member.guild.id}:${member.id}`;
  if ((justSet.get(key) ?? 0) > Date.now()) return "ok";
  const shown = member.displayName;
  const r = cleanName(shown, rulesOf(config), member.id);
  if (!r.reason && !r.unreadable) return "ok";
  const me = member.guild.members.me;
  const canFix = !!me?.permissions.has(PermissionFlagsBits.ManageNicknames) && member.manageable;
  if (r.unreadable || !canFix) {
    if (alert) {
      await sendStaffAlert(member.client, config, {
        embeds: [
          new EmbedBuilder()
            .setColor(0xf0b232)
            .setTitle("🏷️ Name needs a look")
            .setDescription(
              `<@${member.id}>'s name **${shown || "(blank)"}** ${r.unreadable ? "has nothing readable in it" : `should be changed (${r.reason})`}, but Spartacus ${r.unreadable ? "can't pick a name for them" : "can't change it: their role is above Spartacus's"}.`,
            ),
        ],
      });
    }
    return "staff";
  }
  justSet.set(key, Date.now() + 10_000);
  if (justSet.size > 2000) justSet.clear();
  const ok = await member.setNickname(r.name, `Name cleanup: ${r.reason}`).catch(() => null);
  return ok ? "fixed" : "staff";
}

export async function onMemberNameJoin(member: GuildMember) {
  const config = await guardConfig(member.guild.id);
  if (config?.nameCleanup) await checkMemberName(member, config);
}

export async function onMemberNameUpdate(oldMember: GuildMember | PartialGuildMember, member: GuildMember) {
  if (!oldMember.partial && oldMember.displayName === member.displayName) return;
  const config = await guardConfig(member.guild.id);
  if (config?.nameCleanup) await checkMemberName(member, config);
}

export async function onUserNameUpdate(oldUser: User | PartialUser, user: User) {
  if (!oldUser.partial && oldUser.globalName === user.globalName && oldUser.username === user.username) return;
  for (const guild of user.client.guilds.cache.values()) {
    const member = guild.members.cache.get(user.id);
    if (!member || member.nickname) continue; // a nickname hides the new name
    const config = await guardConfig(guild.id);
    if (config?.nameCleanup) await checkMemberName(member, config);
  }
}

// The dashboard's "Run cleanup now": every member, once.
export async function runNameCleanup(guild: Guild): Promise<{ fixed: number; staff: number; checked: number }> {
  const config = await guardConfig(guild.id);
  if (!config) return { fixed: 0, staff: 0, checked: 0 };
  const members = await guild.members.fetch().catch(() => null);
  let fixed = 0;
  let staff = 0;
  const needLook: string[] = [];
  for (const m of members?.values() ?? []) {
    const r = await checkMemberName(m, config, false);
    if (r === "fixed") fixed++;
    if (r === "staff") {
      staff++;
      needLook.push(`<@${m.id}>`);
    }
  }
  if (needLook.length) {
    await sendStaffAlert(guild.client, config, {
      embeds: [new EmbedBuilder().setColor(0xf0b232).setTitle("🏷️ Names Spartacus couldn't fix").setDescription(`${needLook.slice(0, 60).join(", ")}${needLook.length > 60 ? ` and ${needLook.length - 60} more` : ""}\n\nBlank names, or members ranked above Spartacus.`)],
    });
  }
  return { fixed, staff, checked: members?.size ?? 0 };
}

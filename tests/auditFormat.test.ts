import { test } from "node:test";
import assert from "node:assert/strict";
import { PermissionFlagsBits } from "discord.js";
import { describeChanges, overwriteDiff, permDiff, permName } from "../apps/bot/src/lib/auditFormat";

const bits = (...flags: bigint[]) => flags.reduce((a, b) => a | b, 0n).toString();

test("permission names read like words", () => {
  assert.equal(permName("ManageRoles"), "Manage Roles");
  assert.equal(permName("MentionEveryone"), "Mention Everyone");
});

test("role permissions: lists what was turned on and off", () => {
  const d = permDiff(bits(PermissionFlagsBits.SendMessages, PermissionFlagsBits.MentionEveryone), bits(PermissionFlagsBits.SendMessages, PermissionFlagsBits.BanMembers));
  assert.deepEqual(d.on, ["Ban Members"]);
  assert.deepEqual(d.off, ["Mention Everyone"]);
});

test("channel permission rules: allowed, denied and back to default", () => {
  const d = overwriteDiff(bits(PermissionFlagsBits.ViewChannel), "0", bits(PermissionFlagsBits.ManageMessages), bits(PermissionFlagsBits.SendMessages));
  assert.deepEqual(d.allowed, ["Manage Messages"]);
  assert.deepEqual(d.denied, ["Send Messages"]);
  assert.deepEqual(d.reset, ["View Channel"]);
});

test("settings show old → new in plain words", () => {
  const lines = describeChanges([
    { key: "name", old: "Moderator", new: "Head Moderator" },
    { key: "color", old: 0x3b82f6, new: 0x1d4ed8 },
    { key: "hoist", old: false, new: true },
    { key: "rate_limit_per_user", old: 0, new: 30 },
    { key: "afk_channel_id", old: null, new: "123" },
  ]);
  assert.deepEqual(lines, [
    "**Name:** Moderator → Head Moderator",
    "**Color:** #3b82f6 → #1d4ed8",
    "**Shown separately in member list:** off → on",
    "**Slowmode:** off → 30s",
    "**AFK channel:** none → <#123>",
  ]);
});

test("member roles: given and taken", () => {
  const lines = describeChanges([
    { key: "$add", new: [{ id: "1", name: "SOUL" }] },
    { key: "$remove", new: [{ id: "2", name: "Recruit" }] },
  ]);
  assert.deepEqual(lines, ["**Given:** + <@&1>", "**Taken:** - <@&2>"]);
});

test("a deleted role lists the permissions it had", () => {
  const lines = describeChanges([{ key: "name", old: "Ark Raiders" }, { key: "permissions", old: bits(PermissionFlagsBits.Connect) }], { deleted: true });
  assert.deepEqual(lines, ["**Name:** Ark Raiders", "**Permissions it had:** Connect"]);
});

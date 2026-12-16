import { test } from "node:test";
import assert from "node:assert/strict";
import { OverwriteType, PermissionFlagsBits as F } from "discord.js";
import { LOCK_BITS, planLock, planUnlock } from "../apps/bot/src/modules/security/lockdown";
import { nameKey, namesFromLogs, namesLookAlike } from "../apps/bot/src/modules/moderation/memberFile";

const EVERYONE = "1";
const STAFF = "2";
const MEMBER_ROLE = "3";

test("lockdown denies @everyone, strips role allows, and lets staff talk", () => {
  const before = [
    { id: EVERYONE, type: OverwriteType.Role, allow: 0n, deny: F.ViewChannel },
    { id: MEMBER_ROLE, type: OverwriteType.Role, allow: F.ViewChannel | F.SendMessages, deny: 0n },
  ];
  const { next } = planLock(before, EVERYONE, new Set([STAFF]));
  const get = (id: string) => next.find((r) => r.id === id)!;
  assert.equal(get(EVERYONE).deny & LOCK_BITS, LOCK_BITS);
  assert.ok(get(EVERYONE).deny & F.ViewChannel, "other rules are kept");
  assert.equal(get(MEMBER_ROLE).allow & F.SendMessages, 0n);
  assert.ok(get(MEMBER_ROLE).allow & F.ViewChannel);
  assert.ok(get(STAFF).allow & F.SendMessages);
});

test("unlock puts every rule back exactly, and removes rules the lock added", () => {
  const before = [
    { id: EVERYONE, type: OverwriteType.Role, allow: F.AddReactions, deny: F.CreatePublicThreads },
    { id: MEMBER_ROLE, type: OverwriteType.Role, allow: F.SendMessages, deny: 0n },
  ];
  const { next, saved } = planLock(before, EVERYONE, new Set([STAFF]));
  // Someone changes an unrelated permission while locked: that change stays.
  next.find((r) => r.id === MEMBER_ROLE)!.allow |= F.AttachFiles;
  const after = planUnlock(next, saved);
  const get = (id: string) => after.find((r) => r.id === id);
  assert.equal(get(EVERYONE)!.allow, F.AddReactions);
  assert.equal(get(EVERYONE)!.deny, F.CreatePublicThreads);
  assert.equal(get(MEMBER_ROLE)!.allow, F.SendMessages | F.AttachFiles);
  assert.equal(get(STAFF), undefined, "the staff rule the lock added is gone");
});

test("unlock keeps a staff rule that was there before", () => {
  const before = [{ id: STAFF, type: OverwriteType.Role, allow: F.ManageMessages, deny: F.SendMessages }];
  const { next, saved } = planLock(before, EVERYONE, new Set([STAFF]));
  const after = planUnlock(next, saved);
  const staff = after.find((r) => r.id === STAFF)!;
  assert.equal(staff.allow, F.ManageMessages);
  assert.equal(staff.deny, F.SendMessages);
  assert.equal(after.find((r) => r.id === EVERYONE), undefined);
});

test("alt names match through numbers and symbols", () => {
  assert.equal(nameKey("xX_Sn1per_99Xx"), "sniper");
  assert.ok(namesLookAlike("RookieSniper", "rookie_sniper2"));
  assert.ok(namesLookAlike("Shadowblade", "shadowblade_alt"));
  assert.ok(namesLookAlike("ghostrider", "ghostrlder"));
  assert.ok(!namesLookAlike("Ace", "Ace2"), "too short to judge");
  assert.ok(!namesLookAlike("Nova", "Kilo"));
});

test("past names come out of name-change logs", () => {
  const names = namesFromLogs([
    "**Nickname changed:** <@1>\nBy <@2>\n\n**Nickname:** snipez99 → RookieSniper",
    "👤 **Profile updated:** <@1>\n**Username:** `old_tag` → newtag\n**Display name:** none → Rookie",
  ]);
  assert.deepEqual(names, ["snipez99", "RookieSniper", "old_tag", "newtag", "Rookie"]);
});

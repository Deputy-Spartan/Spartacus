// Setup problems: failed Discord actions turned into plain words with a fix,
// and what a switched-on tool still needs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTool, describeAction, describeSetupProblem, toolNeeds } from "@spartacus/shared";

const names = { channel: (id: string) => (id === "111111111111111111" ? "#lfg" : null), role: (id: string) => (id === "222222222222222222" ? "@Raider" : null) };

test("a failed post says where, and what to fix", () => {
  const p = describeSetupProblem(50013, "POST", "/channels/111111111111111111/messages", "Missing Permissions", names);
  assert.equal(p?.message, "Couldn't post in #lfg: Spartacus is missing a permission.");
  assert.match(p!.fix, /Send Messages/);
});

test("giving a role names the role and explains role order", () => {
  const p = describeSetupProblem(50013, "PUT", "/guilds/333333333333333333/members/444444444444444444/roles/222222222222222222", "Missing Permissions", names);
  assert.equal(p?.message, "Couldn't give the @Raider role to a member: Spartacus is missing a permission.");
  assert.match(p!.fix, /drag/);
});

test("deleted channels and roles, and Discord limits, are setup problems", () => {
  assert.match(describeSetupProblem(10003, "POST", "/channels/999999999999999999/messages", "Unknown Channel", names)!.message, /that channel was deleted/);
  assert.match(describeSetupProblem(10011, "DELETE", "/guilds/1/members/2/roles/3", "Unknown Role", names)!.message, /that role was deleted/);
  assert.match(describeSetupProblem(30005, "POST", "/guilds/333333333333333333/roles", "Maximum number of guild roles reached (250)", names)!.fix, /250/);
});

test("things that aren't setup problems aren't logged as one", () => {
  assert.equal(describeSetupProblem(50007, "POST", "/channels/1/messages", "Cannot send messages to this user", names), null);
  assert.equal(describeSetupProblem(10008, "DELETE", "/channels/1/messages/2", "Unknown Message", names), null);
});

test("an unknown route still reads sensibly", () => {
  assert.match(describeAction("GET", "/guilds/333333333333333333/widget", names), /^do something it needed \(GET \/guilds\/:id\/widget\)$/);
});

test("a tool that's off never needs anything", () => {
  assert.deepEqual(toolNeeds("inVoiceRole", cleanTool("inVoiceRole", { enabled: false })), []);
});

test("a switched-on tool lists what it's missing", () => {
  assert.deepEqual(toolNeeds("inVoiceRole", cleanTool("inVoiceRole", { enabled: true })), ["Pick the role to give"]);
  assert.deepEqual(toolNeeds("cmdApprovals", cleanTool("cmdApprovals", { enabled: true })), ["Pick which commands need a second approval", "Pick the channel approval requests post in"]);
  assert.deepEqual(toolNeeds("inVoiceRole", cleanTool("inVoiceRole", { enabled: true, roleId: "222222222222222222" })), []);
});

test("AFK auto-move only needs a channel when the server has no AFK channel", () => {
  const v = cleanTool("afkMove", { enabled: true });
  assert.deepEqual(toolNeeds("afkMove", v, { afkChannelId: null }).length, 1);
  assert.deepEqual(toolNeeds("afkMove", v, { afkChannelId: "555555555555555555" }), []);
  assert.deepEqual(toolNeeds("afkMove", v), [], "unknown server: don't guess");
});

test("ping requests need an approval channel only when a role needs approval", () => {
  const roles = [{ roleId: "222222222222222222", cooldownMinutes: 30, needsApproval: true }];
  assert.deepEqual(toolNeeds("pingRequests", cleanTool("pingRequests", { enabled: true, roles })), ["Pick the channel ping requests go to for approval"]);
  assert.deepEqual(toolNeeds("pingRequests", cleanTool("pingRequests", { enabled: true, roles: [{ ...roles[0], needsApproval: false }] })), []);
});

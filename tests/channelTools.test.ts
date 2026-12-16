import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTool, fillTemplate, linkedChanges, missingFor, parseHexColor, pickOneRemovals, inWindow, localClock, parseWhen, tagsFor, templateBlanks, threadNameFrom, titleSimilarity, voteKickPasses } from "@spartacus/shared";
import { planLayout } from "../apps/bot/src/modules/tools/channelTools";

const ALL = [0, 1, 2, 3, 4, 5, 6];

test("slow mode window: same-day hours", () => {
  assert.equal(inWindow({ day: 2, minutes: 20 * 60 }, "20:00", "23:00", ALL), true);
  assert.equal(inWindow({ day: 2, minutes: 23 * 60 }, "20:00", "23:00", ALL), false);
  assert.equal(inWindow({ day: 2, minutes: 19 * 60 + 59 }, "20:00", "23:00", ALL), false);
  assert.equal(inWindow({ day: 5, minutes: 21 * 60 }, "20:00", "23:00", [5]), true);
  assert.equal(inWindow({ day: 4, minutes: 21 * 60 }, "20:00", "23:00", [5]), false);
});

test("slow mode window: past midnight counts for the day it started", () => {
  assert.equal(inWindow({ day: 5, minutes: 23 * 60 }, "22:00", "02:00", [5]), true);
  assert.equal(inWindow({ day: 6, minutes: 60 }, "22:00", "02:00", [5]), true);
  assert.equal(inWindow({ day: 6, minutes: 3 * 60 }, "22:00", "02:00", [5]), false);
  assert.equal(inWindow({ day: 0, minutes: 60 }, "22:00", "02:00", [5]), false);
  assert.equal(inWindow({ day: 1, minutes: 60 }, "22:00", "22:00", ALL), false);
});

test("server clock reads the local day and time", () => {
  const c = localClock(new Date("2026-12-18T01:30:00Z"), "America/New_York"); // Thu 8:30 PM in New York
  assert.deepEqual(c, { day: 4, minutes: 20 * 60 + 30, date: "2026-12-17" });
  assert.equal(localClock(new Date("2026-12-18T01:30:00Z"), "Not/AZone").minutes, 90);
});

test("tool settings are cleaned", () => {
  const v = cleanTool("peakSlowmode", { enabled: true, rules: [{ channelId: "123456789012345678", start: "25:00", seconds: 999999, days: [9, 1] }, { channelId: "nope" }] });
  assert.deepEqual(v, { enabled: true, rules: [{ channelId: "123456789012345678", start: "20:00", end: "23:00", seconds: 21600, days: [1] }] });
  assert.deepEqual(cleanTool("autoArchive", null), { enabled: false, days: 30, categoryId: null, skipIds: [] });
  assert.equal(cleanTool("serverClock", { timeZone: "Mars/Base" }).timeZone, "America/New_York");
  assert.equal(cleanTool("rotatingTopics", { rules: [{ channelId: "123456789012345678", topics: ["  ", ""] }] }).rules.length, 0);
});

test("thread names come from the first words", () => {
  assert.equal(threadNameFrom("Insane 1v3 clutch <@123> https://clips.example/x", "x"), "Insane 1v3 clutch");
  assert.equal(threadNameFrom("<:pog:123456>", "Nova's post"), "Nova's post");
});

test("order lock puts dragged channels back and leaves new ones", () => {
  const saved = { a: { parentId: "cat", position: 0 }, b: { parentId: "cat", position: 1 }, c: { parentId: "cat", position: 2 } };
  // b was dragged above a; "n" is new.
  const now = [
    { id: "b", parentId: "cat", position: 0, lane: "text" },
    { id: "a", parentId: "cat", position: 1, lane: "text" },
    { id: "n", parentId: "cat", position: 2, lane: "text" },
    { id: "c", parentId: "cat", position: 3, lane: "text" },
  ];
  assert.deepEqual(planLayout(now, saved), [
    { id: "a", parentId: "cat", position: 0 },
    { id: "b", parentId: "cat", position: 1 },
  ]);
  assert.deepEqual(planLayout([{ id: "a", parentId: "cat", position: 5, lane: "text" }, { id: "b", parentId: "cat", position: 9, lane: "text" }], saved), []);
  // Moved into another category: goes back.
  assert.deepEqual(planLayout([{ id: "a", parentId: "other", position: 0, lane: "text" }], saved), [{ id: "a", parentId: "cat", position: 0 }]);
});

test("vote kick needs a real majority", () => {
  assert.deepEqual(voteKickPasses(2, 0, 3, 3), { passed: false, need: 3 }); // 3 others, at least 3 yes: all of them
  assert.deepEqual(voteKickPasses(2, 0, 3, 2), { passed: true, need: 2 }); // at least 2, and 2 is more than half of 3
  assert.equal(voteKickPasses(2, 0, 4, 3).passed, false); // 4 others: needs 3
  assert.equal(voteKickPasses(3, 0, 4, 3).passed, true);
  assert.equal(voteKickPasses(3, 3, 6, 2).passed, false);
  assert.equal(voteKickPasses(1, 0, 2, 3).passed, false); // 2 others: needs 2
});

test("templates find and fill their blanks", () => {
  assert.deepEqual(templateBlanks("Game night: {game} at {time}! {game} again"), ["game", "time"]);
  assert.equal(fillTemplate("{game} at {time}", { game: "Apex", time: "8 PM" }), "Apex at 8 PM");
  assert.equal(fillTemplate("{game} at {when}", { game: "Apex" }), "Apex at {when}");
});

test("send-later times are read in the server's time zone", () => {
  const now = new Date("2026-12-16T15:00:00Z"); // Wed 10:00 AM New York
  const tz = "America/New_York";
  assert.equal(parseWhen("in 2h", now, tz)?.toISOString(), "2026-12-16T17:00:00.000Z");
  assert.equal(parseWhen("9 PM", now, tz)?.toISOString(), "2026-12-17T02:00:00.000Z");
  assert.equal(parseWhen("9am", now, tz)?.toISOString(), "2026-12-17T14:00:00.000Z"); // already past today → tomorrow
  assert.equal(parseWhen("21:30", now, tz)?.toISOString(), "2026-12-17T02:30:00.000Z");
  assert.equal(parseWhen("tomorrow 8am", now, tz)?.toISOString(), "2026-12-17T13:00:00.000Z");
  assert.equal(parseWhen("Fri 6 PM", now, tz)?.toISOString(), "2026-12-18T23:00:00.000Z");
  assert.equal(parseWhen("friday 6pm", now, tz)?.toISOString(), "2026-12-18T23:00:00.000Z");
  assert.equal(parseWhen("2026-12-20 18:00", now, tz)?.toISOString(), "2026-12-20T23:00:00.000Z");
  assert.equal(parseWhen("whenever", now, tz), null);
  assert.equal(parseWhen("13 pm", now, tz), null);
});

test("forum posts: similar titles and auto-tags", () => {
  assert.ok(titleSimilarity("How do I get the clan role?", "clan role how to get") >= 0.6);
  assert.ok(titleSimilarity("Looking for duo ranked", "Best pizza toppings") < 0.6);
  assert.equal(titleSimilarity("help", "help please"), 0);
  const rules = [{ tagId: "1", words: ["apex", "apex legends"] }, { tagId: "2", words: ["help"] }, { tagId: "3", words: ["cod"] }];
  assert.deepEqual(tagsFor("Apex ranked help?", rules), ["1", "2"]);
  assert.deepEqual(tagsFor("Codename stuff", rules), []);
});

test("roles: requirements, linked roles, pick-one groups, colors", () => {
  const req = { roleId: "r", minLevel: 10, minDays: 7, needRoleId: "v" };
  assert.deepEqual(missingFor(req, { level: 6, days: 10, roleIds: ["v"] }, () => "VIP"), ["Level 10 (you're Level 6)"]);
  assert.deepEqual(missingFor(req, { level: 12, days: 2, roleIds: [] }, () => "VIP"), ["7 days in the server (you've been here 2)", "the VIP role"]);
  const rules = [{ roleId: "member", alsoGive: ["chat", "robrun"] }, { roleId: "officer", alsoGive: ["chat"] }];
  assert.deepEqual(linkedChanges(rules, [], ["member"]), { add: ["chat", "robrun"], remove: [] });
  assert.deepEqual(linkedChanges(rules, ["member", "officer", "chat", "robrun"], ["officer", "chat", "robrun"]), { add: [], remove: ["robrun"] });
  assert.deepEqual(pickOneRemovals([{ roleIds: ["na", "eu", "asia"] }], ["na"], ["na", "eu"]), ["na"]);
  assert.deepEqual(pickOneRemovals([{ roleIds: ["na", "eu"] }], ["x"], ["x", "y"]), []);
  assert.equal(parseHexColor("#ff7a00"), 0xff7a00);
  assert.equal(parseHexColor("f70"), 0xff7700);
  assert.equal(parseHexColor("orange"), null);
});

test("smart purge filters only pick matching, unpinned messages", async () => {
  const { purgeMatches } = await import("@spartacus/shared");
  const m = { authorId: "1", bot: false, content: "see https://x.com", hasImage: false, pinned: false };
  assert.equal(purgeMatches(m, { links: true }), true);
  assert.equal(purgeMatches(m, { images: true }), false);
  assert.equal(purgeMatches(m, { bots: true }), false);
  assert.equal(purgeMatches(m, { contains: "X.COM", userId: "1" }), true);
  assert.equal(purgeMatches(m, { userId: "2" }), false);
  assert.equal(purgeMatches({ ...m, pinned: true }, {}), false);
});

test("embed JSON import reads Discohook and raw message shapes", async () => {
  const { importMessageJson, fillLiveTokens } = await import("@spartacus/shared");
  const raw = importMessageJson(JSON.stringify({ content: "hi", embeds: [{ title: "Rules", color: 16299030, fields: [{ name: "1", value: "Be nice", inline: true }], footer: { text: "OG" } }], components: [{ type: 1, components: [{ type: 2, style: 5, label: "Site", url: "https://x.com" }] }] }));
  assert.ok(!("error" in raw));
  if (!("error" in raw)) {
    assert.equal(raw.embeds[0].color, "#f8b416");
    assert.equal(raw.embeds[0].fields[0].inline, true);
    assert.equal(raw.buttons[0][0].style, "link");
  }
  const hook = importMessageJson(JSON.stringify({ messages: [{ data: { content: null, embeds: [{ description: "x" }] } }] }));
  assert.ok(!("error" in hook) && hook.embeds.length === 1);
  const single = importMessageJson(JSON.stringify({ title: "Just one" }));
  assert.ok(!("error" in single) && single.embeds[0].title === "Just one");
  assert.ok("error" in importMessageJson("not json"));
  assert.ok("error" in importMessageJson("{}"));
  assert.equal(fillLiveTokens("We have {members}! {nope}", { "{members}": "1,240" }), "We have 1,240! {nope}");
});

test("poll counting: plain tally, ranked runoff and option splitting", async () => {
  const { tallyVotes, rankedWinner, splitOptions } = await import("@spartacus/shared");
  assert.deepEqual(tallyVotes(3, [[0], [0, 2], [2], [2, 2]]), [2, 0, 3]);
  // A has most 1st choices (2) but not a majority; C is dropped and its voter's 2nd choice B wins.
  const r = rankedWinner(3, [[0, 1], [0, 2], [1, 0], [1, 2], [2, 1]]);
  assert.equal(r.winner, 1);
  assert.equal(r.rounds.length, 2);
  assert.equal(rankedWinner(2, [[0], [1]]).winner, -1);
  assert.equal(rankedWinner(2, []).winner, -1);
  assert.equal(rankedWinner(3, [[2], [2], [0]]).winner, 2);
  assert.deepEqual(splitOptions("Apex, CS2 | apex\nR6,, "), ["Apex", "CS2", "R6"]);
});

test("cooldowns: shortest role rule wins, everyone rule is the fallback", async () => {
  const { cooldownFor, cleanTool } = await import("@spartacus/shared");
  const rules = [
    { commands: [], roleId: null, seconds: 60 },
    { commands: [], roleId: "111111111111111111", seconds: 10 },
    { commands: ["rank"], roleId: "222222222222222222", seconds: 0 },
  ];
  assert.equal(cooldownFor(rules, "rank", []), 60);
  assert.equal(cooldownFor(rules, "rank", ["111111111111111111"]), 10);
  assert.equal(cooldownFor(rules, "rank", ["111111111111111111", "222222222222222222"]), 0);
  assert.equal(cooldownFor(rules, "daily", ["222222222222222222"]), 60);
  assert.equal(cooldownFor([], "rank", []), null);
  const al = cleanTool("cmdAliases", { aliases: [{ alias: "/R", command: "rank" }, { alias: "x", command: "x" }, { alias: "bad name", command: "rank" }] });
  assert.deepEqual(al.aliases, [{ alias: "r", command: "rank" }]);
});

test("upkeep helpers: dead settings, backup compare, naming, member lists, kits", async () => {
  const { deadRefs, removeDeadRefs, compareSnapshots, styleName, parseMemberList, kitChannelName } = await import("@spartacus/shared");
  const ch = new Set(["111111111111111111"]);
  const ro = new Set(["222222222222222222"]);
  const v = { channelId: "999999999999999999", messageId: "888888888888888888", roleIds: ["222222222222222222", "777777777777777777"], rules: [{ logChannelId: "111111111111111111" }] };
  const dead = deadRefs(v, ch, ro);
  assert.deepEqual(dead.map((d) => d.id).sort(), ["777777777777777777", "999999999999999999"]);
  assert.deepEqual(removeDeadRefs(v, new Set(dead.map((d) => d.id))), { channelId: null, messageId: "888888888888888888", roleIds: ["222222222222222222"], rules: [{ logChannelId: "111111111111111111" }] });
  const diff = compareSnapshots(
    { roles: [{ id: "1", name: "Old Mods", permissions: "8" }, { id: "2", name: "Member", permissions: "1" }], channels: [{ id: "a", name: "general", type: 0 }] },
    { roles: [{ id: "2", name: "Members", permissions: "1" }, { id: "3", name: "New", permissions: "0" }], channels: [{ id: "a", name: "general", type: 0, permission_overwrites: [{ id: "2", type: 0, allow: "1024", deny: "0" }] }, { id: "b", name: "lfg", type: 0 }] },
  );
  assert.deepEqual(diff.rolesRemoved, ["Old Mods"]);
  assert.deepEqual(diff.rolesAdded, ["New"]);
  assert.deepEqual(diff.rolesChanged, ["@Member renamed to @Members"]);
  assert.deepEqual(diff.channelsAdded, ["lfg"]);
  assert.deepEqual(diff.channelsChanged, ["#general permissions changed"]);
  const rules = { enabled: true, separator: "│", emojiFirst: true, categoryCase: "upper" as const, voiceCase: "title" as const, roleCase: "keep" as const };
  assert.equal(styleName("🎮-general", "text", rules).fixed, "🎮│general");
  assert.equal(styleName("general", "text", rules).needsEmoji, true);
  assert.equal(styleName("Game Zone", "category", rules).fixed, "GAME ZONE");
  assert.equal(styleName("🔊 squad one", "voice", rules).fixed, "🔊│Squad One");
  assert.deepEqual(parseMemberList("<@123456789012345678>, Nova\n@Ash ; Nova"), ["123456789012345678", "Nova", "Ash"]);
  assert.equal(kitChannelName("{name}-chat", "Marvel Rivals", false), "marvel-rivals-chat");
  assert.equal(kitChannelName("{name} 1", "Marvel Rivals", true), "Marvel Rivals 1");
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { domainsIn, isScamDomain, misspells } from "../apps/bot/src/modules/guard/scamLinks";
import { cleanName } from "../apps/bot/src/modules/guard/nameCleanup";

const none = new Set<string>();

test("scam blocker catches fake Discord / Steam / Nitro sites", () => {
  for (const d of ["dlscord-gift.com", "disc0rd-gift.ru", "discord-nitro-free.ru", "discordapp-claim.xyz", "steamcommunlty.com", "free-nitro-drop.com"]) {
    assert.equal(isScamDomain(d, none), true, d);
  }
});

test("scam blocker leaves real sites alone", () => {
  for (const d of ["discord.com", "www.discord.gg", "cdn.discordapp.com", "discords.com", "disboard.org", "steamcommunity.com", "youtube.com", "kick.com", "twitch.tv", "discover.com", "record.com"]) {
    assert.equal(isScamDomain(d, none), false, d);
  }
});

test("scam blocker uses the known list, subdomains included", () => {
  const list = new Set(["evil-site.com"]);
  assert.equal(isScamDomain("evil-site.com", list), true);
  assert.equal(isScamDomain("login.evil-site.com", list), true);
  assert.equal(isScamDomain("site.com", list), false);
});

test("misspells only flags near-misses", () => {
  assert.equal(misspells("dlscord", "discord"), true);
  assert.equal(misspells("discord", "discord"), false);
  assert.equal(misspells("youtube", "discord"), false);
});

test("domainsIn pulls the host out of links", () => {
  assert.deepEqual(domainsIn("look https://Dlscord-Gift.com/x and http://user@a.io:80/p"), ["dlscord-gift.com", "a.io"]);
  assert.deepEqual(domainsIn("no links here"), []);
});

const rules = { symbols: true, fancy: true, blocked: [] as string[] };

test("name cleanup removes list-jumping symbols", () => {
  assert.deepEqual(cleanName("!!!Kilo", rules, "123456789"), { name: "Kilo", reason: 'removed "!!!" used to jump the list', unreadable: false });
  assert.equal(cleanName(".  Rook", rules, "1").name, "Rook");
});

test("name cleanup makes fancy letters readable", () => {
  assert.equal(cleanName("ʀᴏᴏᴋɪᴇ", rules, "1").name, "rookie");
  assert.equal(cleanName("𝐁𝐨𝐥𝐝", rules, "1").name, "Bold");
});

test("name cleanup keeps normal names and emoji", () => {
  assert.equal(cleanName("Kilo", rules, "1").reason, null);
  assert.equal(cleanName("🔥Kilo", rules, "1").reason, null);
  assert.equal(cleanName("Kilo_Two", rules, "1").reason, null);
});

test("name cleanup replaces blocked words and flags blank names", () => {
  assert.equal(cleanName("Bad Word Guy", { ...rules, blocked: ["badword"] }, "998877").name, "Member 8877");
  assert.equal(cleanName("!!!", rules, "1").unreadable, true);
  assert.equal(cleanName("!!!Kilo", { ...rules, symbols: false }, "1").reason, null);
});

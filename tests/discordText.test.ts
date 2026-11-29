// The green / yellow / red line under dashboard text boxes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDiscordText, discordEmbedProblems } from "../packages/shared";

test("discord text: green when it will post fine", () => {
  const r = checkDiscordText("description", "**Hi** there\n## Heading\n-# small\n> quote\n[site](https://x.com) <t:1796094000:R>");
  assert.equal(r.level, "ok");
  assert.equal(checkDiscordText("title", "").level, "ok", "an empty optional box is fine");
  assert.equal(checkDiscordText("description", "🎉🎉").length, 2, "emoji count like Discord counts them");
});

test("discord text: yellow when it posts but looks off", () => {
  const notes = (kind: Parameters<typeof checkDiscordText>[0], s: string) => checkDiscordText(kind, s).notes.join(" | ");
  assert.match(notes("description", "**bold"), /\*\* isn't closed/);
  assert.match(notes("description", "||spoiler"), /spoiler won't hide/);
  assert.match(notes("description", "```code"), /code block isn't closed/);
  assert.match(notes("description", "[site](x.com)"), /missing https/);
  assert.match(notes("description", "hey <@&123>"), /don't ping/);
  assert.equal(checkDiscordText("message", "hey <@&123>").level, "ok", "mentions ping in normal message text");
  assert.match(notes("title", "## Big"), /don't work in a title/);
  assert.match(notes("footer", "**bold**"), /doesn't show formatting/);
  assert.match(notes("description", "a <t:abc> b"), /time code/);
  assert.equal(checkDiscordText("description", "`**` inside code is fine").level, "ok");
  assert.equal(checkDiscordText("description", "x".repeat(3900)).level, "warn", "near the limit");
});

test("discord text: red when Discord would refuse it", () => {
  assert.equal(checkDiscordText("title", "x".repeat(257)).level, "bad");
  assert.equal(checkDiscordText("fieldValue", "").level, "bad", "fields need a value");
  assert.equal(checkDiscordText("button", " ").level, "bad");
  assert.equal(checkDiscordText("url", "example.com").level, "bad");
  assert.equal(checkDiscordText("url", "https://example.com").level, "ok");
  assert.equal(checkDiscordText("url", "", { required: false }).level, "ok");
  assert.equal(checkDiscordText("description", "x".repeat(150), { max: 100 }).level, "bad", "the box's own limit");
  assert.equal(checkDiscordText("url", "{link}", { placeholders: true }).level, "ok", "a filled-in token");

  assert.deepEqual(discordEmbedProblems({ title: " ", fields: [] }), ["The embed is empty. Add a title or some text."]);
  assert.match(discordEmbedProblems({ description: "x".repeat(4000), fields: [{ name: "a", value: "x".repeat(2500) }] })[0], /6000/);
  assert.deepEqual(discordEmbedProblems({ title: "Hi" }), []);
});

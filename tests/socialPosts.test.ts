// New Posts: links, messages and the YouTube feed, without Discord or the internet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSocialLink, fillSocialMessage, newSocialItems, parseYouTubeFeed, socialSiteOf, socialSiteWord, youtubeChannelInput, youtubeIdFromPage } from "../packages/shared";

test("links are cleaned and their site is known", () => {
  assert.equal(cleanSocialLink("tiktok.com/@me/video/1"), "https://tiktok.com/@me/video/1");
  assert.equal(cleanSocialLink("not a link"), null);
  assert.equal(cleanSocialLink("javascript:alert(1)"), null);
  assert.equal(socialSiteOf("https://vm.tiktok.com/ZM123/"), "tiktok");
  assert.equal(socialSiteOf("https://youtu.be/abc"), "youtube");
  assert.equal(socialSiteOf("https://kick.com/deputy/clips/x"), "kick");
  assert.equal(socialSiteOf("https://x.com/a/status/1"), "x");
  assert.equal(socialSiteOf("https://example.com"), "other");
  assert.equal(socialSiteWord("youtube", true), "YouTube Short");
});

test("messages fill in the name, title, site and link", () => {
  assert.equal(fillSocialMessage("🎬 New {site} from **{name}**: {title} {link}", { name: "Deputy", title: "Big win", link: "https://x.y", site: "TikTok" }), "🎬 New TikTok from **Deputy**: Big win https://x.y");
});

test("YouTube channel input: ids, handles and links", () => {
  assert.deepEqual(youtubeChannelInput("UCabcdefghijklmnopqrstuv"), { channelId: "UCabcdefghijklmnopqrstuv" });
  assert.deepEqual(youtubeChannelInput("https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv"), { channelId: "UCabcdefghijklmnopqrstuv" });
  assert.deepEqual(youtubeChannelInput("https://youtube.com/@DeputySpartan"), { path: "@DeputySpartan" });
  assert.deepEqual(youtubeChannelInput("@DeputySpartan"), { path: "@DeputySpartan" });
  assert.deepEqual(youtubeChannelInput("youtube.com/c/Something"), { path: "c/Something" });
  assert.equal(youtubeChannelInput(""), null);
  assert.equal(youtubeIdFromPage('<meta itemprop="identifier" content="UCabcdefghijklmnopqrstuv">'), "UCabcdefghijklmnopqrstuv");
});

const FEED = `<?xml version="1.0"?><feed><title>Deputy Spartan</title>
<entry><yt:videoId>newVid22222</yt:videoId><title>Second &amp; best</title><published>2026-12-22T10:00:00+00:00</published><author><name>Deputy Spartan</name></author><media:thumbnail url="https://i.ytimg.com/vi/newVid22222/hq.jpg"/></entry>
<entry><yt:videoId>newVid11111</yt:videoId><title>First</title><published>2026-12-22T09:00:00+00:00</published></entry>
<entry><yt:videoId>oldVid11111</yt:videoId><title>Old</title><published>2026-01-01T00:00:00+00:00</published></entry>
</feed>`;

test("the YouTube feed is read, newest first", () => {
  const f = parseYouTubeFeed(FEED);
  assert.equal(f.channel, "Deputy Spartan");
  assert.deepEqual(f.items.map((i) => i.id), ["newVid22222", "newVid11111", "oldVid11111"]);
  assert.equal(f.items[0].title, "Second & best");
  assert.equal(f.items[0].thumb, "https://i.ytimg.com/vi/newVid22222/hq.jpg");
  assert.equal(f.items[1].link, "https://www.youtube.com/watch?v=newVid11111");
});

test("only new posts are sent: never on the first check, never old ones, oldest first", () => {
  const items = parseYouTubeFeed(FEED).items;
  const first = newSocialItems(items, [], true, Date.parse("2026-12-01"));
  assert.deepEqual(first.fresh, []);
  assert.deepEqual(first.seen, ["newVid22222", "newVid11111", "oldVid11111"]);
  const later = newSocialItems(items, ["oldVid11111"], false, Date.parse("2026-12-01"));
  assert.deepEqual(later.fresh.map((i) => i.id), ["newVid11111", "newVid22222"]);
  const fromBefore = newSocialItems(items, [], false, Date.parse("2026-12-22T09:30:00Z"));
  assert.deepEqual(fromBefore.fresh.map((i) => i.id), ["newVid22222"]);
});

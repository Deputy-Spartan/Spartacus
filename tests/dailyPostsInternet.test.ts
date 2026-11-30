// Quote / Question of the Day: new ones from the internet, never repeated.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAiQuestion, dailyPostKey, firstUnseen, parseDummyQuote, parseWouldYouRather, parseZenQuotes } from "../packages/shared";

test("daily posts: the same words give the same key", () => {
  assert.equal(dailyPostKey("What's  your FAVORITE game?"), dailyPostKey("what\u2019s your favorite game"));
  assert.notEqual(dailyPostKey("Cats or dogs?"), dailyPostKey("Dogs or cats?"));
});

test("daily posts: reading each site's answer", () => {
  assert.deepEqual(parseZenQuotes([{ q: " Stay  hungry. ", a: "Steve Jobs" }, { q: "Too many requests. Obtain an auth key", a: "zenquotes.io" }]), [{ text: "Stay hungry.", author: "Steve Jobs" }]);
  assert.deepEqual(parseZenQuotes({ error: true }), []);
  assert.deepEqual(parseDummyQuote({ id: 1, quote: "Go.", author: "" }), [{ text: "Go.", author: null }]);
  assert.deepEqual(parseWouldYouRather({ question: "Would you rather fly or be invisible?" }), [{ text: "Would you rather fly or be invisible?" }]);
  assert.deepEqual(parseWouldYouRather(null), []);
});

test("daily posts: the AI's question is cleaned, and nothing posts twice", () => {
  assert.equal(cleanAiQuestion('Question of the Day: "What game got you into gaming?"'), "What game got you into gaming?");
  assert.equal(cleanAiQuestion("1. What's your best clutch moment?\n2. Another?"), "What's your best clutch moment?");
  assert.equal(cleanAiQuestion("Sure! Here you go."), null);
  const seen = new Set([dailyPostKey("A?")]);
  assert.deepEqual(firstUnseen([{ text: "a?" }, { text: "B?" }], seen), { text: "B?" });
  assert.equal(firstUnseen([{ text: "A" }], seen), null);
});

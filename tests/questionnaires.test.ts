// Posts & Stats › Questionnaires rules that don't need Discord or the database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanQnInput, qnAnswerField, qnAnswerFields, qnAnswersFooter, qnPingText, QN_DIVIDER } from "../packages/shared";

const base = { title: "Check-in", channelId: "123456789012345678", questions: [{ q: "Loadout?", long: true }, { q: "Mic?", long: false }] };

test("questionnaire input is cleaned, and bad input explains itself", () => {
  const ok = cleanQnInput({ ...base, locked: true, oneEach: false, show: "nope", color: "red" });
  assert.ok(typeof ok === "object");
  assert.equal(ok.oneEach, true, "locked answers means one answer each");
  assert.equal(ok.show, "everyone");
  assert.equal(ok.color, "#4a95ff");
  assert.equal(ok.live, true, "live updates start on");
  assert.equal(ok.questions.length, 2);
  assert.match(String(cleanQnInput({ ...base, title: " " })), /title/);
  assert.match(String(cleanQnInput({ ...base, questions: [] })), /at least one question/);
  assert.match(String(cleanQnInput({ ...base, questions: Array(6).fill({ q: "x" }) })), /5 questions/);
  assert.match(String(cleanQnInput({ ...base, questions: [{ q: "x".repeat(50) }] })), /Question 1 is 5 characters too long/);
  assert.match(String(cleanQnInput({ ...base, channelId: "" })), /channel/);
  assert.match(String(cleanQnInput({ ...base, staffChannelId: base.channelId })), /different channel/);
});

test("pings: roles and @everyone / @here, cleaned", () => {
  const r = cleanQnInput({ ...base, pingRoleIds: ["111111111111111111", "nope", "111111111111111111", "222222222222222222"], pingAll: "here" });
  assert.ok(typeof r === "object");
  assert.deepEqual(r.pingRoleIds, ["111111111111111111", "222222222222222222"]);
  assert.equal(qnPingText(r), "@here <@&111111111111111111> <@&222222222222222222>");
  const none = cleanQnInput({ ...base, pingAll: "admins" });
  assert.ok(typeof none === "object" && none.pingAll === null && qnPingText(none) === "");
});

test("each answer shows a divider, the @mention, and quoted answers", () => {
  const qs = [{ q: "Loadout?", long: true }, { q: "Mic?", long: false }];
  const f = qnAnswerField(qs, { userId: "222222222222222222", name: "Raven", texts: ["M4\nred dot", ""], edited: true }, 3, true);
  assert.equal(f.name, QN_DIVIDER);
  assert.equal(f.value, "**3.** <@222222222222222222> *(changed)*\n**Loadout?**\n> M4\n> red dot\n**Mic?**\n> —");
  const anon = qnAnswerField(qs, { userId: "222222222222222222", name: "Raven", texts: ["a", "b"], edited: false }, 1, false);
  assert.ok(anon.value.startsWith("**Answer #1**") && !anon.value.includes("<@"), "names off hides who");
  const long = qnAnswerField(qs, { userId: "222222222222222222", name: "R", texts: ["x".repeat(2000), "y"], edited: false }, 1, true);
  assert.equal(long.value.length, 1024);
});

test("the answers embed keeps the newest 25 and says how many are left out", () => {
  const qs = [{ q: "Q?", long: true }];
  const many = Array.from({ length: 31 }, (_, i) => ({ userId: String(100000000000000000 + i), name: `P${i}`, texts: ["hi"], edited: false }));
  const { fields, hidden } = qnAnswerFields(qs, many, true);
  assert.equal(fields.length, 25);
  assert.equal(hidden, 6);
  assert.ok(fields[0].value.startsWith("**7.**"), "numbering carries on from the left-out ones");
  assert.match(qnAnswersFooter({ count: 31, hidden, staff: true, show: "hidden", locked: true, open: false }), /31 answers · showing the newest 25.*hidden from members · locked · closed/);
});

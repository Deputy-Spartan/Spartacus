import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanGameIntel, cleanServerPings, headsUpDue, newServersToPing, nextSeen, SEEN_KEEP } from "../packages/shared";

const now = 1_800_000_000_000;
const min = 60_000;

test("new servers: only unseen ones opened in the last 45 minutes, oldest first", () => {
  const list = [
    { id: 1, startTs: now - 5 * min },
    { id: 2, startTs: now - 20 * min },
    { id: 3, startTs: now - 90 * min }, // too old
    { id: 4, startTs: now - 2 * min }, // already seen
  ];
  assert.deepEqual(
    newServersToPing(list, [4], now).map((s) => s.id),
    [2, 1],
  );
  assert.deepEqual(newServersToPing(list, [1, 2, 4], now), []);
});

test("seen list keeps the newest ids and stays short", () => {
  const seen = nextSeen([5, 6], [{ id: 7 }, { id: 5 }]);
  assert.deepEqual(seen, [7, 5, 6]);
  const many = nextSeen([], Array.from({ length: 200 }, (_, i) => ({ id: i })));
  assert.equal(many.length, SEEN_KEEP);
});

test("heads-up fires once inside the window before the opening", () => {
  const next = now + 20 * min;
  assert.equal(headsUpDue(next, 30, null, now), true);
  assert.equal(headsUpDue(next, 15, null, now), false); // too early
  assert.equal(headsUpDue(next, 30, next, now), false); // already sent
  assert.equal(headsUpDue(now - min, 30, null, now), false); // already open
  assert.equal(headsUpDue(null, 30, null, now), false);
});

test("ping settings are cleaned", () => {
  const d = cleanServerPings(undefined);
  assert.equal(d.on, false);
  assert.deepEqual(d.regions, ["na"]);
  assert.deepEqual(d.kinds, ["vet"]);
  assert.equal(d.headsUpMins, 30);
  const x = cleanServerPings({ on: true, channelId: "123456789012345678", roleId: "bad", regions: ["eu", "xx", "eu"], kinds: [], headsUpMins: 60, cleanup: true });
  assert.equal(x.on, true);
  assert.equal(x.channelId, "123456789012345678");
  assert.equal(x.roleId, null);
  assert.deepEqual(x.regions, ["eu"]);
  assert.deepEqual(x.kinds, ["vet"]);
  assert.equal(x.headsUpMins, 60);
  assert.equal(x.cleanup, true);
  assert.equal(cleanGameIntel({}).serverPings.on, false);
});

test("next wipe, when our server closes, and the opening we move to", async () => {
  const { nextMove, SERVER_LIFE_MS, DAY_MS } = await import("../packages/shared");
  const now = 10 * DAY_MS;
  const list = [
    { id: 5, name: "E", startTs: now - 1 * DAY_MS, vet: true },
    { id: 1, name: "A", startTs: now - 6.9 * DAY_MS, vet: true },
    { id: 7, name: "F", startTs: now - 6.95 * DAY_MS }, // older, but a first-timer server
    { id: 3, name: "C", startTs: now - 4 * DAY_MS, vet: true },
    { id: 8, name: "V", startTs: now - 0.5 * DAY_MS, vet: true },
    { id: 9, name: "Z", startTs: 0, vet: true },
  ];
  const next = now + 2 * 3600_000; // tomorrow's opening is in 2h
  const m = nextMove(list, { id: 3, name: "C" }, next, now);
  assert.equal(m.nextWipe?.id, 1); // veterans only
  assert.deepEqual(m.wipes.map((s) => s.id), [1, 3, 5]); // the next 3, oldest first
  assert.equal(m.closes, now - 4 * DAY_MS + SERVER_LIFE_MS); // 3 days from now
  assert.equal(m.opens, next + 3 * DAY_MS); // first daily opening after it closes
  assert.equal(m.clanIsNext, false);
  assert.equal(nextMove(list, { id: 1, name: "A" }, next, now).clanIsNext, true);
  assert.equal(nextMove(list, { id: 77, name: "C" }, next, now).clan?.id, 3);
  const none = nextMove(list, null, next, now);
  assert.equal(none.clan, null);
  assert.equal(none.opens, null);
  assert.equal(nextMove(list, { id: 3, name: "C" }, null, now).opens, null);
});

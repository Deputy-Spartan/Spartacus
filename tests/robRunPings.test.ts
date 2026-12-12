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

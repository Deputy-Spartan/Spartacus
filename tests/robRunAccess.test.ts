import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanAccess } from "../apps/api/src/routes/collectionCheck";

test("ROB RUN Tool access: keeps good entries, drops bad levels and ids", () => {
  assert.deepEqual(cleanAccess({ "page:stream": "owner", "blk:prison:cash-now": "paid", "feat:scan": "free", "page:x": "admin", "x:y": "free", "page:<b>": "paid" }), {
    "page:stream": "owner", "blk:prison:cash-now": "paid", "feat:scan": "free",
  });
});

test("ROB RUN Tool access: not a map is refused", () => {
  for (const v of [null, undefined, "x", 3, ["page:a"]]) assert.equal(cleanAccess(v), null);
});

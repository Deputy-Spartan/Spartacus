import { test } from "node:test";
import assert from "node:assert/strict";
import { oneAtATime } from "../packages/db/index";

const pause = () => new Promise((r) => setTimeout(r, 5));

test("quick counter presses all count, even when they arrive together", async () => {
  let saved = 0;
  const press = () =>
    oneAtATime("g:money", async () => {
      const cur = saved;
      await pause();
      saved = cur + 100;
      return saved;
    });
  await Promise.all(Array.from({ length: 20 }, press));
  assert.equal(saved, 2000);
});

test("a failed press doesn't block the next one", async () => {
  await assert.rejects(oneAtATime("g:kd", async () => Promise.reject(new Error("boom"))));
  assert.equal(await oneAtATime("g:kd", async () => 7), 7);
});

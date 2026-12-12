import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GAME_STATS,
  cleanGameStatList,
  cleanGameType,
  describeStatLog,
  formatGameStat,
  hasAnyStats,
  kdOf,
  prisonMonthsOf,
  prisonText,
  totalsFromLogs,
  type StatLogLike,
} from "../packages/shared/gameStats";

const at = (n: number) => new Date(2026, 0, 1, 0, n);

test("totals count approved entries only", () => {
  const logs: StatLogLike[] = [
    { kind: "QUICK", data: { stat: "kills", n: 1 }, status: "APPROVED", createdAt: at(1) },
    { kind: "MATCH", data: { kills: 12, deaths: 4, won: true }, status: "APPROVED", createdAt: at(2) },
    { kind: "MATCH", data: { kills: 50, deaths: 1 }, status: "PENDING", createdAt: at(3) },
    { kind: "PRISON", data: { months: 15 }, status: "APPROVED", createdAt: at(4) },
    { kind: "PRISON", data: { months: 99 }, status: "DENIED", createdAt: at(5) },
    { kind: "QUICK", data: { stat: "raids", n: 3 }, status: "APPROVED", createdAt: at(6) },
  ];
  const t = totalsFromLogs(logs);
  assert.equal(t.kills, 13);
  assert.equal(t.deaths, 4);
  assert.equal(t.wins, 1);
  assert.equal(t.prisonMonths, 15);
  assert.equal(t.raids, 3);
});

test("headshot % is the latest one set, not a sum", () => {
  const t = totalsFromLogs([
    { kind: "QUICK", data: { stat: "headshot", n: 40 }, status: "APPROVED", createdAt: at(2) },
    { kind: "QUICK", data: { stat: "headshot", n: 22 }, status: "APPROVED", createdAt: at(1) },
  ]);
  assert.equal(t.headshotPct, 40);
  assert.equal(formatGameStat("headshot", t), "40%");
});

test("K/D is kills / max(deaths, 1) with 2 decimals", () => {
  assert.equal(kdOf({ kills: 10, deaths: 0 }), "10.00");
  assert.equal(kdOf({ kills: 7, deaths: 3 }), "2.33");
  assert.equal(kdOf({ kills: 0, deaths: 0 }), "0.00");
});

test("prison time shows as years and months", () => {
  assert.equal(prisonText(147), "12y 3m");
  assert.equal(prisonMonthsOf(12, 3), 147);
  assert.equal(prisonMonthsOf(2, 40), 35); // months cap at 11
  assert.equal(describeStatLog("PRISON", { months: 14, charge: "Bank robbery" }), "Prison: 1y 2m for Bank robbery");
});

test("game stat lists are cleaned, capped at 5, and default by type", () => {
  assert.deepEqual(cleanGameStatList([], "RP"), DEFAULT_GAME_STATS.RP);
  assert.deepEqual(cleanGameStatList(["kd", "kd", "nope", "wins"], "FPS"), ["kd", "wins"]);
  assert.equal(cleanGameStatList(["kd", "kills", "deaths", "wins", "headshot", "raids"], "FPS").length, 5);
  assert.equal(cleanGameType("SURVIVAL"), "SURVIVAL");
  assert.equal(cleanGameType("MOBA"), "FPS");
});

test("empty totals have no stats; negative quick entries never go below 0", () => {
  const empty = totalsFromLogs([]);
  assert.equal(hasAnyStats(empty), false);
  const t = totalsFromLogs([{ kind: "QUICK", data: { stat: "deaths", n: -5 }, status: "APPROVED" }]);
  assert.equal(t.deaths, 0);
});

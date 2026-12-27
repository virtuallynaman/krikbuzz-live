import { expect, it, vi, afterEach } from "vitest";
import { readScore, saveScore } from "../client/src/offline.ts";
import { advance } from "../server/src/cricket/demo.ts";
const first = advance(null);
const ball = {
  ...first.event,
  gameId: 1,
  seq: 1,
  recordedAt: 1000,
  type: "ball" as const,
  matchId: "demo",
};
afterEach(() => {
  vi.unstubAllGlobals();
});
it("restores a bounded public score and ignores damaged snapshots and stale tabs", () => {
  let raw = "";
  vi.stubGlobal("localStorage", {
    getItem: () => raw,
    setItem: (_: string, value: string) => {
      raw = value;
    },
  });
  saveScore([ball]);
  saveScore([{ ...ball, recordedAt: 10 }]);
  expect(readScore()).toEqual([ball]);
  const game = Array.from({ length: 62 }, (_, i) => ({ ...ball, seq: 62 - i }));
  saveScore(game);
  expect(readScore()).toEqual(game);
  for (const damaged of [
    "{",
    "[{}]",
    JSON.stringify([ball, ball]),
    JSON.stringify([{ ...ball, type: "chat" }]),
  ]) {
    raw = damaged;
    expect(readScore()).toEqual([]);
  }
  vi.stubGlobal("localStorage", undefined);
  saveScore([ball]);
  expect(readScore()).toEqual([]);
});

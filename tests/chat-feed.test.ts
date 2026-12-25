import { expect, it } from "vitest";
import { mergeChat } from "../client/src/feed.ts";

const row = (id: number) => ({
  id,
  name: "Test",
  text: "Hello!",
  matchId: "demo",
  sentAt: "now",
});
it("merges overlapping live, POST and reconnect history in a bounded window", () => {
  const recent = Array.from({ length: 50 }, (_, i) => row(i + 1));
  const rows = mergeChat([row(52), row(51)], recent);
  expect(rows.map((m) => m.id)).toEqual(
    Array.from({ length: 50 }, (_, i) => 52 - i),
  );
  expect(mergeChat(rows, [row(52), row(49), row(1)])).toEqual(rows);
});

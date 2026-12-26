import { it, expect } from "vitest";
import { Stream } from "../server/src/realtime.ts";
import type { Ball } from "../server/src/db/matches.ts";

const ball = (seq: number) => ({ seq }) as Ball;
function client() {
  const received: number[] = [];
  const messages: unknown[] = [];
  const socket = {
    readyState: 1 as 1 | 2 | 3,
    bufferedAmount: 0,
    send: (s: unknown) => {
      messages.push(JSON.parse(String(s)));
      received.push(JSON.parse(String(s)).seq);
    },
    close: () => {
      socket.readyState = 2;
    },
    terminate: () => {
      socket.readyState = 3;
    },
  };
  return {
    socket,
    messages,
    received,
    stream: new Stream(socket, 10),
  };
}
it("deduplicates commits either side of the snapshot and drains in order", async () => {
  const { received, stream } = client();
  stream.publish(ball(12));
  async function* replay() {
    yield ball(11);
    stream.publish(ball(13));
    yield ball(12);
    stream.publish(ball(14));
  }
  await stream.replay(replay());
  stream.publish(ball(14));
  stream.publish(ball(15));
  expect(received).toEqual([11, 12, 13, 14, 15]);
});
it("closes on a gap instead of silently skipping a ball", async () => {
  const { socket, received, stream } = client();
  await stream.replay(
    (async function* () {
      yield ball(11);
    })(),
  );
  stream.publish(ball(13));
  expect(socket.readyState).toBe(2);
  expect(received).toEqual([11]);
});
it("bounds the live queue during an unusually slow replay", () => {
  const { socket, stream } = client();
  for (let i = 11; i < 530; i++) stream.publish(ball(i));
  expect(socket.readyState).toBe(3);
});

it("sends only the newest board after the replay and buffered deliveries", async () => {
  const { messages, stream } = client();
  const board = { gameId: 1, throughSeq: 11, leaderboard: [] };
  stream.board(board);
  stream.publish(ball(12));
  stream.board({ ...board, throughSeq: 12 });
  await stream.replay(
    (async function* () {
      yield ball(11);
    })(),
  );
  stream.publish(ball(13));
  expect(messages).toEqual([
    ball(11),
    ball(12),
    { type: "leaderboard", ...board, throughSeq: 12 },
    ball(13),
  ]);
});

it("isolates chat by match and leaves the replay cursor untouched", async () => {
  const { stream, messages } = client();
  const message = {
    matchId: "demo",
    name: "Test",
    text: "Six!",
    sentAt: "now",
    id: 1,
  };
  stream.chat({ ...message, matchId: "other" });
  stream.chat(message);
  await stream.replay(
    (async function* () {
      yield ball(11);
    })(),
  );
  expect(messages).toEqual([{ type: "chat", message }, ball(11)]);
});

it("applies the slow-consumer bound to leaderboard broadcasts too", () => {
  const { socket, messages } = client();
  socket.bufferedAmount = 1024 * 1024 + 1;
  new Stream(socket).board({ gameId: 1, throughSeq: 1, leaderboard: [] });
  expect(socket.readyState).toBe(3);
  expect(messages).toEqual([]);
});

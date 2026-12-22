import { it, expect } from "vitest";
import { Stream } from "../server/src/realtime.ts";
import type { Ball } from "../server/src/db/matches.ts";

const ball = (seq: number) => ({ seq }) as Ball;
function client() {
  const received: number[] = [];
  const socket = {
    readyState: 1 as 1 | 2 | 3,
    bufferedAmount: 0,
    send: (s: unknown) => {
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

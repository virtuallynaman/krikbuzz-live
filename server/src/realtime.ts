import type { Chat } from "./chat.ts";
import type { Board } from "./db/predictions.ts";
import { setTimeout as wait } from "node:timers/promises";
import { WebSocket } from "ws";
import type { Ball } from "./db/matches.ts";

// One ordered stream per socket. A null queue means live, including a fresh
// subscription without a cursor. Never await between finishing the drain and
// switching modes.
type Transport = Pick<
  WebSocket,
  "readyState" | "bufferedAmount" | "send" | "close" | "terminate"
>;
export class Stream {
  private latestBoard?: Board;
  private cursor: number | undefined;
  private pending: Ball[] | null;
  private socket: Transport;
  private matchId: string;
  constructor(socket: Transport, since?: number, matchId = "demo") {
    this.matchId = matchId;
    this.socket = socket;
    this.cursor = since;
    this.pending = since === undefined ? null : [];
  }
  private send(ball: Ball) {
    if (this.socket.readyState !== WebSocket.OPEN) return;
    if (this.cursor !== undefined) {
      if (ball.seq <= this.cursor) return;
      if (ball.seq !== this.cursor + 1) {
        this.socket.close(1011, "Sequence gap, reconnect");
        return;
      }
    }
    if (this.socket.bufferedAmount > 1024 * 1024) {
      this.socket.terminate();
      return;
    }
    this.socket.send(JSON.stringify(ball));
    this.cursor = ball.seq;
  }
  chat(message: Chat) {
    // Chat is independent of ball replay and has its own recent-history endpoint.
    if (
      message.matchId !== this.matchId ||
      this.socket.readyState !== WebSocket.OPEN
    )
      return;
    if (this.socket.bufferedAmount > 1024 * 1024)
      return this.socket.terminate();
    this.socket.send(JSON.stringify({ type: "chat", message }));
  }
  board(board: Board) {
    if (this.pending) {
      this.latestBoard = board;
      return;
    }
    if (this.socket.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify({ type: "leaderboard", ...board }));
  }
  publish(ball: Ball) {
    if (this.pending) {
      if (this.pending.length >= 512) this.socket.terminate();
      else this.pending.push(ball);
    } else this.send(ball);
  }
  async replay(history: AsyncIterable<Ball>) {
    for await (const ball of history) {
      if (this.socket.readyState !== WebSocket.OPEN) return;
      // Bound the send buffer independently for each replaying fan.
      while (this.socket.bufferedAmount > 256 * 1024) {
        await wait(10);
        if (this.socket.readyState !== WebSocket.OPEN) return;
      }
      this.send(ball);
    }
    for (const ball of this.pending ?? []) this.send(ball);
    this.pending = null;
    if (this.latestBoard) {
      this.board(this.latestBoard);
      this.latestBoard = undefined;
    }
  }
}

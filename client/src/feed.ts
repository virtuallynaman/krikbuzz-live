import type { Chat } from "../../server/src/chat.ts";
export type { Chat };
import type { Board } from "./api.ts";
import type { Ball } from "../../server/src/db/matches.ts";
export type { Ball };

export function follow(
  origin: string,
  receive: (ball: Ball) => void,
  status: (label: string) => void,
  onBoard?: (board: Board) => void,
  onChat?: (message: Chat) => void,
) {
  let last: number | undefined;
  let closed = false;
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout>;
  let watchdog: ReturnType<typeof setTimeout>;
  let delay = 500;
  function reconnect() {
    if (closed) return;
    clearTimeout(watchdog);
    status("Reconnecting…");
    retry = setTimeout(connect, delay);
    delay = Math.min(8000, delay * 2);
  }
  async function connect() {
    try {
      if (last === undefined) {
        const res = await fetch(origin + "/api/matches", {
          signal: AbortSignal.timeout(5000),
        });
        if (!res.ok) throw Error();
        const data = await res.json();
        const match = data.matches.find((m: { id: string }) => m.id === "demo");
        if (!Number.isSafeInteger(match?.lastSeq)) throw Error();
        last = Math.max(0, match.lastSeq - 12);
      }
      if (closed) return;
      const ws = new WebSocket(
        origin.replace(/^http/, "ws") + "/ws?matchId=demo&since=" + last,
      );
      socket = ws;
      function watch() {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => {
          // Half-open TCP connections may never fire close on a mobile network change.
          socket = undefined;
          ws.close();
          reconnect();
        }, 10000);
      }
      watch();
      ws.onmessage = ({ data }) => {
        if (closed || ws !== socket || ws.readyState !== WebSocket.OPEN) return;
        const ball = JSON.parse(data) as
          | Ball
          | (Board & { type: "leaderboard" })
          | { type: "chat"; message: Chat };
        if (ball.type === "chat") {
          onChat?.(ball.message);
          return;
        }
        if (ball.type === "leaderboard") {
          onBoard?.(ball);
          return;
        }
        if (ball.type !== "ball" || last === undefined || ball.seq <= last)
          return;
        if (ball.seq !== last + 1) {
          ws.close();
          return;
        }
        last = ball.seq;
        receive(ball);
        delay = 500;
        status("Live");
        watch();
      };
      ws.onclose = ({ code }) => {
        if (ws !== socket) return;
        if (code === 1008) last = undefined;
        reconnect();
      };
    } catch {
      reconnect();
    }
  }
  void connect();
  return () => {
    closed = true;
    clearTimeout(retry);
    clearTimeout(watchdog);
    socket?.close();
  };
}

// GET, POST and the socket can deliver the same message in any order.
export function mergeChat(old: Chat[], incoming: Chat[]) {
  const messages = new Map([...old, ...incoming].map((row) => [row.id, row]));
  return [...messages.values()].sort((a, b) => b.id - a.id).slice(0, 50);
}

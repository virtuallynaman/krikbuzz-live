import type { Chat } from "../../server/src/chat.ts";
export type { Chat };
import type { Board } from "./api.ts";
import type { Ball } from "../../server/src/db/matches.ts";
export type { Ball };

// Five overs per side plus extras. The full eight-game rotation is tested against this cap.
export const gameLimit = 96;

export function follow(
  origin: string,
  receive: (ball: Ball) => void,
  status: (label: string) => void,
  onBoard?: (board: Board) => void,
  onChat?: (message: Chat) => void,
  savedCursor?: number,
  savedStart?: number,
) {
  let last: number | undefined;
  let boundary = 0;
  let closed = false;
  let offline = typeof window !== "undefined" && !window.navigator.onLine;
  let lookup: AbortController | undefined;
  let socket: WebSocket | undefined;
  let retry: ReturnType<typeof setTimeout>;
  let watchdog: ReturnType<typeof setTimeout>;
  let delay = 500;
  function reconnect() {
    if (closed || offline) return;
    clearTimeout(watchdog);
    status(savedCursor !== undefined ? "Offline" : "Reconnecting…");
    retry = setTimeout(connect, delay);
    delay = Math.min(8000, delay * 2);
  }
  async function connect() {
    try {
      if (last === undefined) {
        const controller = new AbortController();
        lookup = controller;
        const res = await fetch(origin + "/api/matches?include=gameStart", {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(5000),
          ]),
        });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (controller.signal.aborted) return;
        const match = data.matches.find((m: { id: string }) => m.id === "demo");
        if (!Number.isSafeInteger(match?.lastSeq)) throw Error();
        boundary = match.lastSeq;
        // Older installations saved only a suffix. Rebuild it if still in that game.
        const start = match.gameStartSeq;
        const partial =
          savedStart !== undefined && start != null && savedStart > start;
        const since = Number.isSafeInteger(start)
          ? start - 1
          : boundary - gameLimit;
        last =
          savedCursor !== undefined && savedCursor <= boundary && !partial
            ? savedCursor
            : Math.max(0, since, boundary - gameLimit);
        savedCursor = undefined;
      }
      if (closed || offline) return;
      const ws = new WebSocket(
        origin.replace(/^http/, "ws") + "/ws?matchId=demo&since=" + last,
      );
      socket = ws;
      ws.onopen = () => {
        if (ws === socket && last === 0) status("Waiting");
      };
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
        if (last >= boundary) status("Live");
        watch();
      };
      ws.onclose = ({ code }) => {
        if (ws !== socket) return;
        if (code === 1008) last = undefined;
        reconnect();
      };
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        reconnect();
    }
  }
  function disconnect() {
    offline = true;
    status("Offline");
    stop();
  }
  function resume() {
    if (!offline) return;
    offline = false;
    delay = 500;
    status("Reconnecting…");
    void connect();
  }
  function stop() {
    lookup?.abort();
    clearTimeout(retry);
    clearTimeout(watchdog);
    socket?.close();
    socket = undefined;
  }
  if (typeof window !== "undefined") {
    window.addEventListener("offline", disconnect);
    window.addEventListener("online", resume);
  }
  if (offline) status("Offline");
  else void connect();
  return () => {
    closed = true;
    stop();
    if (typeof window !== "undefined") {
      window.removeEventListener("offline", disconnect);
      window.removeEventListener("online", resume);
    }
  };
}

// GET, POST and the socket can deliver the same message in any order.
export function mergeChat(old: Chat[], incoming: Chat[]) {
  const messages = new Map([...old, ...incoming].map((row) => [row.id, row]));
  return [...messages.values()].sort((a, b) => b.id - a.id).slice(0, 50);
}

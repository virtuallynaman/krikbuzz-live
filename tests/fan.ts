import type { Chat } from "../server/src/chat.ts";
import type { Board } from "../server/src/db/predictions.ts";
import type { Ball } from "../server/src/db/matches.ts";

export function fan(origin: string, since: number) {
  const socket = new WebSocket(
    origin.replace(/^http/, "ws") + "/ws?matchId=demo&since=" + since,
  );
  const chats: Chat[] = [];
  const boards: Board[] = [];
  const events: Ball[] = [];
  const latencies: number[] = [];
  socket.onmessage = (e) => {
    const event = JSON.parse(e.data);
    if (event.type === "chat") {
      chats.push(event.message);
      return;
    }
    if (event.type === "leaderboard") {
      boards.push(event);
      return;
    }
    latencies.push(Date.now() - event.recordedAt);
    events.push(event);
  };
  return { socket, events, latencies, boards, chats };
}

import { useEffect, useState } from "react";
import { match, request } from "./api.ts";
import type { Ball } from "./feed.ts";
type Summary = {
  gameId: number;
  innings: number;
  headline: string;
  highlights: string[];
  ai: boolean;
  pending: boolean;
};
export function Recap({ ball, live }: { ball: Ball; live: boolean }) {
  const [summary, setSummary] = useState<Summary>();
  // Keep the last chase visible through the start of the next game.
  const completed =
    2 * (ball.gameId - 1) + ball.innings - Number(!ball.inningsEnded);
  useEffect(() => {
    if (!live || !completed) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load(attempt = 0) {
      try {
        const { summary } = await request<{ summary: Summary | null }>(
          match + "/summary",
        );
        if (!active) return;
        if (
          summary &&
          2 * (summary.gameId - 1) + summary.innings === completed
        ) {
          setSummary(summary);
          if (!summary.pending) return;
        }
      } catch {
        /* Keep this optional read independent of the live feed. */
      }
      if (active && attempt < 4)
        timer = setTimeout(() => load(attempt + 1), 1000 * 2 ** attempt);
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [completed, live]);
  if (!summary || 2 * (summary.gameId - 1) + summary.innings !== completed)
    return null;
  return (
    <details className="recap" key={completed}>
      <summary>
        {summary.ai ? "AI highlights" : "Innings recap"} ·{" "}
        {summary.gameId === ball.gameId ? "This game" : "Previous game"}
        <strong>{summary.headline}</strong>
      </summary>
      <ul>
        {summary.highlights.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </details>
  );
}

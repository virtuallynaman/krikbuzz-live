import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Account, useAccount } from "./account.tsx";
import { Predict, Leaderboard, Admin } from "./predictions.tsx";
import { request, message, match, type Board } from "./api.ts";
import { Ask, FanChat, useChat } from "./social.tsx";
import { follow, type Ball } from "./feed.ts";
import { addBall } from "./match.ts";
import { Scoreboard, Commentary } from "./scoreboard.tsx";
import { Icon } from "./icon.tsx";
import { readScore, saveScore } from "./offline.ts";
import { Recap } from "./Recap.tsx";
import { registerWorker, useReleaseUpdate } from "./pwa.ts";
import "./style.css";

const views = [
  ["feed", "Feed", "Commentary"],
  ["predict", "Predict", "Predictions"],
  ["ranks", "Ranks", "Leaderboard"],
  ["chat", "Chat", "Fan chat"],
  ["ask", "Ask", "Ask the Match"],
] as const;
type View = (typeof views)[number][0];

function MatchCentre() {
  const account = useAccount();
  const update = useReleaseUpdate();
  const session = account.session;
  const [board, setBoard] = useState<Board>();
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  function updateBoard(incoming: Board) {
    setBoard((old) =>
      !old || incoming.throughSeq >= old.throughSeq ? incoming : old,
    );
    setError("");
  }
  const [status, setStatus] = useState("Connecting…");
  const live = status === "Live";
  const chat = useChat(status);
  const [snapshot] = useState(() => (import.meta.env.PROD ? readScore() : []));
  const [feed, setFeed] = useState<Ball[]>(snapshot);
  useEffect(() => {
    if (import.meta.env.PROD && feed !== snapshot) saveScore(feed);
  }, [feed, snapshot]);
  const [view, setView] = useState<View>("feed");
  const [wide, setWide] = useState(
    () => matchMedia("(min-width: 56rem)").matches,
  );
  useEffect(() => {
    const media = matchMedia("(min-width: 56rem)");
    function resize() {
      setWide(media.matches);
    }
    media.addEventListener("change", resize);
    return () => media.removeEventListener("change", resize);
  }, []);
  useEffect(
    () =>
      follow(
        location.origin,
        (ball) => setFeed((old) => addBall(old, ball)),
        setStatus,
        updateBoard,
        chat.receive,
        snapshot[0]?.seq,
        snapshot.at(-1)?.seq,
      ),
    [chat.receive, snapshot],
  );
  const latest = feed[0];
  useEffect(() => {
    if (!live) return;
    let active = true;
    setError("");
    request<Board>(match + "/leaderboard")
      .then((data) => {
        if (active) updateBoard(data);
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
    };
  }, [live, latest?.gameId, refresh]);
  const visible = board?.gameId === latest?.gameId ? board : undefined;
  const admin = session?.user.role === "admin";
  const selected =
    wide && (view === "predict" || view === "ask") ? "feed" : view;
  return (
    <>
      {latest && (
        <a href="#sections" className="skip">
          Skip to match sections
        </a>
      )}
      <header>
        <div className="wrap top">
          <div className="brand">
            <img src="/ball.svg" width="40" height="32" alt="" />
            Krikbuzz <em>Live</em>
          </div>
          <Account account={account} offline={status === "Offline"} />
        </div>
      </header>
      <main>
        {update && (
          <div className="warning" role="status">
            An update is ready.{" "}
            <button onClick={() => location.reload()}>Reload app</button>
          </div>
        )}
        <Scoreboard feed={feed} status={status} />
        {latest && (
          <div className="wrap layout">
            <nav id="sections" aria-label="Match sections" tabIndex={-1}>
              {views.map(([id, short, name]) => {
                if (wide && (id === "predict" || id === "ask")) return null;
                const label = admin && id === "predict" ? "Admin" : short;
                return (
                  <button
                    key={id}
                    aria-pressed={selected === id}
                    aria-controls={id}
                    onClick={(event) => {
                      setView(id);
                      // A sticky section switch should show the start of the new panel.
                      const layout = event.currentTarget.closest(".layout");
                      if (layout && layout.getBoundingClientRect().top < 0)
                        layout.scrollIntoView();
                    }}
                  >
                    {wide && <Icon name={id} />}
                    {wide ? name : label}
                    {!wide && label !== "Admin" && (
                      <span className="sr"> · {name}</span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="primary-view">
              <div id="feed" hidden={selected !== "feed"}>
                <Recap ball={latest} live={live} />
                <Commentary feed={feed} />
              </div>
              <div id="ranks" hidden={selected !== "ranks"}>
                <Leaderboard
                  board={visible}
                  userId={session?.user.id}
                  error={error}
                  retry={() => setRefresh((n) => n + 1)}
                  live={live}
                />
              </div>
              <div id="chat" hidden={selected !== "chat"}>
                <FanChat
                  chat={chat}
                  visible={selected === "chat"}
                  live={live}
                  token={session?.token}
                  key={session?.user.id ?? "guest"}
                  login={() => account.open()}
                />
              </div>
            </div>
            <div className="side">
              <div id="predict" hidden={!wide && selected !== "predict"}>
                {admin ? (
                  <Admin token={session.token} live={live} />
                ) : (
                  <Predict
                    key={session?.user.id ?? "guest"}
                    ball={latest}
                    session={session}
                    live={live}
                    throughSeq={visible?.throughSeq}
                    login={() => account.open()}
                  />
                )}
              </div>
              <div id="ask" hidden={!wide && selected !== "ask"}>
                <Ask
                  visible={wide || selected === "ask"}
                  gameId={latest.gameId}
                  live={live}
                />
              </div>
            </div>
          </div>
        )}
      </main>
    </>
  );
}
registerWorker();
createRoot(document.getElementById("root")!).render(<MatchCentre />);

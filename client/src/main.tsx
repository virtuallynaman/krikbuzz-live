import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

function MatchCentre() {
  const [status, setStatus] = useState("Checking connection…");
  async function check() {
    setStatus("Checking connection…");
    try {
      const response = await fetch("/api/health", {
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok || (await response.json()).status !== "ok")
        throw Error();
      setStatus("Connected to the API. No match data yet.");
    } catch {
      setStatus("Unable to reach the match centre.");
    }
  }
  useEffect(() => {
    void check();
  }, []);
  return (
    <main>
      <header>
        Krikbuzz <em>Live</em>
      </header>
      <h1>Match centre</h1>
      <p role="status">{status}</p>
      <button onClick={check}>Check connection</button>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<MatchCentre />);

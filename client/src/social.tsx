import { useCallback, useEffect, useState, type FormEvent } from "react";
import { match, message, request } from "./api.ts";
import { mergeChat, type Chat } from "./feed.ts";

const chatPath = match + "/chat";
export function useChat(status: string) {
  const [rows, setRows] = useState<Chat[]>([]);
  const [notice, setNotice] = useState("Loading chat…");
  const [refresh, setRefresh] = useState(0);
  const receive = useCallback(
    (row: Chat) => setRows((old) => mergeChat(old, [row])),
    [],
  );
  useEffect(() => {
    if (status !== "Live") return;
    let active = true;
    setNotice("Loading chat…");
    request<{ messages: Chat[] }>(chatPath)
      .then(({ messages }) => {
        if (active) {
          setRows((old) => mergeChat(old, messages));
          setNotice("");
        }
      })
      .catch(() => {
        if (active) setNotice("Cannot load recent messages.");
      });
    return () => {
      active = false;
    };
  }, [status, refresh]);
  return { rows, receive, notice, retry: () => setRefresh((n) => n + 1) };
}

export function FanChat({
  chat,
  token,
  live,
}: {
  chat: ReturnType<typeof useChat>;
  token?: string;
  live: boolean;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!token || !draft.trim() || busy || !live) return;
    setBusy(true);
    setError("");
    try {
      const data = await request<{ message: Chat }>(chatPath, token, {
        text: draft.trim(),
      });
      chat.receive(data.message);
      setDraft("");
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>Fan chat</h2>
      {token ? (
        <form onSubmit={submit}>
          <label>
            Message
            <input
              maxLength={280}
              placeholder="Cheer for your side"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              readOnly={busy}
              required
            />
          </label>
          <div className="actions">
            <small>AI moderated · 5 per 10s</small>
            <button
              className="primary"
              disabled={busy || !live || !draft.trim()}
            >
              {busy ? "Checking…" : "Send"}
            </button>
          </div>
        </form>
      ) : (
        <p>Sign in to send a message.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {!live ? (
        <p>Reconnecting to chat…</p>
      ) : chat.notice ? (
        <p role="status">
          {chat.notice}{" "}
          {chat.notice !== "Loading chat…" && (
            <button onClick={chat.retry}>Retry</button>
          )}
        </p>
      ) : (
        !chat.rows.length && <p>No messages yet. Start the conversation.</p>
      )}
      <ol
        className="messages"
        aria-label="Latest messages first"
        aria-live="polite"
        aria-relevant="additions"
      >
        {chat.rows.map((row) => (
          <li key={row.id}>
            <b>{row.name}</b>{" "}
            <time dateTime={row.sentAt}>
              {new Date(row.sentAt).toLocaleTimeString([], {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </time>
            <div>{row.text}</div>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Ask() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function ask(text: string) {
    if (!text.trim() || busy) return;
    setQuestion(text);
    setBusy(true);
    setError("");
    setAnswer("");
    try {
      const data = await request<{ answer: string }>(
        match + "/ask",
        undefined,
        { question: text.trim() },
      );
      setAnswer(data.answer);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <h2>Ask the match</h2>
      <div className="choices">
        <button disabled={busy} onClick={() => ask("Who is the top scorer?")}>
          Top scorer
        </button>
        <button
          disabled={busy}
          onClick={() => ask("How many runs in the last over?")}
        >
          Last over
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(question);
        }}
      >
        <label>
          Question
          <input
            maxLength={240}
            placeholder="What’s the target?"
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value);
              setAnswer("");
              setError("");
            }}
            readOnly={busy}
            required
          />
        </label>
        <div className="actions">
          <small>From this game’s deliveries</small>
          <button className="primary" disabled={busy || !question.trim()}>
            Ask
          </button>
        </div>
      </form>
      <p role="status">{busy ? "Checking match data…" : answer}</p>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

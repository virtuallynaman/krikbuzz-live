import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { match, message, request } from "./api.ts";
import { mergeChat, type Chat } from "./feed.ts";
import { Icon } from "./icon.tsx";

import { QuestionForm } from "./VoiceControls.tsx";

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

function Pending({ busy, children }: { busy: boolean; children: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) {
      setSlow(false);
      return;
    }
    const timer = setTimeout(() => setSlow(true), 2500);
    return () => clearTimeout(timer);
  }, [busy]);
  return (
    <p role="status">
      {busy &&
        (slow ? "Still working. This can take a few seconds…" : children)}
    </p>
  );
}

export function FanChat({
  chat,
  visible,
  token,
  live,
  login,
}: {
  chat: ReturnType<typeof useChat>;
  visible: boolean;
  token?: string;
  live: boolean;
  login: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The oldest message can disappear as a new one arrives, so scrollHeight
  // alone can't tell how far the message being read has moved.
  const list = useRef<HTMLOListElement>(null);
  const anchor = useRef<{ row: HTMLElement; offset: number } | null>(null);
  function rememberPosition() {
    const box = list.current;
    if (!box?.clientHeight) return;
    const row =
      box.scrollTop > 0 &&
      Array.from(box.children).find(
        (el) =>
          el instanceof HTMLElement &&
          el.offsetTop + el.offsetHeight > box.scrollTop,
      );
    anchor.current =
      row instanceof HTMLElement
        ? { row, offset: row.offsetTop - box.scrollTop }
        : null;
  }
  useLayoutEffect(() => {
    if (!visible) return;
    const saved = anchor.current;
    if (saved && list.current && saved.row.isConnected)
      list.current.scrollTop = saved.row.offsetTop - saved.offset;
    rememberPosition();
  }, [chat.rows, visible]);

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
      <div className="heading">
        <h2>Fan chat</h2>
        <span>Newest first</span>
      </div>
      {token ? (
        <>
          <form onSubmit={submit} className="composer">
            <input
              aria-label="Message"
              maxLength={280}
              placeholder="Cheer for your side"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setError("");
              }}
              readOnly={busy}
              required
            />
            <button
              className="primary"
              disabled={busy || !live || !draft.trim()}
            >
              Send
            </button>
          </form>
          <small>AI moderated · 5 attempts per 10 seconds</small>
          <Pending busy={busy}>Checking your message…</Pending>
        </>
      ) : (
        <p>
          <button className="link" onClick={login}>
            Log in
          </button>{" "}
          to send a message.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!live ? (
        <p>Chat will resume with live scores.</p>
      ) : chat.notice ? (
        <p role="status">
          {chat.notice}{" "}
          {chat.notice !== "Loading chat…" && (
            <button className="link" onClick={chat.retry}>
              Retry
            </button>
          )}
        </p>
      ) : (
        !chat.rows.length && (
          <p className="empty">No messages yet. Start the conversation.</p>
        )
      )}
      <ol
        className="messages"
        ref={list}
        tabIndex={chat.rows.length ? 0 : undefined}
        onScroll={rememberPosition}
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

export function Ask({
  gameId,
  live,
  visible,
}: {
  gameId: number;
  live: boolean;
  visible: boolean;
}) {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<{ game: number; text: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function ask(text: string) {
    if (!text.trim() || busy || !live) return;
    setQuestion(text);
    setBusy(true);
    setError("");
    setAnswer(undefined);
    try {
      const data = await request<{ answer: string }>(
        match + "/ask",
        undefined,
        { question: text.trim() },
      );
      setAnswer({ game: gameId, text: data.answer });
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel ask">
      <h2>
        <Icon name="ask" />
        Ask the Match
      </h2>
      <p>Answers from this game’s deliveries.</p>
      <div className="prompts">
        <button
          disabled={busy || !live}
          onClick={() => ask("Who is the top scorer?")}
        >
          Top scorer
        </button>
        <button
          disabled={busy || !live}
          onClick={() => ask("How many runs in the last over?")}
        >
          Last over
        </button>
      </div>
      <QuestionForm
        ask={ask}
        busy={busy}
        enabled={live && visible && !busy}
        draft={question}
        answer={answer?.game === gameId ? answer.text : undefined}
        setDraft={(text) => {
          setQuestion(text);
          setAnswer(undefined);
          setError("");
        }}
      />
      <Pending busy={busy}>Checking match data…</Pending>
      <p className="answer" role="status">
        {answer &&
          (answer.game === gameId
            ? answer.text
            : "A new game has started. Ask again for the latest answer.")}
      </p>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

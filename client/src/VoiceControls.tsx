import { useEffect, useRef, useState } from "react";
import { Icon } from "./icon.tsx";
import { dictate, recognizer } from "./voice.ts";

export function QuestionForm({
  ask,
  busy,
  enabled,
  draft,
  answer,
  setDraft,
}: {
  ask: (text: string) => void;
  busy: boolean;
  enabled: boolean;
  draft: string;
  answer?: string;
  setDraft: (text: string) => void;
}) {
  const Engine = recognizer(window);
  const [mode, setMode] = useState<"listen" | "speak">();
  const [note, setNote] = useState("");
  const dictated = useRef<string | undefined>(undefined);
  const stop = useRef<() => void>(() => {});
  useEffect(() => {
    function cancel() {
      stop.current();
    }
    if (!enabled || draft !== dictated.current) setNote("");
    dictated.current = undefined;
    document.addEventListener("visibilitychange", cancel);
    return () => {
      document.removeEventListener("visibilitychange", cancel);
      cancel();
    };
  }, [enabled, draft, answer]);

  function listen() {
    if (!Engine) return;
    if (mode === "listen") return stop.current();
    stop.current();
    setMode("listen");
    setNote("Listening…");
    stop.current = dictate(Engine, (message, text) => {
      setMode(undefined);
      setNote(message);
      dictated.current = text;
      if (text) setDraft(text);
    });
  }
  function speak() {
    if (!answer) return;
    if (mode === "speak") return stop.current();
    stop.current();
    setMode("speak");
    setNote("");
    try {
      const speech = new SpeechSynthesisUtterance(answer);
      speech.lang = "en-IN";
      stop.current = () => {
        speech.onend = speech.onerror = null;
        setMode(undefined);
        speechSynthesis.cancel();
      };
      speech.onend = () => setMode(undefined);
      speech.onerror = () => {
        setMode(undefined);
        setNote("Playback unavailable on this device.");
      };
      speechSynthesis.speak(speech);
    } catch {
      setMode(undefined);
      setNote("Playback unavailable on this device.");
    }
  }
  const listening = mode === "listen";
  const label = listening ? "Stop listening" : "Dictate question";
  return (
    <>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          ask(draft);
        }}
      >
        <div className="question-field">
          <input
            aria-label="Question"
            maxLength={240}
            placeholder="What’s the target?"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            readOnly={busy}
            required
          />
          {Engine && (
            <button
              type="button"
              className="plain microphone"
              disabled={!enabled}
              onClick={listen}
              title={label}
              aria-label={label}
              aria-describedby="speech-info"
            >
              <Icon name={listening ? "stop" : "mic"} />
            </button>
          )}
        </div>
        <button className="primary" disabled={!enabled || !draft.trim()}>
          Ask
        </button>
      </form>
      <small id="speech-info">
        {Engine
          ? "Your browser may send audio to its speech service."
          : "Voice input unavailable in this browser."}
      </small>
      <p role="status" className={listening ? "listening" : undefined}>
        {note}
      </p>
      {answer && window.speechSynthesis && window.SpeechSynthesisUtterance && (
        <button className="plain" onClick={speak}>
          {mode === "speak" ? "Stop" : "Read aloud"}
        </button>
      )}
    </>
  );
}

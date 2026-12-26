import { useEffect, useRef, useState } from "react";
import { Icon } from "./icon.tsx";
import { dictate, recognizer } from "./voice.ts";

export function Voice({
  enabled,
  draft,
  answer,
  setDraft,
}: {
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
  return (
    <>
      <div className="voice">
        {Engine ? (
          <button
            className="plain"
            disabled={!enabled}
            onClick={listen}
            aria-describedby="speech-info"
          >
            <Icon name="mic" />
            {mode === "listen" ? "Cancel" : "Dictate"}
          </button>
        ) : (
          <small>Voice input unavailable in this browser.</small>
        )}
        {answer &&
          window.speechSynthesis &&
          window.SpeechSynthesisUtterance && (
            <button className="plain" onClick={speak}>
              {mode === "speak" ? "Stop" : "Read aloud"}
            </button>
          )}
      </div>
      {Engine && (
        <small id="speech-info">
          Your browser may send audio to its speech service.
        </small>
      )}
      <p role="status">{note}</p>
    </>
  );
}

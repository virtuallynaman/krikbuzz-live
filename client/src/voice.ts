// Some browsers still expose only the prefixed constructor.
type Recognition = {
  lang: string;
  start(): void;
  abort(): void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  onresult: (event: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
};
type Constructor = new () => Recognition;
export function recognizer(
  scope: Window & {
    SpeechRecognition?: Constructor;
    webkitSpeechRecognition?: Constructor;
  },
) {
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

export function dictate(
  Engine: Constructor,
  done: (note: string, text?: string) => void,
) {
  let active = true;
  let mic: Recognition | undefined;
  function finish(note: string, text?: string) {
    if (!active) return;
    active = false;
    clearTimeout(timer);
    try {
      mic?.abort();
    } catch {
      /* Already closed by the browser. */
    }
    done(note, text);
  }
  const missed = "No speech detected. Try again or type your question.";
  const denied =
    "Microphone blocked. Check site permissions or type your question.";
  const failed = "Voice input unavailable. Try typing instead.";
  const timer = setTimeout(() => finish(missed), 20000);
  try {
    mic = new Engine();
    mic.lang = "en-IN";
    mic.onresult = ({ results }) => {
      const text = results[0]?.[0]?.transcript.trim();
      if (!text) finish(missed);
      else if (text.length > 240)
        finish("Try a shorter question (240 characters maximum).");
      else finish("Review your question, then press Ask.", text);
    };
    mic.onerror = ({ error }) =>
      finish(
        ["not-allowed", "service-not-allowed"].includes(error)
          ? denied
          : error === "no-speech"
            ? missed
            : error === "audio-capture"
              ? "No working microphone found. You can still type."
              : error === "network"
                ? "Speech service unreachable. Try again or type."
                : failed,
      );
    mic.onend = () => finish(missed);
    mic.start();
  } catch (error) {
    finish(
      error instanceof Error && error.name === "NotAllowedError"
        ? denied
        : failed,
    );
  }
  return () => finish("");
}

import { it, expect, vi } from "vitest";
import { dictate } from "../client/src/voice.ts";
class Mic {
  lang = "";
  start() {}
  abort = vi.fn();
  onresult!: (e: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror!: (e: { error: string }) => void;
  onend!: () => void;
  constructor() {
    mic = this;
  }
}
let mic: Mic;
it("accepts only one editable voice draft and ignores late results", () => {
  const done = vi.fn();
  dictate(Mic, done);
  mic.onresult({ results: [[{ transcript: " Score? " }]] });
  mic.onend();
  expect(done).toHaveBeenCalledExactlyOnceWith(expect.any(String), "Score?");
  const cancel = dictate(Mic, done);
  cancel();
  mic.onresult({ results: [[{ transcript: "late" }]] });
  expect(done).toHaveBeenCalledTimes(2);
  expect(mic.abort).toHaveBeenCalledOnce();
});
it("keeps typed text after denial, timeout, overlong results and start failure", () => {
  vi.useFakeTimers();
  try {
    const done = vi.fn();
    dictate(Mic, done);
    mic.onerror({ error: "not-allowed" });
    expect(done.mock.calls[0][0]).toMatch(/permissions/);
    dictate(Mic, done);
    vi.advanceTimersByTime(20000);
    dictate(Mic, done);
    mic.onresult({ results: [[{ transcript: "a".repeat(241) }]] });
    dictate(
      class extends Mic {
        start() {
          throw Error();
        }
      },
      done,
    );
    expect(
      done.mock.calls.map(([note, text]) => !!note && text === undefined),
    ).toEqual([true, true, true, true]);
  } finally {
    vi.useRealTimers();
  }
});

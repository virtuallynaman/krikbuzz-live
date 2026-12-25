import { expect, it, vi } from "vitest";
import type { Database } from "../server/src/db/database.ts";
import {
  cloudflare,
  createInference,
  model,
} from "../server/src/ai/provider.ts";

const config = { account: "a".repeat(32), token: "private" };
const pool = {
  query: async () => ({ rows: [{ day: "2026-12-25" }] }),
} as unknown as Database;
it("requires explicit free-only configuration", async () => {
  const env = {
    CLOUDFLARE_ACCOUNT_ID: config.account,
    CLOUDFLARE_API_TOKEN: config.token,
  };
  expect(cloudflare(env)).toBeUndefined();
  expect(cloudflare({ ...env, CLOUDFLARE_FREE_CONFIRMED: "true" })).toEqual(
    config,
  );
  const send = vi.fn();
  await expect(
    createInference(pool, undefined, send)("chat", "test"),
  ).rejects.toThrow();
  expect(send).not.toHaveBeenCalled();
});
it("uses a bounded Gemma request and parses only JSON", async () => {
  const ai = createInference(pool, config, async (url, options) => {
    expect(url).toBe(
      "https://api.cloudflare.com/client/v4/accounts/" +
        config.account +
        "/ai/run/" +
        model,
    );
    expect(options?.redirect).toBe("error");
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(options?.body))).toEqual({
      messages: [{ role: "user", content: "delivery" }],
      max_completion_tokens: 96,
      chat_template_kwargs: { enable_thinking: false },
    });
    return Response.json({
      result: { response: '{"lines":["first","second"]}' },
    });
  });
  expect(await ai("commentary", "delivery")).toEqual({
    lines: ["first", "second"],
  });
});
it("propagates abort through the request without retries", async () => {
  const timeout = vi
    .spyOn(AbortSignal, "timeout")
    .mockReturnValue(AbortSignal.abort());
  try {
    const send = vi.fn<typeof fetch>(async (_, options) => {
      options!.signal!.throwIfAborted();
      return Response.json({});
    });
    await expect(
      createInference(pool, config, send)("ask", "test"),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(send).toHaveBeenCalledTimes(1);
    expect(timeout).toHaveBeenCalledWith(6000);
  } finally {
    timeout.mockRestore();
  }
});
it("rejects failed envelopes, prose, server errors and missing output", async () => {
  for (const r of [
    Response.json({
      success: false,
      result: { response: '{"decision":"allow"}' },
    }),
    Response.json({ result: { response: "allow" } }),
    new Response(null, { status: 500 }),
    Response.json({ result: {} }),
  ]) {
    await expect(
      createInference(pool, config, async () => r)("chat", "test"),
    ).rejects.toThrow();
  }
});

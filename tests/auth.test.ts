import { it, expect } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { issueToken, signingKey, subject } from "../server/src/auth.ts";

it("accepts a signed bearer subject and rejects tampered, expired, unrelated and malformed tokens", async () => {
  const key = randomBytes(32),
    id = randomUUID();
  const token = await issueToken(id, key);
  expect(await subject("bearer " + token, key)).toBe(id);
  for (const invalid of [
    undefined,
    "",
    "Basic " + token,
    token,
    "Bearer x",
    "Bearer " + token + "bad",
    "Bearer " + (await issueToken(id, key, "-1s")),
    "Bearer " + (await issueToken(id, randomBytes(32))),
  ]) {
    expect(await subject(invalid, key)).toBeUndefined();
  }
});
it("requires a 32-byte hex signing key when configured", () => {
  expect(() => signingKey("example")).toThrow();
  const bytes = randomBytes(32);
  expect(signingKey(bytes.toString("hex"))).toEqual(bytes);
});

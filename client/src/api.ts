export type { User } from "../../server/src/auth.ts";
export type { Prediction, Board } from "../../server/src/db/predictions.ts";

export const match = "/api/matches/demo";

export async function request<T>(
  path: string,
  token?: string,
  body?: unknown,
  gameId?: number,
): Promise<T> {
  const response = await fetch(path, {
    signal: AbortSignal.timeout(8000),
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(gameId !== undefined ? { "X-Game-Id": String(gameId) } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error ?? "Request failed.");
  return data;
}
export function message(error: unknown) {
  return error instanceof Error && error.name === "Error"
    ? error.message
    : "Connection failed. Please try again.";
}

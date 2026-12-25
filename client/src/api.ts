export type { User } from "../../server/src/auth.ts";
export type { Prediction, Board } from "../../server/src/db/predictions.ts";

export const match = "/api/matches/demo";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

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
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    if (response.status === 429 && path.endsWith("/chat"))
      throw new ApiError(
        429,
        "Five messages per 10 seconds. Wait 10 seconds before sending again.",
      );
    throw new ApiError(
      response.status,
      data?.error ?? "Service unavailable. Please try again.",
    );
  }
  const data = await response.json();
  return data;
}
export function message(error: unknown) {
  if (error instanceof Error && error.name === "TimeoutError")
    return "Request timed out. Check for updates before trying again.";
  return error instanceof ApiError
    ? error.message
    : "Connection failed. Please try again.";
}

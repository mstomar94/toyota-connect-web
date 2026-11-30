/** Preserve backend error categories so the UI can distinguish expiry and uncertain writes. */
export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
    public unknownOutcome = false,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

let csrfToken = "";

/** Retain only the gateway anti-CSRF token in memory; Toyota credentials never enter the browser transport. */
export function setCsrfToken(value: string) {
  csrfToken = value;
}

/** Same-origin requests allow effect cleanup before dispatch and never handle Toyota access or refresh tokens. */
export async function request<T>(
  path: string,
  {
    body,
    signal,
    method = "GET",
  }: { body?: unknown; signal?: AbortSignal; method?: string } = {},
): Promise<T> {
  // StrictMode disposes and replays mount effects in one turn; skip work whose scope already ended.
  await Promise.resolve();
  signal?.throwIfAborted();
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      signal,
      headers: {
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(method !== "GET" ? { "X-CSRF-Token": csrfToken } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(
      "GATEWAY_UNREACHABLE",
      "The local gateway is unavailable. Start it and try again.",
      0,
    );
  }
  let data;
  try {
    data = await response.json();
  } catch {
    throw new ApiError(
      "GATEWAY_FORMAT",
      "The gateway did not return a valid JSON response.",
      response.status,
    );
  }
  // A response that outlives its vehicle/account scope must have no global session side effects.
  signal?.throwIfAborted();
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/api/auth/"))
      window.dispatchEvent(new Event("toyota-session-expired"));
    throw new ApiError(
      data.error?.code || "BACKEND_ERROR",
      data.error?.message || "The Toyota request failed.",
      response.status,
      data.error?.unknownOutcome === true,
    );
  }
  return data as T;
}

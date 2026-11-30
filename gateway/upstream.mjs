import { GatewayError } from "./session.mjs";

/** Exact production hostnames observed in this APK; redirects and arbitrary URL forwarding are refused. */
export const UPSTREAM_HOSTS = new Set([
  "oneapi.telematicsct.in",
  "login.toyotaidentity.in",
]);

/** Bounded verified-TLS HTTP transport; non-idempotent requests are never retried. */
export async function upstreamJson(
  url,
  {
    method = "GET",
    headers = {},
    body,
    signal,
    timeoutMs = 20_000,
    fetchImpl = fetch,
    write = false,
    authorizationRedirect = false,
  } = {},
) {
  const target = new URL(url);
  if (
    target.protocol !== "https:" ||
    !UPSTREAM_HOSTS.has(target.hostname) ||
    target.port ||
    target.username ||
    target.password
  )
    throw new GatewayError(
      "UPSTREAM_NOT_ALLOWED",
      "Upstream target is not allowlisted.",
      400,
    );
  const timeout = AbortSignal.timeout(Math.min(timeoutMs, 60_000));
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const responseError = (code, message) =>
    new GatewayError(
      write ? "UNKNOWN_OUTCOME" : code,
      write
        ? "The dispatched write did not return a reliable response. Its outcome is unknown; it was not retried."
        : message,
      502,
      { unknownOutcome: write },
    );
  let response;
  try {
    response = await fetchImpl(target, {
      method,
      headers,
      body,
      signal: combined,
      redirect: "manual",
    });
  } catch (error) {
    if (write)
      throw new GatewayError(
        "UNKNOWN_OUTCOME",
        "The request did not return a reliable result. Check its outcome before deciding whether to try again. It was not retried.",
        504,
        { unknownOutcome: true },
      );
    if (signal?.aborted)
      throw new GatewayError("CANCELLED", "The request was cancelled.", 499);
    if (timeout.aborted || error?.name === "TimeoutError")
      throw new GatewayError(
        "UPSTREAM_TIMEOUT",
        "Toyota did not respond within the request timeout.",
        504,
      );
    throw new GatewayError(
      "UPSTREAM_UNREACHABLE",
      "The configured Toyota service could not be reached. Check DNS and network access.",
      502,
    );
  }
  if (response.status >= 300 && response.status < 400) {
    if (authorizationRedirect)
      return {
        status: response.status,
        ok: false,
        data: null,
        location: response.headers.get("location"),
      };
    throw responseError(
      "UPSTREAM_REDIRECT",
      "Toyota redirected this API request; the destination was not followed.",
    );
  }
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > 4 * 1024 * 1024)
    throw responseError(
      "RESPONSE_TOO_LARGE",
      "Toyota returned a response larger than this operation supports.",
    );
  // Count streamed bytes before JSON parsing so an unbounded upstream body cannot exhaust memory.
  let buffer = "";
  let bytes = 0;
  const decoder = new TextDecoder();
  try {
    if (response.body)
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > 4 * 1024 * 1024)
          throw responseError(
            "RESPONSE_TOO_LARGE",
            "Toyota returned a response larger than this operation supports.",
          );
        buffer += decoder.decode(chunk, { stream: true });
      }
  } catch (error) {
    if (error instanceof GatewayError) throw error;
    throw new GatewayError(
      write ? "UNKNOWN_OUTCOME" : "UPSTREAM_READ_FAILED",
      write
        ? "The response was interrupted. The write outcome is unknown; it was not retried."
        : "Toyota’s response was interrupted.",
      502,
      { unknownOutcome: write },
    );
  }
  buffer += decoder.decode();
  let data = null;
  if (buffer.trim()) {
    try {
      data = JSON.parse(buffer);
    } catch {
      throw responseError(
        "UPSTREAM_FORMAT",
        "Toyota returned a non-JSON response for a JSON operation.",
      );
    }
  }
  return { status: response.status, ok: response.ok, data };
}

/** Keep authentication and personally identifying fields out of exported diagnostic reports. */
export function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, field]) => [
        key,
        /token|secret|password|authorization|cookie|authid|email|phone|guid|vin|latitude|longitude/i.test(
          key,
        )
          ? "[redacted]"
          : redact(field),
      ]),
    );
  return value;
}

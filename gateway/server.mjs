import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.mjs";
import { ToyotaAuth } from "./auth.mjs";
import { GatewayError, SessionStore, constantEqual } from "./session.mjs";
import { executeOperation, operationCatalog } from "./operations.mjs";
import { upstreamJson } from "./upstream.mjs";

const COOKIE = "toyota_session";
const DIST = fileURLToPath(new URL("../dist", import.meta.url));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
  ".png": "image/png",
  ".ttf": "font/ttf",
  ".svg": "image/svg+xml",
};

/** Request bodies are bounded and never logged; credentials remain transient server input. */
async function readJson(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64 * 1024)
      throw new GatewayError(
        "BODY_TOO_LARGE",
        "Request body is too large.",
        413,
      );
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new GatewayError("INVALID_JSON", "Request body must be JSON.", 400);
  }
}

/** JSON responses are never cached, and carry only explicitly selected public session information. */
function json(response, status, value) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(value));
}

/** The gateway binds loopback only, using same-origin cookies and operation allowlists. */
export function createGateway(
  config,
  {
    store = new SessionStore(),
    auth = new ToyotaAuth(config),
    transport = upstreamJson,
  } = {},
) {
  const attempts = new Map();
  return http.createServer(async (request, response) => {
    let session = null;
    /** Renew only the remaining store deadline at response time, including recoverable upstream failures. */
    function send(status, value) {
      if (session) {
        const maxAge = Math.max(
          0,
          Math.floor((session.lastUsed + store.ttl - store.now()) / 1000),
        );
        response.setHeader(
          "Set-Cookie",
          `${COOKIE}=${session.id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`,
        );
      }
      json(response, status, value);
    }
    const controller = new AbortController();
    response.on("close", () => {
      if (!response.writableEnded) controller.abort();
    });
    try {
      const url = new URL(request.url || "/", "http://127.0.0.1");
      if (!url.pathname.startsWith("/api/")) {
        await serveStatic(url.pathname, response);
        return;
      }
      if (url.pathname === "/api/health" && request.method === "GET") {
        send(200, {
          mode: "live",
          ready: config.ready,
          writesEnabled: false,
        });
        return;
      }
      if (url.pathname === "/api/catalog" && request.method === "GET") {
        send(200, operationCatalog());
        return;
      }
      const cookie = (request.headers.cookie || "")
        .split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith(COOKIE + "="))
        ?.slice(COOKIE.length + 1);
      session = (cookie && store.get(cookie)) || null;
      if (!session) {
        if (request.method !== "GET" || url.pathname !== "/api/session")
          throw new GatewayError(
            "SESSION_EXPIRED",
            "Open the app again to establish a local gateway session.",
            401,
          );
        session = store.create();
      }
      if (request.method === "GET" && url.pathname === "/api/session") {
        if (
          session.tokens &&
          session.tokens.expiresAt <= Date.now() &&
          !session.tokens.refreshToken
        )
          store.clear(session);
        send(200, {
          authenticated: Boolean(session.tokens),
          csrfToken: session.csrf,
          expiresAt: session.tokens?.expiresAt || null,
          profile: session.profile,
          writesEnabled: false,
          configuration: { ready: config.ready, issues: config.issues },
          source: config.source,
        });
        return;
      }
      if (request.method !== "POST")
        throw new GatewayError(
          "METHOD_NOT_ALLOWED",
          "This gateway route does not support that method.",
          405,
        );
      if (
        !config.origins.has(request.headers.origin) ||
        !constantEqual(session.csrf, request.headers["x-csrf-token"])
      )
        throw new GatewayError(
          "CSRF_REJECTED",
          "The request origin or anti-CSRF token is invalid.",
          403,
        );
      const input = await readJson(request);
      if (!input || typeof input !== "object" || Array.isArray(input))
        throw new GatewayError(
          "INVALID_BODY",
          "The request body must be a JSON object.",
          400,
        );
      if (
        url.pathname === "/api/auth/start" ||
        url.pathname === "/api/auth/continue"
      ) {
        const now = Date.now();
        const recent = (attempts.get(session.id) || []).filter(
          (time) => time > now - 60_000,
        );
        if (recent.length >= 12)
          throw new GatewayError(
            "AUTH_RATE_LIMIT",
            "Too many sign-in steps. Wait a minute before trying again.",
            429,
          );
        attempts.set(session.id, [...recent, now]);
        const result = url.pathname.endsWith("/start")
          ? await auth.start(session, controller.signal)
          : await auth.answer(session, input.values, controller.signal);
        send(200, result);
        return;
      }
      if (url.pathname === "/api/auth/logout") {
        const revokeToken =
          session.tokens?.refreshToken || session.tokens?.accessToken;
        // Clear locally even when provider revocation is unreachable; do not retain credentials for retry.
        store.clear(session);
        let revoked = false;
        if (revokeToken) {
          try {
            revoked = await auth.revoke(revokeToken, controller.signal);
          } catch {
            revoked = false;
          }
        }
        send(200, {
          localSessionCleared: true,
          providerRevoked: revoked,
        });
        return;
      }
      const match = /^\/api\/operations\/([a-z0-9-]+)$/.exec(url.pathname);
      if (!match)
        throw new GatewayError("NOT_FOUND", "Gateway route not found.", 404);
      if (!session.tokens)
        throw new GatewayError(
          "UNAUTHENTICATED",
          "Sign in to Toyota before reading account or vehicle data.",
          401,
        );
      const data = await executeOperation(
        match[1],
        input,
        session,
        config,
        auth,
        { signal: controller.signal, transport },
      );
      send(200, data);
    } catch (error) {
      if (response.destroyed || response.writableEnded) return;
      const known = error instanceof GatewayError;
      send(known ? error.status : 500, {
        error: {
          code: known ? error.code : "GATEWAY_ERROR",
          message: known
            ? error.message
            : "The gateway could not complete this request.",
          unknownOutcome: known && error.details?.unknownOutcome === true,
        },
      });
    }
  });
}

/** Production preview serves only compiled UI files; credentials, evidence and source paths are unreachable. */
async function serveStatic(pathname, response) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    throw new GatewayError("INVALID_PATH", "Invalid asset path.", 400);
  }
  const path = resolve(DIST, `.${decoded === "/" ? "/index.html" : decoded}`);
  if (
    !path.startsWith(DIST + sep) ||
    !/\.(html|js|css|webp|png|ttf|svg)$/.test(path)
  )
    throw new GatewayError("NOT_FOUND", "Asset not found.", 404);
  let content;
  try {
    if (!(await stat(path)).isFile()) throw new Error();
    content = await readFile(path);
  } catch {
    throw new GatewayError(
      "NOT_FOUND",
      "Build the UI before using the gateway production preview.",
      404,
    );
  }
  response.writeHead(200, {
    "Content-Type": MIME[extname(path)] || "application/octet-stream",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "Cache-Control":
      extname(path) === ".html" ? "no-store" : "public, max-age=3600",
  });
  response.end(content);
}

/** Importing the module for isolated integration tests never starts a real listener. */
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const config = await loadConfig();
  const server = createGateway(config);
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  const port = Number(process.env.GATEWAY_PORT || 5174);
  server.listen(port, "127.0.0.1", () =>
    console.log(
      `Toyota live gateway: http://127.0.0.1:${port} · writes disabled`,
    ),
  );
}

import { randomBytes, timingSafeEqual } from "node:crypto";

/** API-facing error with a stable code; credentials and upstream payloads are never attached. */
export class GatewayError extends Error {
  constructor(code, message, status = 502, details = {}) {
    super(message);
    this.name = "GatewayError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** Compare CSRF values without leaking token prefixes through a variable-time comparison. */
export function constantEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Invalidate identity before clearing data so late login/read completions cannot restore an older account. */
export function clearAuthentication(session) {
  session.epoch = (session.epoch || 0) + 1;
  session.authController?.abort();
  session.authController = null;
  session.tokens = null;
  session.auth = null;
  session.authAttempt = null;
  session.refreshing = null;
  session.profile = null;
  session.guid = null;
  session.vehicles.clear();
}

/** Single-process, memory-only sessions deliberately disappear on gateway restart. */
export class SessionStore {
  #sessions = new Map();
  constructor({ now = Date.now, ttl = 30 * 60_000, maxSessions = 100 } = {}) {
    this.now = now;
    this.ttl = ttl;
    this.maxSessions = maxSessions;
  }

  /** Issue opaque HttpOnly-cookie identity and a separate anti-CSRF value. */
  create() {
    this.sweep();
    if (this.#sessions.size >= this.maxSessions)
      throw new GatewayError(
        "CAPACITY",
        "Too many local sessions. Close unused sessions and retry.",
        503,
      );
    const session = {
      id: randomBytes(32).toString("hex"),
      csrf: randomBytes(32).toString("hex"),
      lastUsed: this.now(),
      epoch: 0,
      tokens: null,
      auth: null,
      authAttempt: null,
      authController: null,
      profile: null,
      vehicles: new Map(),
      refreshing: null,
    };
    this.#sessions.set(session.id, session);
    return session;
  }

  /** Reject expired identities and renew the idle deadline only for a valid session. */
  get(id) {
    this.sweep();
    const session = this.#sessions.get(id);
    if (session) session.lastUsed = this.now();
    return session || null;
  }

  /** Clear authentication without retaining a refresh token after failure or explicit logout. */
  clear(session) {
    clearAuthentication(session);
  }

  /** Remove idle sessions without timers that could retain credentials after shutdown. */
  sweep() {
    for (const [id, value] of this.#sessions)
      if (this.now() - value.lastUsed > this.ttl) {
        clearAuthentication(value);
        this.#sessions.delete(id);
      }
  }
}

/** Share refresh per session; retain credentials after recoverable failures and discard completions from an old identity. */
export async function ensureToken(
  session,
  refresh,
  { now = Date.now, force = false } = {},
) {
  if (!session.tokens)
    throw new GatewayError(
      "UNAUTHENTICATED",
      "Sign in to Toyota to continue.",
      401,
    );
  if (!force && session.tokens.expiresAt > now() + 30_000)
    return session.tokens.accessToken;
  if (!session.tokens.refreshToken) {
    clearAuthentication(session);
    throw new GatewayError(
      "SESSION_EXPIRED",
      "Your Toyota session expired. Sign in again.",
      401,
    );
  }
  if (!session.refreshing) {
    const previous = session.tokens;
    const pending = Promise.resolve()
      .then(() => refresh(previous.refreshToken))
      .then((tokens) => {
        if (session.tokens !== previous)
          throw new GatewayError(
            "SESSION_CHANGED",
            "Session changed while refreshing. Sign in again.",
            409,
          );
        session.tokens = tokens;
        return tokens.accessToken;
      })
      .catch((error) => {
        if (session.tokens !== previous)
          throw new GatewayError(
            "SESSION_CHANGED",
            "Session changed while refreshing. Its result was discarded.",
            409,
          );
        // Only an explicit credential rejection warrants destroying the retained refresh token.
        if (error instanceof GatewayError && error.code === "SESSION_EXPIRED")
          clearAuthentication(session);
        throw error;
      })
      .finally(() => {
        if (session.refreshing === pending) session.refreshing = null;
      });
    session.refreshing = pending;
  }
  return session.refreshing;
}

/** Permit only a VIN returned in this account's live vehicle-list response. */
export function authorizedVehicle(session, vin) {
  if (typeof vin !== "string" || !session.vehicles.has(vin))
    throw new GatewayError(
      "VEHICLE_FORBIDDEN",
      "Select a vehicle returned by your Toyota account.",
      403,
    );
  return session.vehicles.get(vin);
}

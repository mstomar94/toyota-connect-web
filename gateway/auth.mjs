import { clearAuthentication, GatewayError } from "./session.mjs";
import { upstreamJson } from "./upstream.mjs";

const GUID_CLAIM = "https://www.toyotaconnected.co.in/claims/guid";
const OTP_GRANT = "http://auth0.com/oauth/grant-type/passwordless/otp";

/** Read account metadata only from a token received directly from Toyota's TLS token endpoint. */
export function accountClaims(tokens) {
  const token = tokens.idToken || tokens.accessToken;
  let claims;
  try {
    claims = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString("utf8"),
    );
  } catch {
    throw new GatewayError(
      "TOKEN_FORMAT",
      "Toyota returned a token whose account metadata could not be read.",
      502,
    );
  }
  const custom =
    typeof claims[GUID_CLAIM] === "string" ? claims[GUID_CLAIM].trim() : "";
  const guid =
    custom || (typeof claims.sub === "string" ? claims.sub.trim() : "");
  if (!guid)
    throw new GatewayError(
      "ACCOUNT_SUBJECT",
      "Toyota did not provide an account identifier. Registration is not performed by this client.",
      502,
    );
  return {
    guid,
    profile: {
      name: typeof claims.name === "string" ? claims.name : null,
      email: typeof claims.email === "string" ? claims.email : null,
    },
  };
}

/** Keep OAuth credentials in gateway memory and honour the actual expires_in value. */
export function tokenSet(data, previousRefresh = null, now = Date.now) {
  const seconds = Number(data?.expires_in);
  if (
    typeof data?.access_token !== "string" ||
    !data.access_token ||
    !Number.isFinite(seconds) ||
    seconds <= 0
  )
    throw new GatewayError(
      "TOKEN_RESPONSE",
      "Toyota returned an incomplete token response.",
      502,
    );
  return {
    accessToken: data.access_token,
    refreshToken:
      typeof data.refresh_token === "string" && data.refresh_token.length > 0
        ? data.refresh_token
        : previousRefresh,
    idToken:
      typeof data.id_token === "string" && data.id_token ? data.id_token : null,
    expiresAt: now() + seconds * 1000,
  };
}

/** Native 5.1.5 uses an explicit email/SMS passwordless form, not the removed ForgeRock callback tree. */
function identityChallenge() {
  return {
    complete: false,
    stage: "identify",
    submitLabel: "Send verification code",
    inputs: [
      {
        name: "channel",
        label: "Sign-in method",
        type: "choice",
        choices: ["Email", "Indian mobile number"],
      },
      {
        name: "identifier",
        label: "Existing Toyota account email or mobile number",
        type: "text",
      },
      {
        name: "existingAccount",
        label: "I am signing in to my existing Toyota account",
        type: "checkbox",
      },
    ],
    messages: [
      "Use an existing Toyota account. This client does not perform Toyota registration or profile creation.",
    ],
  };
}

/** OTP entry is local and user-driven; the gateway never asks for a password or an OTP in chat. */
function otpChallenge(deliveryUnknown = false) {
  return {
    complete: false,
    stage: "otp",
    submitLabel: "Verify code & sign in",
    inputs: [
      {
        name: "otp",
        label: "Verification code",
        type: "text",
        inputMode: "numeric",
        autoComplete: "one-time-code",
        maxLength: 12,
      },
    ],
    messages: [
      deliveryUnknown
        ? "The code request response was interrupted, so delivery is unconfirmed. If Toyota sends a code, enter it here. No second code was requested automatically."
        : "Toyota accepted the code request. Enter the verification code sent to your selected email or mobile number.",
    ],
  };
}

/** Exact Auth0 passwordless contracts recovered from Toyota i-Connect 5.1.5; no legacy Basic credential is used. */
export class ToyotaAuth {
  constructor(config, transport = upstreamJson, now = Date.now) {
    this.config = config;
    this.transport = transport;
    this.now = now;
  }

  /** Refuse to combine a new APK with old authentication configuration. */
  checkConfig() {
    if (
      !this.config.ready ||
      this.config.auth.provider !== "auth0" ||
      !this.config.auth.clientId
    )
      throw new GatewayError(
        "NOT_CONFIGURED",
        "The Toyota 5.1.5 Auth0 configuration is incomplete. No legacy login fallback is used.",
        503,
      );
  }

  /** Display the recovered native sign-in inputs; this step sends no OTP request. */
  async start(session) {
    this.checkConfig();
    clearAuthentication(session);
    session.auth = { step: "identify", expiresAt: this.now() + 5 * 60_000 };
    return identityChallenge();
  }

  /** A new step cancels its predecessor and captures this account lifecycle before asynchronous work. */
  beginAttempt(session, signal) {
    session.authController?.abort();
    session.authController = new AbortController();
    const attempt = {
      epoch: session.epoch,
      id: Symbol("auth-step"),
      signal: signal
        ? AbortSignal.any([signal, session.authController.signal])
        : session.authController.signal,
    };
    session.authAttempt = attempt.id;
    return attempt;
  }

  /** Prevent a late OTP or token response from restoring authentication after logout or replacement. */
  assertAttempt(session, attempt) {
    if (
      session.epoch !== attempt.epoch ||
      session.authAttempt !== attempt.id ||
      attempt.signal.aborted
    )
      throw new GatewayError(
        "SESSION_CHANGED",
        "This sign-in step was cancelled or replaced. Start sign-in again.",
        409,
      );
  }

  /** Informational SDK metadata is recovered configuration, not device attestation or a substitute for credentials. */
  headers() {
    return {
      ...this.config.auth.headers,
      "Content-Type": "application/json; charset=utf-8",
      ...(this.config.locale
        ? { "Accept-Language": this.config.locale.replaceAll("-", "_") }
        : {}),
    };
  }

  /** Validate input and execute only the native passwordless-start or OTP-token request for the current step. */
  async answer(session, values, signal) {
    this.checkConfig();
    const current = session.auth;
    if (!current || current.expiresAt < this.now()) {
      session.auth = null;
      throw new GatewayError(
        "AUTH_CHALLENGE_EXPIRED",
        "The sign-in step expired. Start sign-in again.",
        401,
      );
    }
    if (!values || typeof values !== "object" || Array.isArray(values))
      throw new GatewayError(
        "AUTH_INPUT",
        "Complete the requested sign-in fields.",
        400,
      );
    if (current.step === "identify")
      return this.sendCode(session, values, signal);
    if (
      current.step !== "otp" ||
      Object.keys(values).some((key) => key !== "otp") ||
      typeof values.otp !== "string" ||
      !/^[0-9]{4,12}$/.test(values.otp.trim())
    )
      throw new GatewayError(
        "AUTH_INPUT",
        "Enter the numeric verification code sent by Toyota.",
        400,
      );
    const attempt = this.beginAttempt(session, signal);
    const auth = this.config.auth;
    const response = await this.transport(auth.tokenUrl, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        client_id: auth.clientId,
        username: current.identifier,
        grant_type: OTP_GRANT,
        otp: values.otp.trim(),
        realm: current.channel,
        scope: auth.scope,
        audience: auth.audience,
      }),
      signal: attempt.signal,
      write: true,
    });
    this.assertAttempt(session, attempt);
    if (!response.ok) {
      if (response.status >= 500)
        throw new GatewayError(
          "IDENTITY_SERVICE_ERROR",
          `Toyota’s identity service could not complete the verification (HTTP ${response.status}).`,
          502,
        );
      if (response.status === 429)
        throw new GatewayError(
          "AUTH_RATE_LIMIT",
          "Toyota temporarily limited sign-in attempts. Wait before trying again.",
          429,
        );
      if (
        [
          "mfa_required",
          "mfa_registration_required",
          "requires_verification",
        ].includes(response.data?.error)
      )
        throw new GatewayError(
          "AUTH_REQUIREMENT_UNSUPPORTED",
          "Toyota requires an additional identity verification step that has not been recovered for this client.",
          422,
        );
      if (
        [
          "unauthorized_client",
          "unsupported_grant_type",
          "access_denied",
        ].includes(response.data?.error)
      )
        throw new GatewayError(
          "AUTH_CLIENT_REJECTED",
          "Toyota did not allow this app client or login grant. Its current server policy needs verification.",
          502,
        );
      throw new GatewayError(
        "OTP_INVALID",
        "Toyota did not accept that verification code. Check the code or restart sign-in.",
        400,
      );
    }
    const tokens = tokenSet(response.data, null, this.now);
    const account = accountClaims(tokens);
    this.assertAttempt(session, attempt);
    session.tokens = tokens;
    session.guid = account.guid;
    session.profile = account.profile;
    session.auth = null;
    session.vehicles.clear();
    return { complete: true, stage: null, inputs: [], messages: [] };
  }

  /** Send exactly one code after explicit existing-account intent; no automatic resend or signup call is made. */
  async sendCode(session, values, signal) {
    if (
      Object.keys(values).some(
        (key) => !["channel", "identifier", "existingAccount"].includes(key),
      ) ||
      !["0", "1"].includes(values.channel) ||
      values.existingAccount !== "on"
    )
      throw new GatewayError(
        "AUTH_INPUT",
        "Choose a sign-in method and confirm you are using an existing Toyota account.",
        400,
      );
    const raw =
      typeof values.identifier === "string" ? values.identifier.trim() : "";
    const channel = values.channel === "0" ? "email" : "sms";
    let identifier;
    if (channel === "email") {
      if (raw.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw))
        throw new GatewayError(
          "AUTH_INPUT",
          "Enter your existing Toyota account email.",
          400,
        );
      identifier = raw;
    } else {
      const digits = raw.replace(/[ ()-]/g, "");
      if (/^[0-9]{10}$/.test(digits)) identifier = "+91" + digits;
      else if (/^\+91[0-9]{10}$/.test(digits)) identifier = digits;
      else
        throw new GatewayError(
          "AUTH_INPUT",
          "Enter the 10-digit Indian mobile number used by your Toyota account.",
          400,
        );
    }
    const attempt = this.beginAttempt(session, signal);
    const auth = this.config.auth;
    let response;
    try {
      response = await this.transport(auth.passwordlessStartUrl, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({
          client_id: auth.clientId,
          ...(channel === "email"
            ? { email: identifier }
            : { phone_number: identifier }),
          send: "code",
          connection: channel,
        }),
        signal: attempt.signal,
        write: true,
      });
    } catch (error) {
      this.assertAttempt(session, attempt);
      if (error instanceof GatewayError && error.code === "UNKNOWN_OUTCOME") {
        session.auth = {
          step: "otp",
          identifier,
          channel,
          expiresAt: this.now() + 5 * 60_000,
        };
        return otpChallenge(true);
      }
      throw error;
    }
    this.assertAttempt(session, attempt);
    if (!response.ok)
      throw new GatewayError(
        response.status === 429 ? "AUTH_RATE_LIMIT" : "OTP_SEND_REJECTED",
        response.status === 429
          ? "Toyota temporarily limited code requests. Wait before trying again."
          : `Toyota rejected the code request (HTTP ${response.status}). No registration request was made.`,
        response.status === 429 ? 429 : 400,
      );
    session.auth = {
      step: "otp",
      identifier,
      channel,
      expiresAt: this.now() + 5 * 60_000,
    };
    return otpChallenge();
  }

  /** Refresh once using the native JSON contract; only invalid_grant establishes that the refresh credential was rejected. */
  async refresh(refreshToken, signal) {
    const auth = this.config.auth;
    const response = await this.transport(auth.tokenUrl, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        client_id: auth.clientId,
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      }),
      signal,
      write: true,
    });
    if (!response.ok) {
      // Auth0 uses both OAuth's HTTP 400 and HTTP 403 for invalid refresh grants.
      if (
        [400, 401, 403].includes(response.status) &&
        response.data?.error === "invalid_grant"
      )
        throw new GatewayError(
          "SESSION_EXPIRED",
          "Toyota rejected the session refresh. Sign in again.",
          401,
        );
      if (response.status === 429)
        throw new GatewayError(
          "REFRESH_RATE_LIMIT",
          "Toyota temporarily limited session renewal. Wait before retrying the read.",
          429,
        );
      const unavailable = response.status === 408 || response.status >= 500;
      throw new GatewayError(
        unavailable ? "REFRESH_UNAVAILABLE" : "REFRESH_FAILED",
        unavailable
          ? "Toyota session renewal is temporarily unavailable. Your local session was retained; retry the read when connectivity returns."
          : "Toyota could not renew the session. Your local session was retained.",
        unavailable ? 503 : 502,
      );
    }
    return tokenSet(response.data, refreshToken, this.now);
  }

  /** Revoke only on explicit sign-out using the new provider's exact JSON contract. */
  async revoke(token, signal) {
    const auth = this.config.auth;
    const response = await this.transport(auth.revokeUrl, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ client_id: auth.clientId, token }),
      signal,
      write: true,
    });
    return response.ok;
  }
}

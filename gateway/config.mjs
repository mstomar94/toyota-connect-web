import { readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { GatewayError } from "./session.mjs";

/** Read only local operator-selected config, refusing group/world-readable credential files. */
async function privateJson(path) {
  try {
    const info = await stat(path);
    if ((info.mode & 0o077) !== 0)
      throw new GatewayError(
        "CONFIG_PERMISSIONS",
        "Credential config must have permissions 0600. Run chmod 600 on the local config file.",
        503,
      );
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

/** Analysis-derived credential material stays under work/, never in the delivered source or frontend bundle. */
export async function loadConfig(env = process.env) {
  const apiPath =
    env.TOYOTA_API_CONFIG ||
    fileURLToPath(
      new URL(
        "../../../work/analysis/v5.1.5/runtime-api.private.json",
        import.meta.url,
      ),
    );
  const authPath =
    env.TOYOTA_AUTH_CONFIG ||
    fileURLToPath(
      new URL(
        "../../../work/analysis/v5.1.5/runtime-auth.private.json",
        import.meta.url,
      ),
    );
  const [api, recoveredAuth] = await Promise.all([
    privateJson(apiPath),
    privateJson(authPath),
  ]);
  const auth = {
    ...recoveredAuth,
    provider: recoveredAuth.protocol === "auth0-passwordless" ? "auth0" : null,
    passwordlessStartUrl: recoveredAuth.startUrl,
    headers: recoveredAuth.authHeaders || {},
  };
  const issues = [];
  if (!api.apiKey)
    issues.push("Local Toyota API credential configuration is missing.");
  if (
    auth.provider !== "auth0" ||
    !auth.clientId ||
    !auth.tokenUrl ||
    !auth.passwordlessStartUrl
  )
    issues.push(
      "The Toyota 5.1.5 Auth0 configuration is missing. Legacy ForgeRock login is not used.",
    );
  const versionMatches =
    api.staticHeaders?.["X-APPVERSION"] === auth.appVersion &&
    auth.appVersion === "5.1.5";
  if (!versionMatches)
    issues.push(
      "The API and authentication configuration must both match APK 5.1.5.",
    );
  if (
    !env.TOYOTA_LOCALE ||
    !env.TOYOTA_OS_VERSION ||
    (!env.TOYOTA_DEVICE_TIMEZONE && !api.deviceTimezone)
  )
    issues.push(
      "Native client locale, OS-version or timezone metadata is not fully configured. Unknown values are omitted; header equivalence remains unverified.",
    );
  return {
    api: {
      ...api,
      deviceTimezone: env.TOYOTA_DEVICE_TIMEZONE || api.deviceTimezone || null,
    },
    auth,
    issues,
    ready: Boolean(
      api.apiKey &&
        auth.provider === "auth0" &&
        auth.clientId &&
        auth.tokenUrl &&
        auth.passwordlessStartUrl &&
        versionMatches,
    ),
    source: {
      version: auth.appVersion || "5.1.5",
      versionCode: String(auth.versionCode || "219"),
      identityProvider: "Auth0 passwordless OTP",
    },
    locale: env.TOYOTA_LOCALE || null,
    osVersion: env.TOYOTA_OS_VERSION || null,
    writesEnabled: false,
    // No write is exposed until its device identity and outcome/completion contract are proven.
    origins: new Set([
      `http://127.0.0.1:${env.UI_PORT || 5173}`,
      `http://127.0.0.1:${env.GATEWAY_PORT || 5174}`,
    ]),
  };
}

import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  clearAuthentication,
  GatewayError,
  authorizedVehicle,
  ensureToken,
} from "./session.mjs";
import { upstreamJson } from "./upstream.mjs";

/** Every executable operation is a selected, read-only Retrofit declaration, never an arbitrary path. */
const READ_OPERATIONS = JSON.parse(
  readFileSync(new URL("./contracts.json", import.meta.url), "utf8"),
);

/** Writes stay visible but blocked where device identity, serialization, or outcome handling is unresolved. */
const BLOCKED_OPERATIONS = [
  {
    id: "remote-command",
    label: "Remote vehicle command",
    family: "remote",
    method: "POST",
    path: "/v1/{apiPath}/remote/command",
    requiresVehicle: true,
    blockedReason:
      "The app sends a registered mobile device token and receives command completion through a native push flow. Those requirements are not verified for a web client.",
  },
  {
    id: "guest-update",
    label: "Update guest limits",
    family: "safety",
    method: "PUT",
    path: "/v2/ubi/profile",
    requiresVehicle: true,
    blockedReason:
      "Request fields are recovered; regional capability precedence and live validation are unverified. Live writes remain disabled.",
  },
  {
    id: "charge-now",
    label: "Start or stop charging",
    family: "charging",
    method: "POST",
    path: "/v1/ev/charge/now",
    requiresVehicle: true,
    blockedReason:
      "Command prerequisites and completion acknowledgement remain unverified. Live writes remain disabled.",
  },
  {
    id: "charge-schedule-create",
    label: "Create charge schedule",
    family: "charging",
    method: "POST",
    path: "/v1/ev/charge/schedule",
    requiresVehicle: true,
    blockedReason:
      "Schedule schema is recovered; server validation and live write verification remain pending.",
  },
  {
    id: "climate-schedule-create",
    label: "Create climate schedule",
    family: "remote",
    method: "POST",
    path: "/v1/remote/climate/schedule",
    requiresVehicle: true,
    blockedReason:
      "Climate schema is recovered; vehicle support, device requirements and live validation remain pending.",
  },
  {
    id: "appointment-book",
    label: "Book a service",
    family: "service",
    method: "POST",
    path: "/v2/maintenance/service-booking/book-appointment",
    requiresVehicle: true,
    blockedReason:
      "The body schema is recovered. Required fields, custom Date serialization and real dealer availability need runtime corroboration before a live booking is enabled.",
  },
  {
    id: "notification-read",
    label: "Mark notifications read",
    family: "notifications",
    method: "PATCH",
    path: "/v1/notification/history/markread",
    requiresVehicle: false,
    blockedReason:
      "The body is {guid,messageId[]}; live writes remain disabled until an authenticated session is verified.",
  },
  {
    id: "account-update",
    label: "Update profile",
    family: "settings",
    method: "PUT",
    path: "/v4/account",
    requiresVehicle: false,
    blockedReason:
      "Identity validation and account-change requirements are unverified. Live account changes are disabled.",
  },
].map((operation) => ({
  ...operation,
  write: true,
  supported: false,
  parameters: [],
  verification: "blocked",
}));

/** Publish a sanitized capability catalog without keys, tokens, bodies, or arbitrary forwarding controls. */
export function operationCatalog() {
  return [...READ_OPERATIONS, ...BLOCKED_OPERATIONS];
}

/** Header binding uses authenticated account/vehicle data; callers cannot supply GUID or another account's VIN. */
function dynamicHeader(name, session, vehicle, config) {
  switch (name.toLowerCase()) {
    case "vin":
    case "x-vin":
      return vehicle?.vin;
    case "guid":
    case "x-guid":
      return session.guid;
    case "regno":
      return vehicle?.registrationNumber;
    case "x-brand":
    case "brand":
    case "x-appbrand":
      return vehicle?.brand || "T";
    case "x-region":
    case "region":
      return "IN";
    case "x-generation":
    case "generation":
      return vehicle?.generation;
    case "hw-type":
      return vehicle?.hwType;
    case "asi-code":
      return vehicle?.asiCode;
    case "datetime":
      return String(Date.now());
    case "x-channel":
      return config.api.staticHeaders?.["X-CHANNEL"];
    default:
      return null;
  }
}

/** Build one exact request; path/query/header locations come from DEX annotations. */
export function buildOperation(id, input, session, config, accessToken) {
  const operation = operationCatalog().find((item) => item.id === id);
  if (!operation)
    throw new GatewayError(
      "OPERATION_NOT_ALLOWED",
      "This operation is not allowlisted.",
      404,
    );
  if (!operation.supported || operation.write)
    throw new GatewayError(
      "OPERATION_BLOCKED",
      operation.blockedReason || "This write is not enabled.",
      409,
    );
  if (!config.api.apiKey)
    throw new GatewayError(
      "NOT_CONFIGURED",
      "The local Toyota API credential configuration is missing.",
      503,
    );
  const vehicle = operation.requiresVehicle
    ? authorizedVehicle(session, input.vin)
    : null;
  if (operation.family === "charging" && vehicle?.evVehicle !== true)
    throw new GatewayError(
      "CAPABILITY_UNAVAILABLE",
      "Charging is not available for this vehicle.",
      409,
    );
  // The legacy id "ev-trips" represents native v4/24MM history for fuel, hybrid, and EV vehicles.
  if (
    id === "driver-score" &&
    vehicle?.features?.trips === 0 &&
    vehicle?.features?.tripsLite === 1
  )
    throw new GatewayError(
      "CAPABILITY_UNAVAILABLE",
      "A full driver score is not established for this vehicle’s trips-lite capability.",
      409,
    );
  const parameters = input.parameters || {};
  const allowedParameters = new Set(
    operation.parameters.map((parameter) => parameter.name),
  );
  if (Object.keys(parameters).some((key) => !allowedParameters.has(key)))
    throw new GatewayError(
      "UNEXPECTED_PARAMETER",
      "A parameter is not part of this operation contract.",
      400,
    );
  let path = operation.path.replace("{version}", "v2");
  const headers = new Headers(config.api.staticHeaders);
  for (const [name, value] of Object.entries(operation.staticHeaders || {}))
    headers.set(name, value);
  headers.set("X-API-KEY", config.api.apiKey);
  headers.set("AUTHORIZATION", `Bearer ${accessToken}`);
  headers.set("X-GUID", session.guid);
  headers.set(
    "X-CORRELATIONID",
    session.correlationId || (session.correlationId = randomUUID()),
  );
  if (config.locale) headers.set("X-LOCALE", config.locale);
  if (config.osVersion) headers.set("X-OSVERSION", config.osVersion);
  // A configured metadata value is informational; it is never treated as device attestation.
  if (config.api.deviceTimezone)
    headers.set("X-DEVICE-TIMEZONE", config.api.deviceTimezone);
  for (const name of operation.headers) {
    const value = dynamicHeader(name, session, vehicle, config);
    if (value !== null && value !== undefined && value !== "")
      headers.set(name, String(value));
    else if (!operation.parameters.some((parameter) => parameter.name === name))
      throw new GatewayError(
        "MISSING_ACCOUNT_METADATA",
        `Toyota did not provide the ${name} metadata needed for this operation.`,
        409,
      );
  }
  const url = new URL(
    path.startsWith("/") ? path : `/${path}`,
    "https://oneapi.telematicsct.in",
  );
  for (const parameter of operation.parameters) {
    const value = parameters[parameter.name];
    if (parameter.required && (typeof value !== "string" || !value.trim()))
      throw new GatewayError(
        "MISSING_PARAMETER",
        `Provide ${parameter.name} for this operation.`,
        400,
      );
    if (value === undefined || value === "") continue;
    if (typeof value !== "string" || value.length > 512 || /[\r\n]/.test(value))
      throw new GatewayError(
        "INVALID_PARAMETER",
        "Operation parameters must be bounded text without control characters.",
        400,
      );
    if (
      parameter.location === "Path" &&
      (!/^[A-Za-z0-9][A-Za-z0-9._~-]{0,127}$/.test(value) ||
        value === "." ||
        value === "..")
    )
      throw new GatewayError(
        "INVALID_PATH_PARAMETER",
        "Path identifiers must be a single safe identifier, without traversal or encoded separators.",
        400,
      );
    if (parameter.name === "YEAR" && !/^\d{4}$/.test(value))
      throw new GatewayError(
        "INVALID_YEAR",
        "Choose a four-digit expense year.",
        400,
      );
    if (parameter.location === "Header") headers.set(parameter.name, value);
    if (parameter.location === "Query")
      url.searchParams.set(parameter.name, value);
    if (parameter.location === "Path")
      path = path.replace(`{${parameter.name}}`, encodeURIComponent(value));
  }
  if (operation.parameters.some((parameter) => parameter.location === "Path"))
    url.pathname = path;
  if (/[{}]/.test(path))
    throw new GatewayError(
      "CONTRACT_INCOMPLETE",
      "A required path parameter remains unresolved.",
      409,
    );
  return { operation, url, options: { method: operation.method, headers } };
}

/** Only confirmed live account vehicles populate the gateway's authorization map. */
function cacheGarage(session, data) {
  if (!Array.isArray(data?.payload))
    throw new GatewayError(
      "VEHICLE_LIST_FORMAT",
      "Toyota returned an unexpected vehicle-list shape.",
      502,
    );
  const vehicles = new Map();
  for (const vehicle of data.payload)
    if (typeof vehicle?.vin === "string" && vehicle.vin)
      vehicles.set(vehicle.vin, vehicle);
  session.vehicles = vehicles;
}

/** Read requests may refresh a rejected token once; no vehicle write or uncertain request is replayed. */
export async function executeOperation(
  id,
  input,
  session,
  config,
  auth,
  { signal, transport = upstreamJson } = {},
) {
  const epoch = session.epoch;
  const guid = session.guid;
  const assertIdentity = () => {
    if (
      session.epoch !== epoch ||
      session.guid !== guid ||
      !session.tokens ||
      signal?.aborted
    )
      throw new GatewayError(
        "SESSION_CHANGED",
        "The account changed or this request was cancelled. Its result was discarded.",
        409,
      );
  };
  let token = await ensureToken(session, (refresh) => auth.refresh(refresh));
  assertIdentity();
  let request = buildOperation(id, input, session, config, token);
  let response = await transport(request.url, { ...request.options, signal });
  assertIdentity();
  if (response.status === 401) {
    // A late 401 for an older token must reuse an already completed refresh, not rotate again.
    token =
      session.tokens?.accessToken !== token && session.tokens?.accessToken
        ? session.tokens.accessToken
        : await ensureToken(session, (refresh) => auth.refresh(refresh), {
            force: true,
          });
    assertIdentity();
    request = buildOperation(id, input, session, config, token);
    response = await transport(request.url, { ...request.options, signal });
    assertIdentity();
  }
  if (!response.ok) {
    if (response.status === 401) clearAuthentication(session);
    throw new GatewayError(
      response.status === 401
        ? "SESSION_EXPIRED"
        : response.status === 403
          ? "TOYOTA_FORBIDDEN"
          : "TOYOTA_API_ERROR",
      `Toyota rejected this read request (HTTP ${response.status}).`,
      response.status === 401 ? 401 : response.status === 403 ? 403 : 502,
    );
  }
  if (id === "garage") cacheGarage(session, response.data);
  return response.data;
}

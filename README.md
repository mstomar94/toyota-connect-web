# Toyota i-Connect web client

An independent, unofficial React/TypeScript client for reading Toyota i-Connect information through a local Node.js gateway. The India integration follows Android app 5.1.5 / build 219 contracts investigated with [REA](https://github.com/morluto/rea).

**Live-only and read-only.** Authentication, session renewal and sign-out are available. Vehicle commands and account/business-data writes are blocked in both the UI and gateway. No demo runtime or fabricated vehicle data is included.

## Features

- Separate existing-account email/SMS OTP sign-in.
- Vehicle overview, telemetry, health reports and safety settings.
- Leaflet/OpenStreetMap vehicle location with pan, zoom and recenter.
- Native trip history and driving summaries when Toyota returns them.
- Notification/profile popouts and account/session controls.
- One vehicle selector in a responsive 280px navigation sidebar.
- Shared report time, accessible dialogs, explicit empty/error states and catalog-backed read views.

Reads retrieve stored information, not a new vehicle report. Endpoint availability and freshness depend on the account and vehicle. Empty responses are never replaced with sample data. Complete native-app parity and an official supported Toyota API are not claimed.

## Setup

Use Node.js 24 (the tested runtime) and npm. Public Toyota/Auth0 settings for app version 5.1.5 are included in the configuration examples. Live sign-in still requires a locally supplied Toyota API key, an existing Toyota account and an OTP delivery channel.

```sh
npm ci
cp config/api.example.json config/api.private.json
cp config/auth.example.json config/auth.private.json
chmod 600 config/api.private.json config/auth.private.json
```

The copies already contain the public OAuth `clientId`, OTP/token/revocation endpoints, scope, audience, app versions and ordinary request headers recovered from app 5.1.5. Set `apiKey` in `config/api.private.json` to your authorized Toyota API key; its example value remains `null`. Keep the key and any additional credential-bearing headers in the private copies, never in the committed examples. The API key stays server-side. Both `appVersion` and `X-APPVERSION` must remain `5.1.5`, the version supported by this integration.

```sh
export TOYOTA_API_CONFIG="$PWD/config/api.private.json"
export TOYOTA_AUTH_CONFIG="$PWD/config/auth.private.json"
npm run gateway
```

In a second terminal, run `npm run dev`, then open [the UI](http://127.0.0.1:5173). Vite proxies `/api` to the gateway on port 5174. Optional `TOYOTA_LOCALE`, `TOYOTA_OS_VERSION` and `TOYOTA_DEVICE_TIMEZONE` configure known client metadata; unknown values are omitted.

For a compiled local application, run `npm run build` followed by `npm start` in the configured terminal, then open [port 5174](http://127.0.0.1:5174). Both servers bind loopback. GitHub Pages alone cannot run the Node backend; this gateway is not a hosted multi-user service.

Never put credentials in `src/`, `public/`, `VITE_*` variables or commits. Private config files must have permissions 0600 and are ignored by Git/Prettier. Access/refresh tokens and account identifiers remain in gateway memory. Restarting the gateway loses its sessions.

## Optional local artwork

Neutral SVG artwork is included. Locally available custom artwork takes precedence, with system-font fallback when the optional fonts are absent:

```text
public/assets/toyota-logo.webp
public/assets/hycross.webp
public/assets/ToyotaType-Regular.ttf
public/assets/ToyotaType-Bold.ttf
```

These extracted images/fonts, APKs, decompiled source, local investigation reports and personal captures are excluded from the repository. Add only assets you are authorized to use. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Checks

```sh
npm run format
npm run lint
npm test
npm run build
```

With the Vite development server running, run `npm run test:e2e`. Browser tests require installed Google Chrome, or `CHROME_PATH` pointing to a compatible Chromium executable. Tests use synthetic gateway responses and local map tiles; they never authenticate to Toyota or issue real vehicle commands. Screenshots stay in ignored `work/browser-checks/`; results stay in ignored `evidence/browser-results.json`.

## Structure and behavior

- `src/app/`: composition, hash routing, shared session/garage state and navigation.
- `src/features/`: pages, local state, models and feature styles.
- `src/shared/`: reusable UI, safe rendering, artwork fallback and cancellable resources.
- `src/domain/`: vehicle types, capabilities, validation and timestamps.
- `src/services/toyota/`: gateway contracts, transport, auth and response adapters.
- `gateway/`: in-memory sessions, serialized refresh, upstream allowlists and write blocking.
- `config/`: credential-free templates. `tests/`: browser and dependency-boundary coverage.

Requests, forms and late responses are scoped to account/VIN/operation. Cookies follow the existing 30-minute idle deadline; refreshes share one in-flight attempt. Transient refresh failures remain retryable, while definitive rejection closes the account view. Find my car displays a last reported position; it does not start tracking or reverse geocode. Trips retains returned records without invented date ranges/pagination. No confirmation string bypasses business-write blocking.

See [ARCHITECTURE.md](ARCHITECTURE.md) for responsibilities, dependency direction and lifecycle invariants.

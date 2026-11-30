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

The repository includes the public Toyota/Auth0 settings, but **does not include the Toyota API key**. A fresh clone cannot sign in until you supply that key locally. There is no API-key registration or issuance flow in this project; the integration was configured by inspecting a locally supplied APK.

### 1. Prerequisites

- [Node.js 24 and npm](https://nodejs.org/en/download) and Git.
- An existing Toyota i-Connect India account, access to its email/SMS verification codes, and a vehicle linked to that account.
- Your own locally available Toyota i-Connect **5.1.5 / build 219** APK for the one-time API-key lookup below. APKs are not distributed with this project. Other app versions and regions have not been verified with these contracts.
- [JADX CLI 1.5.7](https://github.com/skylot/jadx/releases/tag/v1.5.7) for local setup. Its standard distribution requires 64-bit Java 11 or newer. Add the release's `bin` directory to `PATH`, or use the `--jadx` option below. On macOS with Homebrew, `brew install jadx` installs the CLI. REA was used for the original investigation; it is not needed to run this web client.

The commands below use a POSIX shell on macOS/Linux or WSL. Native Windows credential-file permissions have not been verified.

### 2. Clone and install

```sh
git clone https://github.com/mstomar94/toyota-connect-web.git
cd toyota-connect-web
node --version
npm ci
```

Use Node.js 24 for the commands that follow. Keep the APK outside the checkout or under the ignored `work/` directory.

### 3. Generate private configuration from your APK

From the repository root:

```sh
jadx --version
npm run setup:apk -- "/absolute/path/to/Toyotai-Connect-219-v5.1.5.apk"
```

If JADX is not on `PATH`, supply its executable directly:

```sh
npm run setup:apk -- "/absolute/path/to/app.apk" --jadx "/absolute/path/to/jadx/bin/jadx"
```

Use `npm run setup:apk -- --help` for usage. The command runs local tools without uploading the APK or making Toyota requests. It copies the input into a private temporary directory, verifies its SHA-256, exports only the known provider class with JADX, and reads its `apiKey()` method. Temporary analysis files are removed after success or failure; the original APK is not modified.

Only the exact investigated **5.1.5 / build 219** APK is accepted automatically. Its SHA-256 is:

```text
39bad167967ef5bee775c53b424f53b051a3d7ef4843d3791f3834a42b2c9636
```

A renamed, repackaged or different APK does not gain support by using the same version label. Setup refuses unknown checksums and has no checksum-bypass option. Use the manual procedure below to investigate another file; it does not establish compatibility automatically.

Successful setup creates `config/api.private.json` and `config/auth.private.json` with permissions **0600**. The API key is never printed or placed in the public examples. Setup verifies that both destinations are ignored by Git and untracked, refuses a symlinked config directory, and never overwrites existing files. An input APK inside the checkout must also be ignored and untracked. If either private file already exists, keep your configuration and skip setup, or move it aside yourself before retrying. Setup does not modify Git settings or the index.

The copies already contain the public OAuth `clientId`, OTP/token/revocation endpoints, scope, audience, versions and ordinary request headers. Keep `appVersion` and `X-APPVERSION` at `5.1.5`; changing the version labels does not add support for another APK.

Continue to step 5 after setup. The key does not replace account sign-in and OTP verification. Setup does not restart the gateway or change a running session.

### 4. Manual configuration (alternative)

For local investigation or an installation you prefer to configure manually, create the private copies only if they do not already exist:

```sh
umask 077
cp config/api.example.json config/api.private.json
cp config/auth.example.json config/auth.private.json
chmod 600 config/api.private.json config/auth.private.json
```

1. Install JADX from its [official releases](https://github.com/skylot/jadx/releases). On macOS with Homebrew, its documented installation command is `brew install jadx`.
2. Open your 5.1.5 / build 219 APK in `jadx-gui`. Check the decoded `AndroidManifest.xml` to confirm the app version; the filename alone is not sufficient.
3. Search for the class `com.toyota.oneapp.network.dataproviders.NetworkDataProviderIml` and open its `apiKey()` method. In the investigated APK, this method returns the app-level API-key string.
4. Confirm its use in `com.toyota.oneapp.network.interceptor.BasicInterceptor`: the `X-API-KEY` header receives `this.provider.apiKey()`. The separate `getAppSyncApiKey()` and `getAppSyncResolverApiKey()` methods are not the key used here. Neither is the OAuth `clientId`.
5. In a local editor, open **`config/api.private.json`** and replace only the `null` value of `apiKey` with that returned string, enclosed in JSON double quotes. Preserve `staticHeaders`. Leave `config/api.example.json` unchanged with `apiKey: null`.
6. Confirm the JSON is valid without printing its contents:

   ```sh
   node --input-type=module -e 'import { readFileSync } from "node:fs"; JSON.parse(readFileSync("config/api.private.json", "utf8")); console.log("API configuration JSON is valid");'
   chmod 600 config/api.private.json config/auth.private.json
   ```

If the class or method differs, stop and verify the APK version instead of guessing another key. This procedure was checked against the 5.1.5 investigation; it is not a generic method for every Toyota release. Obtain and inspect only an APK you are authorized to use. Keep its key, decompiled exports and captures local; do not attach them to issues or commit them. The key does not replace account sign-in and OTP verification.

### 5. Run the app

From the repository root, set both paths explicitly in the terminal that will run the gateway. Configuration is loaded when the gateway starts; `.env` files are not loaded automatically.

```sh
export TOYOTA_API_CONFIG="$PWD/config/api.private.json"
export TOYOTA_AUTH_CONFIG="$PWD/config/auth.private.json"
npm run build
npm start
```

Keep that terminal running and open **[http://127.0.0.1:5174](http://127.0.0.1:5174)**. The gateway serves the built UI and its API from the same local address. Use `127.0.0.1` consistently; `localhost` is not one of the default allowed request origins.

From another terminal, check local configuration readiness:

```sh
curl --fail --silent --show-error http://127.0.0.1:5174/api/health
```

Expected output after configuration is complete:

```json
{ "mode": "live", "ready": true, "writesEnabled": false }
```

`ready: true` checks required local configuration, not whether Toyota accepts the key or account. The health check does not contact Toyota.

### 6. Sign in

1. Select **Continue with Toyota**.
2. Choose email or Indian mobile number, enter the identifier for your existing Toyota account, and confirm that it is an existing account.
3. Request a verification code, then enter the OTP delivered by Toyota.
4. Once signed in, select your vehicle in the sidebar and open Overview, Vehicle Health, Trips or Find my car. The app displays actual returned data; availability varies by vehicle and account.

Account registration is not implemented. Vehicle commands and business-data writes remain disabled; authentication, refresh and sign-out remain available. Access/refresh tokens and account identifiers stay in gateway memory. Restarting the gateway loses its sessions and requires sign-in again. Sessions also expire after the configured 30-minute idle window.

### Development mode

For hot reload, use this instead of the build/start commands. In the first terminal, export the same two configuration paths from step 5 and run:

```sh
npm run gateway
```

In a second terminal, from the repository root:

```sh
npm run dev
```

Open **[http://127.0.0.1:5173](http://127.0.0.1:5173)**. Vite proxies `/api` to the gateway on port 5174. Run only one gateway instance; `npm start` and `npm run gateway` start the same server.

Optional `TOYOTA_LOCALE`, `TOYOTA_OS_VERSION` and `TOYOTA_DEVICE_TIMEZONE` describe known native-client locale, Android OS release and IANA timezone values. Export them in the gateway terminal before starting it only when those values are known. Missing values are omitted and produce a configuration notice; they do not supply device registration or attestation.

### Updating an installation

Keep your existing private configuration. Stop the gateway when ready to end its current session, then run:

```sh
git pull --ff-only
npm ci
npm run build
```

Set the two configuration paths again if using a new terminal, run `npm start`, and sign in again. Do not recopy example files over a configured private file.

### Troubleshooting

| Symptom                                                     | Check                                                                                                                                                                                                                          |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Setup reports an unsupported checksum                       | Supply the exact investigated 5.1.5/build 219 APK matching the SHA-256 above. A matching filename/version alone is insufficient. Other APKs require separate investigation.                                                    |
| Setup cannot find or run JADX                               | Install the JADX 1.5.7 CLI and Java 11+, then check `jadx --version`. Pass `--jadx /absolute/path/to/bin/jadx` when needed. Setup captures tool diagnostics to avoid printing credentials.                                     |
| Setup refuses its destination                               | Keep existing private config, or move it aside yourself. Confirm both destination paths are ignored and untracked, and that `config/` is a real directory. Setup deliberately does not overwrite files or alter the Git index. |
| Sign-in button disabled or health reports `ready: false`    | Set both configuration paths in the gateway terminal, supply a nonempty API key in the private API file, and keep both versions at `5.1.5`. Restart the gateway after a configuration change.                                  |
| `CONFIG_PERMISSIONS`                                        | Run `chmod 600 config/api.private.json config/auth.private.json`. Point to the private copies, not the normally readable example files.                                                                                        |
| Gateway UI returns 404                                      | Run `npm run build` before `npm start`. For development, use the Vite UI on port 5173.                                                                                                                                         |
| Connection refused, Vite proxy error or port already in use | Confirm one gateway is listening on 127.0.0.1:5174. Reuse it or stop the old instance before starting another.                                                                                                                 |
| `CSRF_REJECTED`                                             | Open the documented `127.0.0.1` URL and reload to establish the local session. Do not mix it with `localhost` or a different port.                                                                                             |
| Toyota unreachable or OTP delivery fails                    | Check connectivity and DNS for `login.toyotaidentity.in` and `oneapi.telematicsct.in`, and check whether the official app can sign in. If delivery is uncertain, wait for the requested code before requesting another.        |
| Toyota rejects authentication or API reads                  | Re-check the APK version, the `apiKey()` value and the public configuration. A nonempty key passes local readiness even if Toyota later rejects it; upstream access cannot be guaranteed by this client.                       |
| Session disappears after restart or inactivity              | Sign in again. Gateway sessions are in memory and have an idle timeout.                                                                                                                                                        |
| Trips, health fields or location are empty                  | Inspect the displayed error/empty state. Toyota may not return that data for the selected vehicle; this client does not replace it with demo values or trigger a new vehicle report.                                           |

Both servers bind loopback. GitHub Pages alone cannot run the Node backend; this gateway is not a hosted multi-user service. Never put credentials in `src/`, `public/`, `VITE_*` variables or commits. Private configuration must retain permissions 0600.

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
- `scripts/`: local APK setup and its synthetic regression tests; isolated from the app runtime.
- `config/`: credential-free templates. `tests/`: browser and dependency-boundary coverage.

Requests, forms and late responses are scoped to account/VIN/operation. Cookies follow the existing 30-minute idle deadline; refreshes share one in-flight attempt. Transient refresh failures remain retryable, while definitive rejection closes the account view. Find my car displays a last reported position; it does not start tracking or reverse geocode. Trips retains returned records without invented date ranges/pagination. No confirmation string bypasses business-write blocking.

See [ARCHITECTURE.md](ARCHITECTURE.md) for responsibilities, dependency direction and lifecycle invariants.

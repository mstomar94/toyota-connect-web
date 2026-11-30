# Architecture

React, TypeScript and explicit props are used without an additional state-management framework. `App.tsx` composes application state, hash navigation, layout and routes; it contains no feature markup or API adaptation.

## Responsibilities

| Layer                                | Responsibility and state ownership                                                                        |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `app/use-application-state.ts`       | Shared public session summary, operation catalog, garage and selected VIN. Tokens remain server-owned.    |
| `app/use-hash-navigation.ts`         | Route, browser history and mobile navigation state.                                                       |
| `app/AppLayout.tsx`, `AppHeader.tsx` | Authentication boundary, single vehicle selector, shell and local popout visibility.                      |
| `features/`                          | Pages, independent resources, local forms/tabs/dialogs, pure response models and styles.                  |
| `shared/`                            | UI, artwork fallback, bounded/redacted data rendering, cancellable resources and formatting.              |
| `domain/`                            | Pure types, capabilities, numeric/location validation and timestamp rules.                                |
| `services/toyota/`                   | Gateway DTOs, transport, session/auth requests and response/garage/reading adapters.                      |
| `gateway/`                           | Private configuration, in-memory credentials, serialized refresh, upstream allowlists and write blocking. |

Overview and Health share feature-independent reading adaptation. Trips owns its optional driving-summary read and derives history version from native navigation context; flags alone do not deny history. Location owns one status read and a local map lifecycle. Notifications reads only while its preview is open and never marks items read. Account/session operations remain distinct from disabled business writes.

## Dependency direction

Composition imports features and shared layers. Features import shared components, services and domain rules. Shared imports services/domain; services import domain; domain imports domain only. The established cross-feature composition edges are account to authentication/catalog, and garage to catalog. No feature imports application composition.

`tests/architecture.test.ts` checks boundaries, resolves production imports/re-exports and rejects cycles, including type-only edges. Compatibility entry points retain their contracts; production modules import actual owners directly.

## Lifecycle invariants

- Live responses are the only source of account/vehicle data. Fixtures stay in tests; illustration fallback never supplies business data.
- Each consumer owns its result/error/retry state. `useResource` tracks request identity and sequence, aborts obsolete reads and cannot expose old vehicle/account data under a new key.
- Forms remount for operation/VIN changes. Neither automatic reads nor generic forms may dispatch catalogued writes.
- Transport checks same-turn cancellation before dispatch. StrictMode replay does not create duplicate startup requests; aborted requests cannot emit global session expiry.
- Only report timestamps are shared through the vehicle report provider. Metadata follows VIN/session identity without introducing a global payload cache.
- Native popovers provide light dismissal, Escape, focus return and mutual exclusion. Route changes remove open header popouts. Dialogs contain focus and restore their opener.
- Map imports are guarded across teardown/StrictMode. Cleanup removes maps and resize observers. Position/vehicle changes remove old markers. Basemap retry makes no Toyota read, and container resizing preserves geographic centre.
- Returned strings remain text. Sensitive-looking fields are redacted, nesting is bounded and remote image hosts are allowlisted. Missing, false, zero and empty values remain distinct.
- Optional local artwork falls back to neutral SVGs. Extracted assets, credentials and investigation captures remain outside Git.

## Gateway boundaries

Operator-selected config files require restricted permissions. The browser receives an opaque HttpOnly/SameSite cookie, CSRF value and public session summary. Tokens, account GUID and authoritative garage remain in gateway memory.

Session-bound responses renew cookies against the remaining 30-minute idle deadline. Public probes do not extend it. Refresh uses one in-flight promise and verifies account ownership on success/failure. Transient network/provider/rate-limit failures retain credentials for explicit retry; definitive grant rejection clears authentication. Logout/expiry immediately hide account data even if provider revocation cannot be confirmed.

The gateway accepts allowlisted operation IDs and declared parameters, not client-selected upstream hosts/headers/credentials. Vehicle reads require an account-owned VIN. Redirects are disabled, transport is bounded and business writes remain blocked. Authentication/session operations remain available.

Both servers bind loopback. Publishing the source does not deploy an account-accessible service or provide a multi-user hosting architecture.

## Verification

Package scripts cover formatting, lint, unit/gateway tests, build and browser checks. Browser contexts use synthetic identities and local map tiles, never real Toyota sign-in. Coverage includes routes, responsive layouts, capability gates, missing/error data, account/VIN isolation, session continuity, dialogs/popouts and maps. Passing fixtures does not establish acceptance of every upstream endpoint or every vehicle generation.

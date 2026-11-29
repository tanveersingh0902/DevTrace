# Page: Sign in and registration

| | |
| --- | --- |
| Routes | `/login`, `/register` (public; signed-in users are redirected to `destination(state)`) |
| Component | `features/auth/AuthPage.tsx` (one component, `register` flag) |
| Data | `POST /auth/login`, `POST /auth/register`, `GET /auth/me`. **Untouched**: Web Locks requirement, CSRF header, return-path allow-list |
| Baseline | `docs/ui-ux/baseline/{desktop,mobile}-01-login.png`, `-02-register.png` |

Overrides to MASTER: this is the **one** app surface where the aurora gradient and a Magic UI / Aceternity background are permitted.

## Wireframes

```
Desktop 1440 × 900 (≥ lg): split 1 : 1
┌──────────────────────────────────────┬──────────────────────────────────────┐
│ { } DevTrace                         │                                 ◐    │
│                                      │                                      │
│   ░░ aurora field (static under      │      ┌──────────────────────────┐    │
│   ░░ reduced motion)                 │      │  Sign in to DevTrace     │ h1 │
│                                      │      │  Access your projects …  │    │
│   Understand how your codebase       │      │                          │    │
│   fits together.            display  │      │  Email                   │    │
│                                      │      │  [                     ] │    │
│   ▏ Import GitHub or ZIP snapshots   │      │  Password                │    │
│   ▏ Explore dependencies and cycles  │      │  [                  👁 ] │    │
│   ▏ Trace routes and calls           │      │                          │    │
│                                      │      │  [   Sign in   →       ] │    │
│                                      │      │  Create an account       │    │
│                                      │      └──────────────────────────┘    │
└──────────────────────────────────────┴──────────────────────────────────────┘

Mobile 390 × 844: brand panel collapses to a 120 px aurora header strip with the brace mark; form full width, 16 px gutters.
```

The brand panel's three lines describe **shipped** capabilities only (imports, dependency graph with cycles, execution flow).

## Figma frame spec

| Frame | Size | Grid |
| --- | --- | --- |
| `Auth / Sign in / Desktop` | 1440 × 900 | 2 columns, 0 gutter |
| `Auth / Register / Desktop` | 1440 × 900 | same |
| `Auth / Sign in / Mobile` | 390 × 844 | 4 col, 16 margin, 16 gutter |
| `Auth / Register / Mobile` | 390 × 844 | same |

| Layer (auto layout) | Direction | Gap | Padding | Sizing | Tokens |
| --- | --- | --- | --- | --- | --- |
| `BrandPanel` | vertical | 24 | 48 | fill × fill | `gradient/aurora` at 18 % over `bg/canvas`; text `fg/default` |
| `BrandPanel/Headline` | n/a | n/a | n/a | hug, max 420 | `type/display` |
| `BrandPanel/Capabilities` | vertical | 12 | n/a | hug | `type/body-lg`, 2 px `gradient/trace` leading stroke per line |
| `FormColumn` | vertical, centred | n/a | 48 | fill × fill | `bg/canvas` |
| `AuthCard` | vertical | 20 | 32 | fixed 400 (`layout/auth-panel`) | `bg/surface-1`, `border/subtle`, `radius/xl`, `shadow/lg` |
| `AuthCard/Field` (Field component) | vertical | 6 | n/a | fill | label `type/body-strong`, input `Input/md` |
| `AuthCard/Submit` | Button primary lg | n/a | n/a | fill | `brand/solid` |
| `AuthCard/SwitchLink` | n/a | n/a | n/a | hug | `brand/fg`, `type/body` |

## States

| State | Treatment |
| --- | --- |
| Idle | As wireframe |
| Busy | Submit shows spinner + "Please wait…" (existing), width locked |
| Invalid (client) | Inline `role=alert` under the form: "Passwords must match." / "Enter a valid display name." |
| Failed (server) | Inline `role=alert` with the `errorMessage()` text, for example the generic sign-in failure |
| Registered → login | `role=status` success callout "Account created. Sign in to continue." above the form |
| No Web Locks | Submit disabled + the existing session error text in the alert slot |
| Session restoring (any route) | Full-page `LoadingState` "Restoring session" with the brace mark |

## Accessibility

- `h1` is the card title. The brand panel is `aside` with `aria-hidden` decorative art; its text stays readable.
- The password toggle keeps `aria-pressed` and the "Show password" / "Hide password" names. Target ≥ 40 px.
- Autocomplete attributes unchanged (`email`, `current-password`, `new-password`, `name`).

## Preserved contract

```contract
Sign in to DevTrace
Create your account
Display name
Email
Password
Confirm password
Create account
Create an account
Already registered? Sign in
Show password
Hide password
Passwords must match.
Account created. Sign in to continue.
```

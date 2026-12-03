# DevTrace 0.2.0-rc.1 — draft, unreleased

Python package version: `0.2.0rc1`. This is release-candidate metadata, not a published
release or a declaration of production readiness. Current gates are recorded in
[Phase 14](PHASE_14_MILESTONES.md).

ORBIT adds a `user` field to the login and refresh responses (additive), storage and database size metrics, and a scheduled backup script with a systemd timer. Install, upgrade, rollback and restore procedures are in [OPERATIONS.md](OPERATIONS.md). The recommended AI configuration enables only Groq GPT-OSS 20B (default) and 120B, both verified in a real browser. OpenAI and Gemini stay disabled until they pass the same checks. There are no migrations (head `20261205_0011`), so rolling back to Phase 13 is a code-only switch. Linux host, systemd, TLS and certificate checks have not been executed. Explorer mobile performance and LCP targets remain unmet.

Phase 13: [FORTRESS](PHASE_13_MILESTONES.md).

FORTRESS adds a per-account login budget (`LOGIN_ACCOUNT_RATE_LIMIT`, default 20 attempts per 900 s). Once an account's budget is spent, logins for it, including with the correct password, receive 429 until the window ends. It verifies the documented least-privilege database role against the full test suite and records a backup and restore drill. Operators using OpenAI must add a registry entry before `gpt-4o-mini` shuts down on 2027-01-14. JSON-object remains the default response format. Explorer mobile performance and LCP targets remain unmet.

Phase 12: [VELOCITY](PHASE_12_MILESTONES.md).

VELOCITY reduces the explorer’s initial route bundle, schedules large dependency layouts off the main thread and batches bounded graph and AI retrieval queries. PRISM accepts HTTP-date retry hints and sends more compact evidence. JSON-object remains the default. The benchmark report records the mobile performance targets still open.

The candidate combines immutable repository intake, versioned JavaScript/TypeScript and
Python analysis, dependency graphs and static flows, the Obsidian Aurora explorer,
grounded AI infrastructure, operational diagnostics and native deployment guidance.
Phase 10 adds mobile bottom sheets, persistent inspector IDs, a CSP-compatible theme
bootstrap and Windows/Linux setup, startup and diagnostics commands. It also fixes
quota-exhaustion classification for OpenAI and bounds the diagnostics database timeout.

SENTINEL corrects token accounting for completions rejected during citation validation,
updates the development dependency `ws` to 8.23.1, and adds opt-in live browser acceptance
for the selected model. On narrow phones, repository rows fit the page and explorer
view buttons wrap within their toolbar. The existing API, migration head and model selection remain compatible.
The native regression and live results are recorded in the [Phase 11 report](PHASE_11_MILESTONES.md).

## Install and upgrade

Follow [native setup](LOCAL_SETUP.md) for development or [deployment](DEPLOYMENT.md) for
an operator-managed host. Use Python 3.11+, Node 22+ and PostgreSQL 16+. Keep provider
credentials server-side and use HTTPS for browser authentication.

Before upgrading, back up PostgreSQL and snapshot storage together, test restoration,
stop workers, migrate as the owner role, build the frontend, restart API/workers as the
runtime role, then run diagnostics and real-backend acceptance. This phase adds no
schema migration: head remains `20261205_0011`. Existing analyzer versions and API `v1`
contracts are retained. Do not blindly downgrade a database containing newer data.

## Known limitations

- Both Groq models passed the closing connectivity probe. All three Gemini models returned
  credential rejection and OpenAI returned quota exhaustion. Gemini Lite and Groq produced
  grounded answers during the run. On the final build, Groq browser acceptance passed
  in JSON-schema mode. The default JSON-object attempt failed citation validation.
  Other requests hit provider rate limits. The assistant stays disabled by default.
- Production proxy/TLS renewal and service supervision require host verification. The
  proxy, CSP and backup/restore were verified on a local production-like host only.
- Linux native setup has been syntax-checked but not executed on a Linux host.
- On throttled mobile hardware the explorer's largest paint is about 4.6 s and graph
  layout blocks the main thread; layout shift is fixed.
- Java and Go are unsupported. Python dynamic calls and framework prefix composition
  may remain unresolved; static flows are inferences rather than runtime traces.
- HTTP metrics aggregate within each API process, not across multiple processes.
- Inspector tab IDs persist locally, but source text and labels do not. Access still
  requires server authorization, and inaccessible runs cannot be restored from storage.

Publish, tag, push, merge and public deployment are separate owner actions after every
mandatory gate passes. Nothing in this draft performs them.

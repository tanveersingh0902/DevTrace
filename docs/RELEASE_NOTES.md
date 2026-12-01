# DevTrace 0.2.0-rc.1 — draft, unreleased

Python package version: `0.2.0rc1`. This is release-candidate metadata, not a published
release or a declaration of production readiness. Mandatory gates remain in
[Phase 10](PHASE_10_MILESTONES.md).

The candidate combines immutable repository intake, versioned JavaScript/TypeScript and
Python analysis, dependency graphs and static flows, the Obsidian Aurora explorer,
grounded AI infrastructure, operational diagnostics and native deployment guidance.
Phase 10 adds mobile bottom sheets, persistent inspector IDs, a CSP-compatible theme
bootstrap and Windows/Linux setup, startup and diagnostics commands. It also fixes
quota-exhaustion classification for OpenAI and bounds the diagnostics database timeout.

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

- OpenAI live acceptance is blocked: the configured account's credit balance is exhausted
  (HTTP 429 `insufficient_quota`); no local Ollama model is available. The assistant stays
  disabled by default. Fixture tests are not proof of live answers.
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

# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| `main` and the latest 0.9.x release candidate | Yes: fixes land on `main` and in the next candidate |
| v0.8.0 and earlier | No: upgrade to 0.9.0. Later phases fixed security issues found in audits, e.g. the per-account login budget (Phase 13) |

There is no long-term maintenance branch yet. A release candidate certifies the software checks recorded in
[release finalization](docs/RELEASE_FINALIZATION.md), not a production deployment. Read the unverified hosting gates
there, and the [operations runbook](docs/OPERATIONS.md), before running a public instance. Include the affected
commit, branch or release in a report so maintainers can identify the relevant code and migrations.

## Security model in brief

- Imported repositories are parsed, never executed. Intake rejects path traversal, links, oversized archives and
  non-public GitHub targets.
- Passwords use Argon2id. Access tokens are short-lived. Refresh tokens rotate, and reuse revokes the whole family.
  Login is rate-limited per address and per account.
- Every project route checks membership and role. The API runs as a least-privilege database role that cannot
  alter sealed results.
- AI providers receive only bounded, redacted evidence from the snapshot, and answers without verified citations
  are rejected.

Repository contents are untrusted input. Do not execute imported code to reproduce a
report. Preserve project authorization, private AI history, immutable snapshot hashes,
SSRF protections and the separation between database owner and runtime roles.

## Report a suspected vulnerability privately

1. Open the repository's **Security** tab and select **Report a vulnerability** if available. The form sends the report privately to maintainers. [GitHub private reporting guide](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately)
2. If the button is unavailable, use a private contact method a maintainer lists on their GitHub profile. If none is listed, open a blank issue asking only for a private reporting channel. Withhold all technical details until a private channel is available.
3. In private, include the affected component, commit, impact, and a minimal description of what you observed. Remove passwords, tokens, personal data, and private source code from examples and logs.

Keep details and proposed patches out of public issues, discussions, and pull requests while maintainers assess the report. Coordinate a fix and disclosure timing in the private thread.

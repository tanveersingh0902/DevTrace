# Security policy

DevTrace is in development. Include the affected commit or branch in a report so maintainers can identify the relevant code and migrations.

There is no stable production release or supported long-term maintenance branch yet.
Release-candidate metadata does not certify production readiness. Check the
[release gates](docs/PHASE_10_MILESTONES.md) before operating a public instance.

Repository contents are untrusted input. Do not execute imported code to reproduce a
report. Preserve project authorization, private AI history, immutable snapshot hashes,
SSRF protections and the separation between database owner and runtime roles.

## Report a suspected vulnerability privately

1. Open the repository's **Security** tab and select **Report a vulnerability** if available. The form sends the report privately to maintainers. [GitHub private reporting guide](https://docs.github.com/en/code-security/how-tos/report-and-fix-vulnerabilities/report-privately)
2. If the button is unavailable, use a private contact method a maintainer lists on their GitHub profile. If none is listed, open a blank issue asking only for a private reporting channel. Withhold all technical details until a private channel is available.
3. In private, include the affected component, commit, impact, and a minimal description of what you observed. Remove passwords, tokens, personal data, and private source code from examples and logs.

Keep details and proposed patches out of public issues, discussions, and pull requests while maintainers assess the report. Coordinate a fix and disclosure timing in the private thread.

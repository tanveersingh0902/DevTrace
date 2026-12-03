# Native process supervision templates

These templates are reviewable operator inputs, not automatically installed services.
See [measured host acceptance](../docs/PHASE_10_MILESTONES.md) and [deployment](../docs/DEPLOYMENT.md).
Create a dedicated low-privilege account; protect `.env`, signing/provider secrets and storage.
API and worker share the database and absolute storage paths. Keep the migration owner
credentials separate from runtime credentials.

## Linux

Install the checkout at `/opt/devtrace` with `backend/.venv`, configuration at
`/etc/devtrace/devtrace.env`, and writable storage/temp directories beneath
`/var/lib/devtrace`. Set `SNAPSHOT_STORAGE_ROOT` and `ACQUISITION_TEMP_DIR` accordingly.
The environment file must use systemd EnvironmentFile syntax, with no shell expansion.

Validate before installing:

```bash
systemd-analyze verify ops/systemd/devtrace-api.service ops/systemd/devtrace-worker@.service
```

After reviewing paths/accounts, copy units to `/etc/systemd/system`, reload the daemon,
and enable `devtrace-api` and `devtrace-worker@1`. Verify health, queue processing and
restart after a killed process on a disposable database before enabling public traffic.
`devtrace-backup.timer` runs `scripts/backup.py` daily. Put the owner-role `PG_BACKUP_URL` in
`/etc/devtrace/backup.env`, not in the runtime environment file, and wire `OnFailure=` to alerting.
Procedures: [operations runbook](../docs/OPERATIONS.md).
The units use one API process for coherent in-memory HTTP metrics. Stop timeouts allow
the default five-minute job deadline; adjust them if configuring longer job deadlines.

## Windows

`run-service.ps1` propagates subprocess failures so the supervisor can restart the process.
The XML is a **Task Scheduler template**, not a native SCM service definition. Import
two copies, with distinct names and `-Process api` / `-Process worker`, after replacing
the checkout path and account. Use the Task Scheduler credential prompt; never store
passwords in XML or command lines. The account needs batch-logon rights, checkout read
access and private storage write access. Review task history and exit codes.

Tasks restart up to three times at one-minute intervals, do not expire after 72 hours,
and do not stop merely because the machine switches to battery. A hard Task Scheduler
stop is not guaranteed to deliver a graceful worker signal; leases and fencing recover
lost analysis jobs, while interrupted billed AI requests fail rather than replay.
For reliable SCM stop signaling, evaluate a service wrapper separately on the target host.

Required host checks: boot startup, failed preflight exit status, crash restart, graceful
shutdown where supported, lease recovery, private log/secret permissions and health probes.
Parsing these templates is not evidence that those runtime checks passed.

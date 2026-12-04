# Error report fields

Tags after a field:
- `(new)` means the server cannot provide it today and it needs extra work, described in the note.
- `(file)` means it is sent as a file in the report archive, not as a field in `report.json`.

## Common (every report)

A field that does not apply to a report is not sent: it is left out of `report.json` (`omitempty`), and a file that does not exist is left out of the archive.

### Identity

- [x] `report_id`
- [x] `created_at`
- [x] `group`: `check` | `discover` | `sync`
- [x] `kind`, one per group:
  - check: `source` | `destination`
  - discover: `discover` | `stream_difference`
  - sync: `sync` | `clear_destination`
- [x] `run_id`: the operation ID for check and discover, the workflow ID for sync.
- [x] `status`:
  - check: `connection_failed` (the check ran and returned FAILED) | `workflow_failed`
  - discover: `workflow_failed`
  - sync: the Temporal status, such as `failed`, `timed_out`, `terminated`
- [x] `error_message`, full, not capped. Only the Slack summary message clips it for display, because Slack limits a text block to 3000 characters. For sync it is the failure headline read from the Temporal close event `(new)` - the server does not read it today.

### Install

- [x] `olake_ui_version`
- [x] `deployment`: `docker` | `kubernetes`
- [x] `storage_mode`: `nfs` | `s3`
- [x] `gitops_mode`: `kubernetes` | `file`, not sent when GitOps is off - from `appconfig.GitOpsMode`.
- [x] `os`
- [x] `arch`

### Connector

- [x] `source_type`: driver name, such as `postgres` or `mongodb`. For a destination check, it is the source driver whose image ran the test.
- [x] `source_version`
- [x] `destination_type`: `iceberg` or `parquet`. Not sent for a source check, or for a discover without a destination.
- [x] `destination_version`
- [x] `catalog_type`: the Iceberg catalog, such as `glue` or `rest`. Not sent when there is no Iceberg destination.
- [x] `connector_image`: the image the worker starts to run the command, for example `olakego/source-postgres:v0.2.7`. The server cannot see a private registry prefix, which only the worker knows; `worker.log` has the full name.

### Context

- [x] `flow` (page): `create` | `edit` | `job_create` | `job_edit` | `job_history`
- [x] `job_id`: not sent for a check, or for a discover on a new job.
- [x] `job_name`

### Written by the user

- [x] `note` (optional)
- [x] `contact` (optional)

### Files

- [x] `source_config.json`, masked `(file)`
- [x] `destination_config.json`, masked `(file)`
- [x] `olake.log` connector log `(file)`
- [x] `worker.log` `(file)`

## check

- [x] `output.json`: connection status, message, prerequisite checks such as CDC checks `(file)`

## discover

- [x] `max_discover_threads`
- [x] `target_query_engines`
- [x] `stream_count`: number of streams discovered, when `streams.json` was written
- [x] `streams.json` `(file)`

## sync

### Job and run

- [x] `frequency`
- [x] `advanced_settings`
- [x] `trigger`: `schedule` | `manual`
- [x] `start_time`, `close_time`, `runtime`
- [x] `recent_runs`: the last 5 run statuses and times

### Files

- [x] `streams.json`, selected streams config `(file)`. Replaces the streams summary, which duplicated it.
- [x] `state.json` `(file)`
- [x] `stats.json` `(file)` - OLake writes it to the run directory during a sync. Included when present: it is missing when the sync failed before it reported progress.

## Masking

- [x] Configs: mask credential keys, as today.
- [x] Logs, error message, `state.json`, `streams.json`: replace exact matches of the secret values taken from that run's config. OLake's own code does not log credentials, but database driver errors and Java or cloud SDK exceptions can echo them, for example `mongodb://user:pass@host`. When no secret appears, this changes nothing.
- [x] Pattern masking in text: bearer tokens, AWS key IDs, `password=...`. Kept, since it is cheap and a leaked password in OLake's Slack is a trust problem.

## Delivery

- [x] One `report-<id>.tar.gz` per report, attached to the Slack thread under the summary message.
- [x] Reuse the job log download code (`server/internal/utils/log_utils.go`), which already builds a tar.gz of a run directory.
- [x] No size cap: the whole files are sent. Slack's own limit is 1 GB per file.
- [x] Multipart upload, streamed from disk, in place of a JSON body. This is what makes sending files without a cap possible.
- [x] S3 storage mode: there is no single `olake.log`. The worker uploads connector logs to S3 in pieces (`connector-000001-...log`, `connector-000002-...log`, ...). Put all the pieces in the tar.gz as they are, with no stitching.

### Send in two steps

- [x] Step 1, synchronous: the server posts `report.json` to the relay. The relay posts the Slack summary message and returns the report ID. The UI shows "Report sent" with the ID. This step still tells the user when the relay cannot be reached.
- [x] Step 2, background: the server uploads the tar.gz to the same Slack thread in a goroutine. The UI does not wait for it.
- [x] The background upload uses its own context, not the request context.
- [x] Retry about 3 times with backoff.
- [x] One upload at a time, so several reports do not saturate the user's network.
- [x] A final failure is logged on the server.
- [x] Accepted edge case: if the server restarts during an upload, the files are lost and only the summary stays in Slack. Add a code comment about this where the upload goroutine is started.

## Later (v1)

Not in v0, the first release of this feature.

- Worker version: set the version at build time and use it as the worker's Temporal identity, for example `olake-worker@v1.4.0`. The server reads it from the task queue pollers (`DescribeTaskQueue`). Needs a worker repo change.
- Last discover logs for a sync (`last_discover/olake.log`, `last_discover/worker.log`): when the user saves a job, the UI sends the ID of the discover that produced its streams, and the server stores it in a new `jobs` column, for example `last_discover_id`. Needs a DB migration. Jobs whose discover is older than the 30 day log retention have no discover logs.

## Dropped

- Reports for spec failures
- Telemetry user ID (`telemetry_user_id`)
- Attempt count on the page
- Run duration for check and discover: could come from Temporal. `DescribeWorkflowExecution` on `run_id` returns the start and close time.
- Streams summary for sync, replaced by `streams.json`
- Size cap and truncation

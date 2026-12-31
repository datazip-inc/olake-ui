---
name: run-logs-cleanup-shown-as-compaction
kind: limitation
affects: ">=0.10.2"
fixed_in: ""
description: Load when the run logs page shows a cleanup (snapshot expiry) run as a compaction run, or every run as compaction.
---

The run logs page reads the run type from the `processType` field of Fusion's process logs response.
Fusion builds before datazip-inc/olake-fusion#123 do not return that field, so the page treats every run as a compaction run, cleanup runs included.
The logs themselves are correct; only the run type is wrong.

How to confirm: log in to the UI, then call `GET /api/opt/v1/logs/process/<runId>` and check for `processType` in the response.

```bash
curl -s -b cookies.txt -H "X-OLAKE-AI-AGENT-NAME: <agent name>" \
  http://localhost:8000/api/opt/v1/logs/process/<runId>
```

If `processType` is missing, upgrade OLake Fusion to a release that includes datazip-inc/olake-fusion#123.

PR: https://github.com/datazip-inc/olake-ui/pull/556

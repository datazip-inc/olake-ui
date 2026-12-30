# Olake Server API Contract

The UI uses `123` as the project id (`:projectid`); the server accepts any non-empty value. It is there for a later multi-tenant setup.

## Base URL
```
http://localhost:8000
```

## AI agents

An AI agent (Claude Code, Cursor, Codex, Copilot or any other) that calls this API for a user sends
the header `X-OLAKE-AI-AGENT-NAME: <agent name>` on every call, for example `X-OLAKE-AI-AGENT-NAME: claude-code`.
Any non-empty value counts. OLake reports it as `is_ai_agent`, and the value (lower-cased; `other` when it
is not `[a-z0-9._-]` of at most 32 characters) as `ai_agent_name`, in its anonymous usage stats, including
on a sync the agent starts (scheduled syncs are not counted). When telemetry is turned off, nothing is
reported. Apart from the usage stats, the header changes only sync calls: see [Job Sync](#job-sync).
Details: [AGENTS.md](AGENTS.md).

## Async operations

Spec (`sources/spec`, `destinations/spec`), test connection (`sources/test`, `destinations/test`),
discover (`sources/streams`) and stream difference (`jobs/:id/stream-difference`) run a connector
container. Their POST starts the work and returns `202`:

```json
{
  "success": "boolean",
  "message": "string",
  "data": { "operation_id": "string" }
}
```

The payload documented for those endpoints below is the operation result.

- `GET /api/v1/project/:projectid/operations/:operationid?wait=N`: status. `wait` long-polls up to
  N seconds (capped at 10). `data`: `{ "status": "running" | "succeeded" | "failed", "error": "string" }`.
- `GET /api/v1/project/:projectid/operations/:operationid/result`: the result `data`. `409` while
  running, `404` for an unknown operation or one of another project, `500` when the operation failed.

Request validation (for example the catalog format of a stream difference) still fails on the
POST, before any operation starts.

## Authentication

`POST /login` sets the session cookie `olake-session` (HttpOnly, 30 days).
Every `/api/...` route needs that cookie and returns `401` without it.
When the server runs with `SESSION_ON=false`, no route checks it, but there is no signed-in user either:
creating or updating a source, destination or job, activating a job, and `/auth/check` still return `401`.

### Login

- **Endpoint**: `/login`
- **Method**: POST
- **Description**: Authenticate the user and set the `olake-session` cookie
- **Request Body**:
  ```json
  {
    "username": "string",
    "password": "string"
  }
  ```
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "username": "string"
    }
  }
  ```

### Signup

- **Endpoint**: `/signup`
- **Method**: POST
- **Description**: Register a new user
- **Request Body**:
  ```json
  {
    "email":"string",
    "username": "string",
    "password": "string"
  }
  ```
- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "email":"string",
      "username": "string"
    }
  }
  ```

### Check Authentication
- **Endpoint**: `/auth/check`
- **Method**: GET
- **Description**: Verify that the session cookie belongs to a valid user; `401` otherwise
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string"
  }
  ```

### Telemetry ID
- **Endpoint**: `/telemetry-id`
- **Method**: GET
- **Description**: The anonymous telemetry user ID and the OLake UI version. No session needed.
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "user_id": "string",
      "version": "string"
    }
  }
  ```

## Server

These routes need no session.

- `GET /health`: `{ "status": "ok" }`.
- `GET /metrics`: Prometheus metrics about sync runs. Returns `404` when `METRICS_ENABLED=false` or ingestion is off.
- `GET /swagger/*any`: the generated Swagger UI and spec (`server/docs/`).

## Users

### Create User
- **Endpoint**: `/api/v1/users`
- **Method**: POST
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:
  ```json
  {
    "username": "string",
    "password": "string",
    "email": "string"
  }
  ```
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "id": "integer",
      "username": "string",
      "email": "string"
    }
  }
  ```

### Get All Users
- **Endpoint**: `/api/v1/users`
- **Method**: GET
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**: `data` is a list of `{ "id": "integer", "username": "string", "email": "string" }`.

### Update User
- **Endpoint**: `/api/v1/users/:id`
- **Method**: PUT
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:
  ```json
  {
    "username": "string",
    "email": "string"
  }
  ```
- **Response**: `data` is `{ "id": "integer", "username": "string", "email": "string" }`.

### Delete User
- **Endpoint**: `/api/v1/users/:id`
- **Method**: DELETE
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string"
  }
  ```

## Sources

Sources, destinations, jobs, reports and operations are served only when ingestion is on (`ENABLE_INGESTION`); a Fusion-only install returns `404` for them.

### Get All Version Of Source 
- **Endpoint**: `/api/v1/project/:projectid/sources/versions`
- **Method**: GET
- **Description**: List the released versions of a source connector
- **Headers**: `Cookie: olake-session=<session id>`
- **Query Parameters**:
  - `type` _(required, string)_: source type, for example `postgres`
- **Response**:

  ```json
   {
    "success": "boolean",
    "message": "string",
    "data": {
     "version":["string","string"]
    }
  }
  ```
### Get Spec Of Source

- **Endpoint**: `/api/v1/project/:projectid/sources/spec`
- **Method**: POST
- **Description**: Give spec based on source type. With `available_query_engines: true` it returns the connector's query engine matrix instead of the UI spec.
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:
  ```json
  {
    "type":"string",
    "version": "string",
    "available_query_engines": "boolean (optional)"
  }
  ```
- **Response**: `202` with `operation_id` (see [Async operations](#async-operations)). Operation result:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "spec": {
        "jsonschema": "object",
        "uischema": "string"
      }
    }
  }
  ```
  When `available_query_engines` is set and the connector image is too old to support it, the POST answers `200` at once with `data: { "type", "version", "spec": null }`.

### Source Test Connection

- **Endpoint**: `/api/v1/project/:projectid/sources/test`
- **Method**: POST
- **Description**: Test configured source configuration
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:

  ```json
  {
    "type":"string",
    "version":"string",
    "config": "json"
  }
  ```

- **Response**: `202` with `operation_id` (see [Async operations](#async-operations)). Operation result:

  ```json
{
   "success": "boolean",
  "message": "string",
  "data": {
    "connection_result": {
      "message": "string",
      "status": "string",
      "prerequisites": [ // optional, sources with CDC checks only
        {"name": "string", "required": "boolean", "passed": "boolean", "current_value": "string", "recommended_value": "string", "description": "string", "error": "string (optional: why the check could not be evaluated)"}
      ]
    },
    "logs": "json"
  }
}
  ```

### Create Source

- **Endpoint**: `/api/v1/project/:projectid/sources`
- **Method**: POST
- **Description**: Create a new source
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:
  ```json
  {
    "name": "string",
    "type": "string",
    "version": "string",
    "config": "json"
  }
  ```
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": { // the request body
        "name": "string",  
        "type": "string", 
        "version":"string", 
        "config": "json"
      }
  }
  ```

### Get All Sources

- **Endpoint**: `/api/v1/project/:projectid/sources`
- **Method**: GET
- **Description**: Retrieve all sources
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": [
      {
        "id": "integer",
        "name": "string",
        "type": "string",
        "version": "string",
        "config": "json",
        "created_at": "timestamp",
        "updated_at": "timestamp",
        "created_by": "string", // only username of user
        "updated_by": "string", // only username of user,
        "jobs": [
          {
            "name": "string",
            "id": "integer",
            "activate": "boolean",
            "last_run_time": "timestamp",
            "last_run_state": "string",
            "destination_name": "string",
            "destination_type": "string"
          }
        ]
      }
    ]
  }
  ```

### Get Source

- **Endpoint**: `/api/v1/project/:projectid/sources/:id`
- **Method**: GET
- **Description**: Retrieve a single source by id
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "id": "integer",
      "name": "string",
      "type": "string",
      "version": "string",
      "config": "json",
      "created_at": "timestamp",
      "updated_at": "timestamp",
      "created_by": "string",
      "updated_by": "string",
      "jobs": [
        {
          "name": "string",
          "id": "integer",
          "activate": "boolean",
          "last_run_time": "timestamp",
          "last_run_state": "string",
          "destination_name": "string",
          "destination_type": "string"
        }
      ]
    }
  }
  ```


### Update Source

- **Endpoint**: `/api/v1/project/:projectid/sources/:id`
- **Method**: PUT
- **Description**: Update an existing source
- **Headers**: `Cookie: olake-session=<session id>`
- **Version**: a version below `MinStreamsV2Version` returns `400` when any job of the source
  stores `available_streams_config` + `selected_streams_config`.
- **Request Body**:
  ```json
  {
    "name": "string",  
    "type": "string", 
    "version":"string", 
    "config": "json"
  }
  ```
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": { // send same back
      "name": "string",  
      "type": "string", 
      "version":"string",
      "config": "json"
    }
  }
  ```

### Delete Source 

- **Endpoint**: `/api/v1/project/:projectid/sources/:id`
- **Method**: DELETE
- **Description**: Delete a source
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:
```json
  {
      "success": "boolean",
      "message": "string",
      "data": { 
        "name": "string" // name of the deleted source
      }
  }
```



## Destinations
### Get All Version Of Destinations 
- **Endpoint**: `/api/v1/project/:projectid/destinations/versions`
- **Method**: GET
- **Description**: List the released versions of a destination type
- **Headers**: `Cookie: olake-session=<session id>`
- **Query Parameters**:
  - `type` _(required, string)_: destination type, for example `iceberg`
- **Response**:

  ```json
   {
    "success": "boolean",
    "message": "string",
    "data": {
     "version":["string","string"]
    }
  }
  ```
### Destination Spec
- **Endpoint**: `/api/v1/project/:projectid/destinations/spec`
- **Method**: POST
- **Description**: Give spec based on destination type
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:
  ```json
  {
    "type":"string",
    "version": "string"
  }
  ```
- **Response**: `202` with `operation_id` (see [Async operations](#async-operations)). Operation result:
  ```json
 {
    "success": "boolean",
    "message": "string",
    "data": {
      "spec": {
        "jsonschema": "object",
        "uischema": "string"
      }
    }
  }
  ```

### Test Destination 

- **Endpoint**: `/api/v1/project/:projectid/destinations/test`
- **Method**: POST
- **Description**: Test configured destination configuration
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:

  ```json
  {
    "type": "string",
    "version": "string",
    "config": "json",
    "source_type": "string (optional: the source driver whose image runs the test)",
    "source_version": "string (optional)"
  }
  ```

- **Response**: `202` with `operation_id` (see [Async operations](#async-operations)). Operation result:
  ```json
 {
  "success": "boolean",
  "message": "string",
  "data": {
    "connection_result": {
      "message": "string",
      "status": "string"
    },
    "logs": "json"
  }
}
  ```

### Create Destination

- **Endpoint**: `/api/v1/project/:projectid/destinations`
- **Method**: POST
- **Description**: Create a new destination
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:
  ```json
  {
    "name": "string",
    "type": "string",
    "config": "json",
    "version":"string"
  }
  ```
- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "name": "string",
      "type": "string",
      "config": "json",
      "version":"string" // to create a job same version of destination and same version of source required
    }
  }
  ```

### Get All Destinations

- **Endpoint**: `/api/v1/project/:projectid/destinations`
- **Method**: GET
- **Description**: Retrieve all destinations
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:
  ```json
{
    "success": "boolean",
    "message": "string",
    "data": [
      {
        "id": "integer",
        "name": "string",
        "type": "string",
        "config": "json",
        "version": "string",
        "created_at": "timestamp",
        "updated_at": "timestamp",
        "created_by": "string", // username only
        "updated_by": "string", // username only
        "jobs": [
          {
            "name": "string",
            "id": "integer",
            "activate": "boolean",
            "last_run_time": "timestamp",
            "last_run_state": "string",
            "source_name": "string",
            "source_type": "string"
          }
        ]
      }
    ]
  }
  ```

### Update Destination

- **Endpoint**: `/api/v1/project/:projectid/destinations/:id`
- **Method**: PUT
- **Description**: Update an existing destination
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:
  ```json
  {
    "name": "string",
    "type": "string",
    "config": "json",
    "version":"string"
  }
  ```
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "name": "string",
      "type": "string",
      "version":"string",
      "config": "json"
    }
  }
  ```

### Get Destination

- **Endpoint**: `/api/v1/project/:projectid/destinations/:id`
- **Method**: GET
- **Description**: Retrieve a single destination by id
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "id": "integer",
      "name": "string",
      "type": "string",
      "version": "string",
      "config": "json",
      "created_at": "timestamp",
      "updated_at": "timestamp",
      "created_by": "string",
      "updated_by": "string",
      "jobs": [
        {
          "name": "string",
          "id": "integer",
          "activate": "boolean",
          "last_run_time": "timestamp",
          "last_run_state": "string",
          "source_name": "string",
          "source_type": "string"
        }
      ]
    }
  }
  ```

### Delete Destination

- **Endpoint**: `/api/v1/project/:projectid/destinations/:id`
- **Method**: DELETE
- **Description**: Delete a destination
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:

```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "name": "string"
    }
  }
```

## Jobs

### Create Job

- **Endpoint**: `/api/v1/project/:projectid/jobs`
- **Method**: POST
- **Description**: Create a new job
- **Headers**: `Cookie: olake-session=<session id>`
- **Streams format**: send the catalog as `streams_config`, or as `available_streams_config` +
  `selected_streams_config` (always both; source version ≥ `MinStreamsV2Version`). An invalid
  catalog format returns `400`.
- **Source and destination**: send the `id` of an existing one to use it as stored. Send the source's
  `version` along with its `id`: the v2 catalog check reads it from the request, and fails with `400`
  without it. The other fields are then ignored. Without `id` the server creates a new one, and a name
  already in use fails with `500`.
- **Request Body**:

  ```json
  {
    "name": "string",
    "source": {
      "id": "integer", // of an existing source; without it a new one is created
      "name": "string",
      "type": "string",
      "config": "json",
      "version": "string"
    },
    "destination": {
      "id": "integer", // of an existing destination; without it a new one is created
      "name": "string",
      "type": "string",
      "config": "json",
      "version": "string"
    },
    "frequency": "string",
    "activate": "boolean (optional)",
    "advanced_settings": {                  // optional
      "max_discover_threads": "integer",
      "index_required": "boolean",
      "target_query_engines": ["string"]
    },
    "streams_config": "string",             // legacy jobs; JSON-encoded catalog
    "available_streams_config": "string",   // v2 jobs only; JSON-encoded catalog
    "selected_streams_config": "string"     // v2 jobs only; JSON-encoded catalog
  }
  ```

- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string"
  }
  ```

### Get All Jobs

- **Endpoint**: `/api/v1/project/:projectid/jobs`
- **Method**: GET
- **Description**: Retrieve all jobs
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": [
      {
        "id": "int",
        "name": "string",
        "source": {
          "id": "int",
          "name": "string",
          "type": "string",
          "version": "string"
        },
        "destination": {
          "id": "int",
          "name": "string",
          "type": "string",
          "version": "string"
        },
        "frequency": "string",
        "last_run_time": "timestamp",
        "last_run_state": "string",
        "last_run_type": "string", // "sync" or "clear"
        "last_run_id": "string",   // workflow ID of the last run; opens its logs
        "created_at": "timestamp",
        "updated_at": "timestamp",
        "activate": "boolean",
        "created_by":  "string", // username 
        "updated_by":  "string", // username
        "advanced_settings": "json" // optional
      }
    ]
  }
  ```

### Get Job

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id`
- **Method**: GET
- **Description**: Retrieve a single job by id
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "id": "int",
      "name": "string",
      "source": {
        "id": "int",
        "name": "string",
        "type": "string",
        "config": "json",
        "version": "string"
      },
      "destination": {
        "id": "int",
        "name": "string",
        "type": "string",
        "config": "json",
        "version": "string"
      },
      "streams_config": "json",               // legacy jobs only
      "available_streams_config": "json",     // v2 jobs only
      "selected_streams_config": "json",      // v2 jobs only
      "frequency": "string",
      "last_run_time": "timestamp",
      "last_run_state": "string",
      "last_run_type": "string",
      "last_run_id": "string",
      "created_at": "timestamp",
      "updated_at": "timestamp",
      "activate": "boolean",
      "created_by":  "string",
      "updated_by":  "string",
      "advanced_settings": "json"
    }
  }
  ```

### Update Job

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id`
- **Method**: PUT
- **Description**: Update an existing job
- **Headers**: `Cookie: olake-session=<session id>`
- **Streams format**: send the catalog as `streams_config`, or as `available_streams_config` +
  `selected_streams_config` (always both; source version ≥ `MinStreamsV2Version`). A job that
  stores `available_streams_config` + `selected_streams_config` cannot switch back to
  `streams_config`. An invalid catalog format returns `400`.
- **Source and destination**: send the `id` of an existing one to use it as stored. Send the source's
  `version` along with its `id`: the v2 catalog check reads it from the request, and fails with `400`
  without it. The other fields are then ignored. Without `id` the server creates a new one, and a name
  already in use fails with `500`.
- **Request Body**:

  ```json
  {
    "name": "string",
    "source": {
      "id": "integer", // of an existing source; without it a new one is created
      "name": "string",
      "type": "string",
      "config": "json",
      "version": "string"
    },
    "destination": {
      "id": "integer", // of an existing destination; without it a new one is created
      "name": "string",
      "type": "string",
      "config": "json",
      "version": "string"
    },
    "frequency": "string",
    "streams_config": "string",             // legacy jobs; JSON-encoded catalog
    "available_streams_config": "string",   // v2 jobs only; JSON-encoded catalog
    "selected_streams_config": "string",    // v2 jobs only; JSON-encoded catalog
    "difference_streams": "string",
    "activate": "boolean", // always send the current value; see below
    "advanced_settings": "json" // same shape as on create; leaving it out erases the stored settings
  }
  ```

  - `activate`: always send the job's current value. This call does not pause or resume the schedule; use
    `POST /api/v1/project/:projectid/jobs/:id/activate` for that.
  - Send `advanced_settings` with every update: without it, the job's stored settings are erased.

- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string"
  }
  ```





### Delete Job

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id`
- **Method**: DELETE
- **Description**: Delete a job
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:

```json
{
    "success": "boolean",
    "message": "string"
}
```

### Source Associated Streams (Discover Catalog)

- **Endpoint**: `/api/v1/project/:projectid/sources/streams`
- **Method**: POST
- **Description**: Discover the source's streams.
  - existing job (`job_id` >= 0): discovers from the job's stored catalog and returns it in the
    fields the job stores it in.
  - new job (`job_id` = -1): returns `available_streams` + `selected_streams` when the driver writes
    them (version ≥ `MinStreamsV2Version`), otherwise `streams_config`.
  - Exactly one format is set; the fields of the other format are `null`. Check
    `available_streams` first, then fall back to `streams_config`.
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:

  ```json
  {
    "name": "string",
    "type": "string",
    "version": "string",
    "config": "json",
    "job_id": "integer",
    "job_name": "string",
    "max_discover_threads": "integer (optional)",
    "target_query_engines": ["string"],     // optional; resend on every discover
    "destination_config": "string (optional: narrows available_update_types to what the destination can apply)"
  }
  ```

- **Response**: `202` with `operation_id` (see [Async operations](#async-operations)). The operation
  result is below; each field is a catalog file as a JSON object, exactly as the CLI wrote it. Job create
  and update take each catalog as a JSON-encoded string (`JSON.stringify` it first); an object gets a `400`.
  - `streams_config`: `streams.json`, `{ streams, selected_streams }`; `selected_streams` entries are
    fully written out.
  - `available_streams`: `available_streams.json`, which holds `streams`.
  - `selected_streams`: `selected_streams.json`, `{ selected_streams }`; entries are sparse
    (`normalization`/`append_mode`/`update_type` fall back to `default_stream_properties`, absent
    `selected_columns` means all columns, `sync_mode`/`cursor_field`/`destination_*` override the
    stream's values).

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "streams_config": "json",            // legacy; null for split
      "available_streams": "json",         // split; null for legacy
      "selected_streams": "json"           // split; null for legacy
    }
  }
  ```

### Job Sync

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id/sync`
- **Method**: POST
- **Description**: Sync the job
- **Headers**: `Cookie: olake-session=<session id>`; an AI agent also sends `X-OLAKE-AI-AGENT-NAME: <agent name>`
- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "message": "string"
    }
  }
  ```

- **Agent syncs**: with `X-OLAKE-AI-AGENT-NAME`, the run starts through the job's schedule, marked as agent-driven. For about a second, while the run starts, the schedule is paused with the note `agent sync starting`.
- **Errors** (status 500, `message` starts with `failed to trigger sync:`):
  - `a sync is starting, try again`: an agent sync is starting on this job. Retry after a second.
  - `a sync is already running`: agent syncs only. A run of the job is going, so no agent run starts.
  - `the job's schedule is paused, try again later`: agent syncs only. The schedule is paused for a reason other than an agent sync, such as a clear destination.

### Activate/Inactivate Job

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id/activate`

- **Method**: POST
- **Description**: Update the activate status of job
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:

  ```json
  {
   "activate": "boolean"
  }
  ```

- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string"
  }
  ```

### Job Tasks

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id/tasks`
- **Method**: GET
- **Description**: Give the History of jobs
- **Headers**: `Cookie: olake-session=<session id>`

- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": [
      {
        "file_path": "string",
        "start_time": "timestamp",
        "runtime": "string",   // for example "1m30s"
        "status": "string",
        "job_type": "string"   // "sync" or "clear"
      }
    ]
  }
  ```
### cancel Job workflow

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id/cancel`
- **Method**: GET
- **Description**: Cancel the job workflow
- **Headers**: `Cookie: olake-session=<session id>`

- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string"
  }
  ```

### Fetch Job Task Logs

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id/tasks/:taskid/logs`
- **Method**: POST
- **Description**: Fetch logs for a specific job task with cursor-based pagination supporting both older and newer directions. Sync logs come from the connector (`olake.log`, or `connector-*` chunks in S3 storage mode); worker logs come from the worker that ran the job (`worker.log`, or `logs/worker/worker-*` chunks in S3 mode). With `source=all` both are merged by time.
- **Headers**: `Cookie: olake-session=<session id>`
- **Query Params**:
  - `source` _(optional, string)_: `"all"` (default), `"sync"` or `"worker"`.
  - `cursor` _(optional, string)_: opaque cursor from a previous response (`older_cursor` / `newer_cursor`). Omit or send empty for tailing from the end.
  - `limit` _(optional, number)_: number of log entries to return. Defaults to `1000`, capped at `5000`.
  - `direction` _(optional, string)_: `"older"` (default) to read towards the start of the file, or `"newer"` to read towards the end.
- **Request Body**:

  ```json
  {
    "file_path": "string"
  }
  ```

- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "logs": [
        {
          "level": "string",
          "time": "string", // RFC3339, UTC
          "message": "string",
          "source": "string", // "sync" or "worker"
          "tip": "boolean" // optional, true for recommendation lines
        }
      ],
      "older_cursor": "string", // opaque, position before the first returned line
      "newer_cursor": "string", // opaque, position after the last returned line
      "has_more_older": "boolean",
      "has_more_newer": "boolean"
    }
  }

  ```

### Download Job Logs

---

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id/logs/download`
- **Method**: GET
- **Description**: Download all log files and state.json for a specific job task as a compressed tar.gz archive. The archive includes all files from the sync logs directory and the state.json file.
- **Headers**: `Cookie: olake-session=<session id>`
- **Query Parameters**:
  - `file_path` _(required, string)_: file path of the task (the `file_path` of a task from Job Tasks)

- **Response**:  
  When requested, the browser will start downloading a file named `job-{id}-logs-{timestamp}.tar.gz`, which is a compressed archive containing all logs and the state file.  
  - **Content-Type**: `application/gzip`  
  - **Content-Disposition**: `attachment; filename="job-{id}-logs-{timestamp}.tar.gz"`  
  - **Cache-Control**: `no-cache`  
  - **Body**: Binary stream (tar.gz archive)  
  - **Archive Structure**:
    ```
    job-{id}-logs-{timestamp}.tar.gz
    ├── logs/
    │   ├── olake.log
    │   ├── worker.log
    │   └── [other log files]
    └── state.json  
    ```

### Check Unique Name
---

- **Endpoint**: `/api/v1/project/:projectid/check-unique`
- **Method**: POST
- **Description**: Check if a name is unique for a given entity type (job, source, or destination)
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:

  ```json
  {
    "name": "string",
    "entity_type": "job" | "source" | "destination"
  }
  ```

- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
     "unique": "boolean" // always true; a taken name returns 409
    }
  }
  ```

- **Errors**: `400` invalid request, `409` the name is already taken.


### Clear destination for a Job
---

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id/clear-destination`
- **Method**: POST
- **Description**: clears the destination data
- **Headers**: `Cookie: olake-session=<session id>`

- **Response**: 

  ```json
  {
    "success": "boolean",
    "message": "string"
  }
  ```

### Get Clear Destination Status
---

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id/clear-destination`
- **Method**: GET
- **Description**: Get the status of clear destination operation for a job
- **Headers**: `Cookie: olake-session=<session id>`

- **Response**: 

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "running": "boolean"
    }
  }
  ```
  
### Difference Streams
- **Endpoint**: `/api/v1/project/:projectid/jobs/:id/stream-difference`
- **Method**: POST
- **Description**: returns the stream difference between the job's saved catalog and the updated
  one. Send the updated catalog as `updated_streams_config` or as
  `updated_available_streams_config` + `updated_selected_streams_config`. An invalid catalog
  format returns `400` before any operation starts.
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:

  ```json
  {
    "updated_streams_config": "json", // legacy format
    "updated_available_streams_config": "json", // split format
    "updated_selected_streams_config": "json" // split format
  }
  ```

- **Response**: `202` with `operation_id` (see [Async operations](#async-operations)). Operation
  result (for a split catalog, `difference_streams` is `difference_selected_streams.json`):

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "difference_streams": "json"
    }
  }
  ```

### Get System Settings

---

- **Endpoint**: `/api/v1/project/:projectid/settings`
- **Method**: GET
- **Description**: Get system-level settings for a project (including webhook alert URL).
- **Headers**: `Cookie: olake-session=<session id>`

- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "id": "number",
      "project_id": "string",
      "webhook_alert_url": "string"
    }
  }
  ```

### Update System Settings

---

- **Endpoint**: `/api/v1/project/:projectid/settings`
- **Method**: PUT
- **Description**: Update system-level settings for a project.
- **Headers**: `Cookie: olake-session=<session id>`

- **Request Body**:

  ```json
  {
    "id": "number (optional)",
    "project_id": "string",
    "webhook_alert_url": "string"
  }
  ```

- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string"
  }
  ```


## Platform

### Get Release Updates

---

- **Endpoint**: `/api/v1/platform/releases`
- **Method**: GET
- **Description**: Fetch release metadata for Olake UI and Worker, Helm, and Olake.
- **Headers**: `Cookie: olake-session=<session id>`
- **Query Parameters**:
  - `limit` _(optional, number)_: Max number of releases to fetch for each component.

- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "features": {
        "releases": ["json"]
      },
      "olake_ui_worker": {
        "current_version": "string",
        "releases": ["json"]
      },
      "olake_helm": {
        "releases": ["json"]
      },
      "olake": {
        "current_version": "string",
        "releases": ["json"]
      }
    }
  }
  ```

### Module Status

- **Endpoints**: `/api/v1/platform/ingestion/status`, `/api/v1/platform/opt/status`
- **Method**: GET
- **Description**: Whether the ingestion module and the optimization (Fusion) module are on.
- **Headers**: `Cookie: olake-session=<session id>`
- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "enabled": "boolean"
    }
  }
  ```

## Reports

### Send Issue Report

---

- **Endpoint**: `/api/v1/project/:projectid/reports`
- **Method**: POST
- **Description**: Report a failed test connection, discover or sync run to the OLake maintainers.
  The server reads the run's error, configs and logs, removes credentials, and sends the report with the run's files to OLake's Slack as plain text files.
  The catalog files are left out, and a connector log too large to send whole is sent as its head, a few windows from the middle and its tail.
  It answers once the report is delivered, which can take a minute or two for large logs, so allow a long client timeout.
- **Headers**: `Cookie: olake-session=<session id>`
- **Request Body**:

  ```json
  {
    "group": "check | discover | sync",
    "run_id": "string, the operation ID of a check or discover, or the workflow ID of a sync run",
    "ui_flow": "create | edit | job_create | job_edit | job_history",
    "operation": "source_check | destination_check, required for a check",
    "source_type": "string, optional",
    "source_version": "string, optional",
    "destination_type": "string, optional",
    "destination_version": "string, optional",
    "job_id": "number, required for a sync",
    "job_name": "string, optional",
    "max_discover_threads": "number, optional",
    "target_query_engines": ["string"],
    "error_message": "string, optional, used only when the server cannot read the failure from the run",
    "contact": "string, optional email for a follow-up"
  }
  ```

- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "report_id": "string, names the report for the OLake team, for example 01KCAXJ3V8Q4N7E2T5W9Y6Z0BM"
    }
  }
  ```

- **Errors**: `400` invalid request, `404` run not found, `502` the report could not be delivered.

## Operations

`GET /api/v1/project/:projectid/operations/:operationid` and `GET /api/v1/project/:projectid/operations/:operationid/result`: see [Async operations](#async-operations).

## Optimization (Fusion)

Served only when optimization is on (`ENABLE_OPTIMIZATION`). Every route needs the session cookie.

- `GET /api/opt/v1/catalog/resources/spec`: the catalog form spec, `data: { "spec": object }`.
- `POST /api/opt/v1/catalog`: create a catalog; the body is the catalog config as JSON.
- `GET /api/opt/v1/catalog/:catalog`: the catalog's config.
- `PUT /api/opt/v1/catalog/:catalog`: update a catalog; the body is the catalog config as JSON. Its `catalog_name` must be the same as `:catalog`: the server updates the catalog named in the body and ignores the path.
- `DELETE /api/opt/v1/catalog/:catalog`: delete a catalog.
- `GET /api/opt/v1/:catalog/:database/tables`: the database's tables with their size, health score, last minor, major, full and snapshot expiry runs, and whether optimization is enabled.
- `PUT /api/opt/v1/:catalog/:database/tables/config`: set optimization properties on tables:

  ```json
  {
    "tables": ["string"],
    "sql_input": {
      "minor_cron": "string",
      "major_cron": "string",
      "full_cron": "string",
      "target_file_size": "integer", // in MB
      "enabled_for_optimization": "string",
      "snapshot_expiry_enabled": "string",
      "snapshot_expiry_cron": "string",
      "snapshot_keep_duration": "string",
      "snapshot_keep_min_count": "integer"
    }
  }
  ```

  Omitted `sql_input` fields leave the table's value unchanged.

  Response:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "sessionId": "string",
      "success": "boolean",
      "logs": ["string"]
    }
  }
  ```

  The call answers `200` with the outer `success: true` even when the SQL failed. Check `data.success` and
  `data.logs`: Fusion can report a failed query as finished, and then only the logs show the error.
- Any other `/api/opt/v1/*` path is forwarded to Fusion's `/api/ams/v1/*` API, and its JSON answer is returned as `data`.

## Internal

Not for clients. They need no session and, like the ingestion routes, exist only when ingestion is on.
The Temporal worker calls the sync-telemetry route (`OLAKE_CALLBACK_URL`).

- `POST /internal/worker/callback/sync-telemetry`: sync telemetry events from the worker.
- `POST /internal/project/:projectid/jobs/:id/clear-destination/recover`: restore the sync schedule after a failed clear destination.
- `PUT /internal/project/:projectid/jobs/:id/statefile`: save a job's state, body `{ "state_file": "string" }`.

## Error Responses

All endpoints return errors in this shape; `message` describes the failure. The common codes are:

### 400 Bad Request

```json
{
  "success": false,
  "message": "Bad request"
}
```

### 401 Unauthorized

```json
{
  "success": false,
  "message": "Authentication required"
}
```

### 404 Not Found

```json
{
  "success": false,
  "message": "Resource not found"
}
```

### 500 Internal Server Error

```json
{
  "success": false,
  "message": "Internal server error"
}
```

## CORS Configuration

CORS headers are sent only when `RUN_MODE=localdev` (what `make start-backend` sets), for the Vite dev server:

- Origin: the request's `Origin`, echoed back
- Methods: GET, POST, PUT, DELETE, OPTIONS, PATCH
- Headers: Origin, Authorization, Content-Type, Accept
- Credentials: true

In other run modes the server serves the frontend itself, so requests are same-origin.

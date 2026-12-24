# Olake Server API Contract

### For now use olake as project id, later on it can be used to make multitenant system

## Base URL
```
http://localhost:8080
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

- `GET /api/v1/project/:projectid/operations/:operationid?wait=N` — status. `wait` long-polls up to
  N seconds (capped at 10). `data`: `{ "status": "running" | "succeeded" | "failed", "error": "string" }`.
- `GET /api/v1/project/:projectid/operations/:operationid/result` — the result `data`. `409` while
  running, `404` for an unknown operation or one of another project, `500` when the operation failed.

Request validation (for example the catalog format of a stream difference) still fails on the
POST, before any operation starts.

## Authentication

### Login

- **Endpoint**: `/login`
- **Method**: POST
- **Description**: Authenticate user and get access token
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
- **Endpoint**: `/auth`
- **Method**: GET
- **Description**: Verify if user is authenticated
- **Headers**: `Authorization: Bearer <token>` // we are using cookie currently so frontend take care accordingly
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "username": "string" // can be user id let us discuss, else let us store username in session
    }
  }
  ```

## Sources
### Get All Version Of Source 
- **Endpoint**: `/api/v1/project/:projectid/sources/versions`
- **Method**: GET
- **Description**: Give spec based on source type
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
  ```json
  {
    "type":"string",
  }
  ```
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
- **Method**: GET
- **Description**: Give spec based on source type
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
  ```json
  {
    "type":"string",
    "version": "string",
    "type":"string",
    "version": "string",
  }
  ```
- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "type": "string",
      "version": "string",
      "spec": {
        "jsonschema": "object",
        "uischema": "string"
      }
    }
  }
  ```

### Source Test Connection

- **Endpoint**: `/api/v1/project/:projectid/sources/test`
- **Method**: POST
- **Description**: Test configured source configuration
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:

  ```json
  {
    "type":"string",
    "version":"string",
    "config": "json"
  }
  ```

- **Response**:

  ```json
{
   "success": boolean,
  "message": "string",
  "data": {
    "connection_result": {
      "message": "string",
      "status": "string",
      "prerequisites": [ // optional, sources with CDC checks only
        {"name": "string", "required": boolean, "passed": boolean, "current_value": "string", "recommended_value": "string", "description": "string", "error": "string (optional: why the check could not be evaluated)"}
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
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
  ```json
  {
    "name": "string",  // we have to make sure in database that it must also unique according to project id (for doubt let us discuss)
    "type": "string", 
    "version":"string", // this field need to be shown on frontend as well, we discussed at time of design as well
    "config": "json"
  }
  ```
- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": { // whatever received send back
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
- **Headers**: `Authorization: Bearer <token>`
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
            "dest_name": "string"
          }
        ]
      }
    ]
  }


### Get Source

- **Endpoint**: `/api/v1/project/:projectid/sources/:id`
- **Method**: GET
- **Description**: Retrieve a single source by id
- **Headers**: `Authorization: Bearer <token>`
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
          "dest_name": "string"
        }
      ]
    }
  }
  ```


### Update Source

- **Endpoint**: `/api/v1/project/:projectid/sources/:id`
- **Method**: PUT
- **Description**: Update an existing source
- **Headers**: `Authorization: Bearer <token>`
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
- **Headers**: `Authorization: Bearer <token>`
- **Response**:
```json
  {    // Note: it is soft delete not hard delete
      "success": "boolean",
      "message": "string",
      "data": { 
        "name" :"string", // name of source deleted
      }
  }
```



## Destinations
### Get All Version Of Destinations 
- **Endpoint**: `/api/v1/project/:projectid/destinations/versions`
- **Method**: GET
- **Description**: Give spec based on source type
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
  ```json
  {
    "type":"string",
  }
  ```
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
- **Method**: GET
- **Description**: Give spec based on destination type
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
  ```json
  {
    "type":"string",
    "version": "string"
  }
  ```
- **Response**:
  ```json
 {
    "success": "boolean",
    "message": "string",
    "data": {
      "type": "string",
      "version": "string",
      "spec": {
        "jsonschema": "object",
        "uischema": "string"
      }
    }
  }
  ```

// currently this is not avaialable in olake will build this

### Test Destination 

- **Endpoint**: `/api/v1/project/:projectid/destinations/test`
- **Method**: POST
- **Description**: Test configured destination configuration
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:

  ```json
  {
    "type": "string",
    "version": "string",
    "config": "json"
  }
  ```

- **Response**:
  ```json
 {
  "success": boolean,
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
- **Headers**: `Authorization: Bearer <token>`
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
- **Headers**: `Authorization: Bearer <token>`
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
            "source_name": "string"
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
- **Headers**: `Authorization: Bearer <token>`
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
- **Headers**: `Authorization: Bearer <token>`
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
          "source_name": "string"
        }
      ]
    }
  }
  ```

### Delete Destination

- **Endpoint**: `/api/v1/project/:projectid/destinations/:id`
- **Method**: DELETE
- **Description**: Delete a destination
- **Headers**: `Authorization: Bearer <token>`
- **Response**:

```json
  { // NOTE: this is only soft delete not hard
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
- **Headers**: `Authorization: Bearer <token>`
- **Streams format**: send the catalog as `streams_config`, or as `available_streams_config` +
  `selected_streams_config` (always both; source version ≥ `MinStreamsV2Version`). An invalid
  catalog format returns `400`.
- **Request Body**:

  ```json
  {
    "name": "string",
    "source": {
      "name": "string",
      "type": "string",
      "config": "json",
      "version": "string"
    },
    "destination": {
      "name": "string",
      "type": "string",
      "config": "string",
      "version": "string"
    },
    "frequency": "string",
    "streams_config": "json",               // legacy jobs
    "available_streams_config": "json",     // v2 jobs only
    "selected_streams_config": "json"       // v2 jobs only
  }
  ```

- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      // request body as it is 
    }
  }
  ```

### Get All Jobs

- **Endpoint**: `/api/v1/project/:projectid/jobs`
- **Method**: GET
- **Description**: Retrieve all jobs
- **Headers**: `Authorization: Bearer <token>`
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
          "name": "string",
          "type": "string",
          "version": "string"
        },
        "destination": {
          "name": "string",
          "type": "string",
          "version": "string"
        },
        "frequency": "string",
        "last_run_time": "timestamp",
        "last_run_state": "string",
        "last_run_type": "string",
        "created_at": "timestamp",
        "updated_at": "timestamp",
        "activate": "boolean",
        "created_by":  "string", // username 
        "updated_by":  "string" // username
      // can also send state but if it is required
      }
    ]
  }
  ```

### Get Job

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id`
- **Method**: GET
- **Description**: Retrieve a single job by id
- **Headers**: `Authorization: Bearer <token>`
- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "id": "int",
      "name": "string",
      "source": {
        "name": "string",
        "type": "string",
        "config": "json",
        "version": "string"
      },
      "destination": {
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
      "created_at": "timestamp",
      "updated_at": "timestamp",
      "activate": "boolean",
      "created_by":  "string",
      "updated_by":  "string"
    }
  }
  ```

### Update Job

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id`
- **Method**: PUT
- **Description**: Update an existing job
- **Headers**: `Authorization: Bearer <token>`
- **Streams format**: send the catalog as `streams_config`, or as `available_streams_config` +
  `selected_streams_config` (always both; source version ≥ `MinStreamsV2Version`). A job that
  stores `available_streams_config` + `selected_streams_config` cannot switch back to
  `streams_config`. An invalid catalog format returns `400`.
- **Request Body**:

  ```json
  {
    "name": "string",
    "source": {
      "name": "string",
      "type": "string",
      "config": "json",
      "version": "string"
    },
    "destination": {
      "name": "string",
      "type": "string",
      "config": "json",
      "version": "string"
    },
    "frequency": "string",
    "streams_config": "json",               // legacy jobs
    "available_streams_config": "json",     // v2 jobs only
    "selected_streams_config": "json",      // v2 jobs only
    "difference_streams": "string",
    "activate": "boolean" // send this to activate or deactivate job
  }
  ```

- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "name": "string",
      "source": {
        "name": "string",
        "type": "string",
        "config": "json",
        "version": "string"
      },
      "destination": {
        "name": "string",
        "type": "string",
        "config": "json",
        "version": "string"
      },
      "frequency": "string",
      "streams_config": "json",
      "activate": "boolean"
    }
  }
  ```





### Delete Job

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id`
- **Method**: DELETE
- **Description**: Delete a job
- **Headers**: `Authorization: Bearer <token>`
- **Response**:

```json
{
    "success": "boolean",
    "message": "string",
    "data": {
      "name": "boolean"
    }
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
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:

  ```json
  {
    "name": "string",
    "type": "string",
    "version": "string",
    "config": "json",
    "job_id": "integer",
    "job_name": "string"
  }
  ```

- **Response**: `202` with `operation_id` (see [Async operations](#async-operations)). The operation
  result is below; each field is a catalog file exactly as the CLI wrote it, so a client can send it
  back unchanged on job create/update.
  - `streams_config`: `streams.json` — `{ streams, selected_streams }`; `selected_streams` entries are
    fully written out.
  - `available_streams`: `available_streams.json` — holds `streams`.
  - `selected_streams`: `selected_streams.json` — `{ selected_streams }`; entries are sparse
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
- **Headers**: `Authorization: Bearer <token>`; an AI agent also sends `X-OLAKE-AI-AGENT-NAME: <agent name>`
- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string"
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
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:

  ```json
  {
   "activate":boolean
  }
  ```

- **Response**:
  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      // request body as it is
    }
  }
  ```

### Job Tasks

- **Endpoint**: `/api/v1/project/:projectid/jobs/:jobid/tasks`
- **Method**: GET
- **Description**: Give the History of jobs
- **Headers**: `Authorization: Bearer <token>`

- **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": [
      {
        "file_path": "string",
        "start_time": "timestamp",
        "runtime": "integer",
        "status": "string",
        "job_type": "string"
      }
    ]
  }
  ```
### cancel Job workflow

- **Endpoint**: `/api/v1/project/:projectid/jobs/:jobid/cancel`
- **Method**: GET
- **Description**: Cancel the job workflow
- **Headers**: `Authorization: Bearer <token>`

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


### Activate/Inactivate Job

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id/activate`
- **Method**: POST
- **Description**: Update the activate status of job
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:

  ```json
  {
   "activate":boolean
  }
  ```

  - **Response**:

  ```json
  {
    "success": "boolean",
    "message": "string",
    "data": {
      "activate": "boolean"
    }
  }
  ```

### Fetch Job Task Logs

- **Endpoint**: `/api/v1/project/:projectid/jobs/:jobid/tasks/:taskid/logs`
- **Method**: POST
- **Description**: Fetch logs for a specific job task with cursor-based pagination supporting both older and newer directions. Sync logs come from the connector (`olake.log`, or `connector-*` chunks in S3 storage mode); worker logs come from the worker that ran the job (`worker.log`, or `logs/worker/worker-*` chunks in S3 mode). With `source=all` both are merged by time.
- **Headers**: `Authorization: Bearer <token>`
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
- **Headers**: `Authorization: Bearer <token>`
- **Query Parameters**:
  - `file_path` _(required, string)_: file path of the task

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
- **Headers**: `Authorization: Bearer <token>`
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
     "unique": "boolean"
    }
  }
  ```


### Clear destination for a Job
---

- **Endpoint**: `/api/v1/project/:projectid/jobs/:id/clear-destination`
- **Method**: POST
- **Description**: clears the destination data
- **Headers**: `Authorization: Bearer <token>`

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
- **Headers**: `Authorization: Bearer <token>`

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
- **Headers**: `Authorization: Bearer <token>`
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
- **Headers**: `Authorization: Bearer <token>`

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
- **Headers**: `Authorization: Bearer <token>`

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
- **Headers**: `Authorization: Bearer <token>`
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

## Reports

### Send Issue Report

---

- **Endpoint**: `/api/v1/project/:projectid/reports`
- **Method**: POST
- **Description**: Report a failed test connection, discover or sync run to the OLake maintainers.
  The server reads the run's error, configs and logs, removes credentials, and sends the report with the run's files to OLake's Slack as plain text files.
  The catalog files are left out, and a connector log too large to send whole is sent as its head, a few windows from the middle and its tail.
  It answers once the report is delivered, which can take a minute or two for large logs, so allow a long client timeout.
- **Headers**: `Authorization: Bearer <token>`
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

## Error Responses

All endpoints may return the following error responses:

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

### 403 Forbidden

```json
{
  "success": false,
  "message": "Insufficient permissions"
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

The API allows requests from:

- Origin: `http://localhost:8000`
- Methods: GET, POST, PUT, DELETE, OPTIONS
- Headers: Origin, Content-Type, Accept, Authorization
- Credentials: true

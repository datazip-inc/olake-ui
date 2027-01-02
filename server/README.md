# OLake Server

The OLake UI backend: a Gin API that manages projects, users, sources, destinations and jobs, starts Temporal workflows for the worker, and serves the built frontend.

## Run it locally

From the repo root:

```bash
make start-temporal   # Postgres, Temporal, Temporal UI, Elasticsearch
make start-backend    # this server on port 8000
make create-user username=admin password=<PASSWORD> email=admin@example.com
```

The server reads `config/app.yaml`, relative to its working directory (`server/` from source, `/app/olake-ui/` in the Docker image); environment variables override every key.
`make start-backend` sets them for a local run.
The Postgres tables are created and updated at startup with GORM AutoMigrate.
This setup has no Temporal worker, so test connection, discover and sync do not run; [CONTRIBUTING.md](../CONTRIBUTING.md#start-services) shows how to test them.

## Layout

- `main.go`: entry point.
- `routes/router.go`: the API routes; `/health`, `/metrics` and the frontend are served from `internal/httpserver/`.
- `internal/handlers/`: request handlers.
- `internal/services/`: business logic and the Temporal client.
- `internal/models/`, `internal/database/`: models and queries.
- `internal/gitops/`: GitOps (see its README).
- `docs/`: generated Swagger (`make swagger`), served under `/swagger/`.
- `tests/`: Docker-in-Docker integration test.

## API

The API reference is [api-contract.md](../api-contract.md) and the generated Swagger in `docs/`.

Contribution rules: [CONTRIBUTING.md](../CONTRIBUTING.md).

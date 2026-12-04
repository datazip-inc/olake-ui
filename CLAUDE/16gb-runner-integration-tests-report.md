# Integration tests on a 16 GB runner

Probe PR: [datazip-inc/olake-ui#563](https://github.com/datazip-inc/olake-ui/pull/563) (draft, not for merge).
Branch: `ci/probe-16gb-runner`.
Date: 2026-12-02.

## Summary

The UI integration tests cannot run on `16gb-runner` today.
Docker-in-Docker keeps every image and container in RAM, and all 5 runs were killed by the out-of-memory killer.
After removing Docker-in-Docker and running the stacks on the runner's own Docker, as olake-go does, 5 of 5 runs passed on `16gb-runner`.
They were also faster: median 6m07s, against 6m49s on `32gb-runner`.

## Why it fails today

`server/tests/test_utils.go` starts a privileged `ubuntu:22.04` container with testcontainers and runs a Docker daemon inside it.
That container mounts `/var/lib/docker` as a 70 GB tmpfs and `/dev/shm` as a 10 GB tmpfs, with a 22 GB memory limit.
So every pulled image, the olake-ui image build and every container file live in RAM.
The 22 GB limit is larger than a 16 GB host, so it never applies, and the host out-of-memory killer acts instead.

All 5 runs on `16gb-runner` died at "Starting OLake docker-compose services", where the UI image is built.
Each ended with `exit code 143`, and attempt 4 logged `Killed go test -v ./tests ...`.
The same step finishes in about 1m46s on `32gb-runner`.

## How olake-go does it

olake-go uses no testcontainers and no Docker-in-Docker.
`make test.integration.<driver>` starts the stacks on the machine's Docker with `make olake.<driver>.start olake.destination.all.start`, then runs `go test`.
CI builds images with `docker buildx build --cache-from type=gha`.
`go test` alone expects the stacks to be up already.

## The change (on the probe branch)

- `Makefile`: new targets `test.ui.image`, `test.source.up`, `test.destination.up`, `test.olake.up`, `test.ui.deps`, `test.stack.up` (runs the stacks in parallel), `test.stack.down` and `test.integration`.
- `server/tests`: `TestDinDIntegration` became `TestIntegration`.
  It starts no containers.
  It checks telemetry is off, seeds the source postgres, runs the Playwright spec and checks the rows in Iceberg through Spark.
- testcontainers and the moby packages are removed from `server/go.mod`.
- `server/tests/docker-compose.ci.yml` points `olake-ui` at the locally built `olakego/ui:local` image, which replaces the awk patch of `docker-compose.yml`.
- `server/tests/docker-compose.destination.yml` keeps its data in named volumes, so `make test.stack.down` removes it.
- Playwright runs in `mcr.microsoft.com/playwright:v<version>-noble`, at the version in the lockfile, because the runner is Ubuntu 26.04 and Playwright has no chromium build for it.
- The Playwright connector configs read `TEST_SERVICES_HOST` (`172.17.0.1` on Linux, `host.docker.internal` on Docker Desktop) instead of the Docker-in-Docker container's `172.17.0.2`.
- `ui/playwright.config.ts` reads `baseURL` from `PLAYWRIGHT_TEST_BASE_URL`.
- The workflow sets up Node, pnpm and Buildx with the Actions cache, runs `make test.integration`, prints container logs on failure and always runs `make test.stack.down`.

Locally, the test is now `make test.integration`.
`make test.stack.up` followed by the `go test` line also works for repeated runs.

## Results

| | `32gb-runner`, Docker-in-Docker | `16gb-runner`, Docker-in-Docker | `16gb-runner`, no Docker-in-Docker |
|---|---|---|---|
| Passed | 5 of 5 | 0 of 5 (out of memory) | 5 of 5 |
| Job times | 6m35s, 6m40s, 6m49s, 6m59s, 9m16s | killed after 4m47s to 6m06s | 5m34s, 5m35s, 6m07s, 6m13s, 7m48s |
| Median | 6m49s | n/a | 6m07s |
| Mean | 7m15s | n/a | 6m15s |

The 32 GB numbers are the last 5 successful runs before the probe.
The 7m48s run on 16 GB was the first one, with an empty build cache.

## Issues found on the way

1. The source postgres cannot create its replication slot: `ERROR: library "wal2json" may not be used as an output plugin`.
   The old harness printed the slot query but never checked it.
   This test runs with CDC off, so it does not need the slot, but any CDC test against this postgres would fail.
   This needs its own fix.
2. Spark Connect readiness: the port published on the host accepts connections through Docker's proxy before Spark Connect listens.
   One run hit `connection reset by peer` because of it.
   The check now probes the port from inside the `spark-iceberg` container.

## Next steps

- Decide whether to turn the probe into a real PR against `staging`, without the probe wording.
- Fix the `wal2json` replication slot in `server/tests/docker-compose.yml`.

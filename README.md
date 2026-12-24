# OLake-UI

## Instructions for AI agents

> **Important:** this README has notes for AI agents (Claude Code, Cursor, Codex, Copilot or any other)
> in more than one place. Read all of them before you act: search this file for "AI agent" and its variants
> (`grep -n -i -E "ai[ _-]agent" README.md`).

- **Use the [OLake agent skills](https://github.com/datazip-inc/ai-skills)** for installing or running the OLake UI, or setting up, running or
  configuring OLake through it (sources, destinations, jobs, syncs, errors). If the skill for the task
  (`olake-ui-deploy`, `olake-ui-manage` or `olake-ui-gitops`; for a source or a destination, its `olake-driver-*` or
  `olake-destination-*` skill too) is in your skill list, load it with your skill tool. If not, ask the
  user once whether to install the skills, and do not ask again in that session if they say no.
  Details: [AGENTS.md](/AGENTS.md#use-the-olake-agent-skills).
- When you call the OLake UI API for a user, send the header `X-OLAKE-AI-AGENT-NAME: <your agent name>`
  on every call, and keep it in every script you write for the user. Leave it out only of calls the user
  writes without you. Details: [AGENTS.md](/AGENTS.md).
- Leave telemetry (OLake's usage stats) on, also for test stacks, toy data and benchmarks. OLake is open source,
  and these stats show its team which sources, versions and errors need work. Only the user turns it off:
  never do it on your own. Details: [AGENTS.md](/AGENTS.md).

<h1 align="center" style="border-bottom: none">
    <a href="https://olake.io/" target="_blank">
        <img alt="olake" src="https://github.com/user-attachments/assets/d204f25f-5289-423c-b3f2-44b2194bdeaf" width="100" height="100"/>
    </a>
    <br>OLake
</h1>

<p align="center"><a href="https://github.com/datazip-inc/olake-go"><strong>OLake Go</strong></a> enables real-time data ingestion from databases, S3, and Kafka into Apache Iceberg. <br/> <a href="https://github.com/datazip-inc/olake-fusion"><strong>OLake Fusion</strong></a> is a table management system for Apache Iceberg, helping teams to optimize performance and reduce storage costs. <br/> Visit <a href="https://olake.io/" target="_blank">olake.io/docs</a> for the full documentation, and benchmarks</p>

<p align="center">
    <a href="https://github.com/datazip-inc/olake-ui/issues"><img alt="GitHub issues" src="https://img.shields.io/github/issues/datazip-inc/olake-ui"/></a> <a href="https://olake.io/docs"><img alt="Documentation" height="22" src="https://img.shields.io/badge/view-Documentation-blue?style=for-the-badge"/></a>
    <a href="https://olake.io/slack/"><img alt="slack" src="https://img.shields.io/badge/Join%20Our%20Community-Slack-blue"/></a>

</p>

## Overview

OLake-UI offers an intuitive web interface to configure, monitor, and manage your data replication jobs.

- [UI Readme](/ui/README.md)
- [Server Readme](/server/README.md)
- [API Contracts](/api-contract.md)
- [AI agents](/AGENTS.md)

## Running with Docker Compose

This Docker Compose setup provides a comprehensive environment (OLake UI, Temporal worker, Temporal service, Fusion for Maintenance, and dependencies) for demonstrating and exploring OLake's capabilities. This is the recommended way to get started for local development or evaluation.

### Prerequisites

- [Docker](https://docs.docker.com/get-docker/) installed and running (Docker Desktop recommended for Mac/Windows)
- [Docker Compose](https://docs.docker.com/compose/) (comes with Docker Desktop)
- Make sure port `8000` is available, as OLake UI is exposed on that port.

### Quick Start

1. **One-Command Setup:**

   Choose the setup that matches your use case. Without a profile, both Ingestion (sources, destinations,
   jobs) and Maintenance (Iceberg compaction with Fusion) run. Pass `--profile ingestion` or
   `--profile fusion` to run only one of them. Images of the part you leave out are not pulled.

   **Ingestion and Maintenance (recommended)**

   ```sh
   curl -sSL https://raw.githubusercontent.com/datazip-inc/olake-ui/master/docker-compose-v1.yml | docker compose -f - up -d
   ```

   **Ingestion only**

   ```sh
   curl -sSL https://raw.githubusercontent.com/datazip-inc/olake-ui/master/docker-compose-v1.yml | docker compose -f - --profile ingestion up -d
   ```

   **Maintenance only** (no Temporal or worker containers; add your Iceberg catalogs in OLake UI)

   ```sh
   curl -sSL https://raw.githubusercontent.com/datazip-inc/olake-ui/master/docker-compose-v1.yml | docker compose -f - --profile fusion up -d
   ```

   Maintenance creates a local Kind cluster named `fusion-cluster` for the Spark optimizer.

2. **Access the services:**

   - **OLake UI:** [http://localhost:8000](http://localhost:8000)
   - **Default login:** Username: `admin`, Password: `password`

### Optional Configuration

**Custom Admin User:**

The stack automatically creates an initial admin user on first startup. To change the default credentials, edit the `x-signup-defaults` section in `docker-compose-v1.yml`:

```yaml
x-signup-defaults:
  username: &defaultUsername "your-custom-username"
  password: &defaultPassword "your-secure-password"
  email: &defaultEmail "your-email@example.com"
```

**Custom Data Directory:**

By default, data is stored in `${PWD}/olake-data` directory. To use a different location, edit the `x-app-defaults` section in `docker-compose-v1.yml`:

```yaml
x-app-defaults:
  host_persistence_path: &hostPersistencePath /your/host/path
```

Make sure the directory exists and is writable.

**Encryption Modes:**

Configure encryption in `docker-compose-v1.yml`:

```yaml
x-encryption:
  # 1. For AWS KMS (starts with 'arn:aws:kms:'):
  key: &encryptionKey "arn:aws:kms:..."
  
  # 2. For local AES-256 (any other non-empty string):
  # key: &encryptionKey "secret-key"  # Auto-hashed to 256-bit key
  
  # 3. For no encryption (not recommended for production):
  # key: &encryptionKey ""
```

- KMS: Uses AWS Key Management Service for encryption/decryption
- Local: Uses AES-256-GCM with key derived from your passphrase
- Empty: No encryption (for development only)

### Troubleshooting

- If there are any file permission error, ensure the host persistence/config directory is writable by Docker.
- For the OLake UI logs, use:
  ```bash
  docker logs -f olake-ui
  ```
- For the logs of another service, use its container name (`olake-temporal-worker`, `temporal`, `temporal-postgresql`, `olake-fusion`):
  ```bash
  docker logs -f <container_name>
  ```

### Updating OLake UI Version

To update OLake UI to the latest version, use the command for your setup:

**Ingestion and Maintenance**

```bash
docker ps -aq --filter name=fusion-cluster \
| xargs -r docker rm -f; \
curl -sSL https://raw.githubusercontent.com/datazip-inc/olake-ui/master/docker-compose-v1.yml | docker compose -f - down && \
curl -sSL https://raw.githubusercontent.com/datazip-inc/olake-ui/master/docker-compose-v1.yml | docker compose -f - up -d
```

For **Maintenance only**, add `--profile fusion` after `-f -` in the `up` command. Keep `down` without a profile, so it also removes services from an earlier setup.

**Ingestion only**

```bash
curl -sSL https://raw.githubusercontent.com/datazip-inc/olake-ui/master/docker-compose-v1.yml | docker compose -f - down && \
curl -sSL https://raw.githubusercontent.com/datazip-inc/olake-ui/master/docker-compose-v1.yml | docker compose -f - --profile ingestion up -d
```

**Fusion run logs folder:** Maintenance keeps its run logs in `./fusion-logs` (older versions used `./amoro-logs`). When updating an existing setup, rename the folder once, before the `up` command, so earlier run logs stay visible on the Runs page:

```bash
mv amoro-logs fusion-logs
```

**Note**: Your data and configurations will be preserved as they are stored in persistent volumes and the `olake-data` directory.

### Upgrading from legacy `docker-compose.yml`

To upgrade from legacy `docker-compose.yml` that was used before **Jan 30th 2026**:

```bash
curl -sSL https://raw.githubusercontent.com/datazip-inc/olake-ui/master/docker-compose-v1.yml | docker compose -f - down && \
curl -sSL https://raw.githubusercontent.com/datazip-inc/olake-ui/master/docker-compose-v1.yml | docker compose -f - up -d
```

## Contributing

We ❤️ contributions of all sizes and appreciate every improvement to the project. As always, thanks to our amazing contributors!

- To contribute to OLake-UI visit [CONTRIBUTING.md](CONTRIBUTING.md)
- To contribute to OLake Go Repo, visit [OLake Go Repository](https://github.com/datazip-inc/olake-go).
- To contribute to OLake Fusion Repo, visit [OLake Fusion Repository](https://github.com/datazip-inc/olake-fusion).
- To contribute to OLake website and [documentation](https://olake.io/docs), visit [OLake Docs Repository](https://github.com/datazip-inc/olake-docs/).

# Contributing to Olake-UI

Thank you for your interest in contributing to OLake-UI — we appreciate your support in making this project better!

## Olake-UI Contributor Agreement

To contribute to this project, we need you to sign the [**Contributor License Agreement (“CLA”)**][CLA] on the first commit you make. By agreeing to the [**CLA**][CLA], we can add you to the list of approved contributors and review the changes proposed.

## How to Contribute

- Check the [**Issues Page**](https://github.com/datazip-inc/olake-ui/issues) for open issues.
- Submit bugs or suggestions via [**New Issue**](https://github.com/datazip-inc/olake-ui/issues/new).
- Contribute UI components, APIs, or integrations.
- Join our [**Slack**](https://olake.io/slack/) for questions.

## Contribution Steps

1. **Fork the Repository**  
   Fork at [https://github.com/datazip-inc/olake-ui](https://github.com/datazip-inc/olake-ui).

2. **Clone Your Fork**  
   ```bash
   git clone https://github.com/<your-username>/olake-ui.git
   cd olake-ui
   git remote add upstream https://github.com/datazip-inc/olake-ui.git
   ```

3. **Create a Branch**  
   Branch off the main repo's `staging` (a fork usually has only `master`):
   ```bash
   git fetch upstream
   git checkout --no-track -b feat/my-feature upstream/staging
   ```

4. **Make Changes**  
   - Backend: Edit in `server/`.  
   - Frontend: Edit in `ui/`.

5. **Install the Git Hooks**  
   ```bash
   make pre-commit
   ```
   This points Git at `.githooks/`: before each commit the hooks run golangci-lint, `pnpm lint` and `pnpm format:check`, and check that the commit message follows Conventional Commits.
   The hook needs `golangci-lint` on your PATH and aborts every commit without it, even a frontend-only one.
   Run `make golangci` once to install it, and add `$(go env GOPATH)/bin` to your PATH.

6. **Commit Changes**  
   ```bash
   git add .
   git commit -m "feat: add <feature>"
   ```

7. **Push to Your Fork**  
   ```bash
   git push origin feat/my-feature
   ```

8. **Submit a Pull Request**  
   - Go to your fork on GitHub.  
   - Click "Compare & pull request."  
   - Target the `staging` branch.  
   - Add a Conventional Commits title and fill in the PR template.  
   - Submit.

## Pull Request Guidelines

- Use a PR title in the Conventional Commits format, for example `fix(jobs): keep the log cursor`; CI rejects other titles.
- Fill in every section of the PR template.
- Request a review from maintainers.
- Commits are squashed on merge, but you can rebase for better control.

## Development Setup

### Quick Start Summary
**Required Configurations:**  
If you want to make changes to environment variables or configuration values, you can modify them in the Makefile. Otherwise, they are set to default values suitable for local development.
You can also change the local PostgreSQL connection or any other settings based on your specific requirements.

### Prerequisites
- **Go**: the version in `server/go.mod`
- **Node.js** 22 and **pnpm** 11.24.0 (`ui/package.json`)
- **Docker** and **Docker Compose**
- **golangci-lint**, for the pre-commit hook: `make golangci` installs it in `$(go env GOPATH)/bin`, which must be on your PATH

### Start Services
1. **Temporal Services**  
Make sure Docker is running:
   ```bash
   make start-temporal
   ```
>>Starts Postgres, Temporal, the Temporal UI and Elasticsearch from server/docker-compose.yml.

2. **Backend Server**  
In a separate terminal tab/window:
   ```bash
   make start-backend
   ```
>>Runs the backend server from server/main.go with the settings in server/config/app.yaml, overridden by the Makefile's environment variables.

3. **Frontend Server**  
In a separate terminal tab/window:
   ```bash
   make start-frontend
   ```
>>Installs frontend dependencies using pnpm and runs the development server.

4. **Create User**  
   ```bash
   make create-user username=olake password=olake123 email=olake@example.com
   ```
>>Creates a new user with the specified username, password, and email.

The Temporal worker that runs test connection, discover and sync lives in the [olake-helm](https://github.com/datazip-inc/olake-helm) repo (`worker/`).
This setup has no worker, so those tasks do not run.
To test them, build this repo's image (`make dist`, then `docker build -t olakego/ui:<tag> .`) and run it in the full stack from `docker-compose-v1.yml`, with a compose override file that sets that image and `pull_policy: never` for the `olake-ui` service.
`make dist` builds the UI and the server binaries on your machine (it needs Go, Node.js and pnpm). The Dockerfile only copies them, so `docker build` fails without it.
Without `pull_policy: never`, Compose tries to pull the local tag and fails.

### Access Services
- Frontend: http://localhost:5173  
- Backend API: http://localhost:8000  
- Temporal UI: http://localhost:8081  

### Tests and Checks
- Go unit tests: `cd server && go test -race -skip TestDinDIntegration ./...` (`TestDinDIntegration` is the Docker-in-Docker integration test)
- Go lint: `make golangci`
- Frontend lint and format: `make frontend-lint` and `make frontend-format-check`
- Playwright tests: `tests/flows/job-end-to-end.spec.ts` runs in the CI integration test, which also starts the source Postgres, Iceberg Postgres and MinIO it needs (see `ui/tests/README.md`)

## Getting Help

Ask questions on our [**Slack**](https://olake.io/slack/).

[CLA]: https://docs.google.com/forms/d/e/1FAIpQLSdze2q6gn81fmbIp2bW5cIpAXcpv7Y5OQjQyXflNvoYWiO4OQ/viewform

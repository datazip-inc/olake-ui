GOPATH = $(shell go env GOPATH)
GO_VERSION = $(shell awk '/^go / {print "go"$$2; exit}' server/go.mod)

## Lint check.
golangci:
	GOTOOLCHAIN=$(GO_VERSION) go install github.com/golangci/golangci-lint/cmd/golangci-lint@latest;
	cd server; $(GOPATH)/bin/golangci-lint run

frontend-lint:
	cd ui; pnpm run lint

frontend-lint-fix:
	cd ui; pnpm run lint:fix

frontend-format:
	cd ui; pnpm run format

build:
	gofmt -l -s -w .
	cd server; go build -o olake-server main.go

frontend-format-check:
	cd ui; pnpm run format:check

gofmt:
	gofmt -l -s -w .

pre-commit:
	chmod +x $(shell pwd)/.githooks/pre-commit
	chmod +x $(shell pwd)/.githooks/commit-msg
	git config core.hooksPath $(shell pwd)/.githooks

gosec:
	cd server; $(GOPATH)/bin/gosec -exclude=G115 -severity=high -confidence=medium ./...

trivy:
	trivy fs  --vuln-type  os,library --severity HIGH,CRITICAL .

swagger:
	go install github.com/swaggo/swag/cmd/swag@v1.16.6
	cd server; $(GOPATH)/bin/swag init -g main.go --parseDependency --parseInternal --outputTypes json,go

# Variables
SERVER_DIR := $(PWD)/server
FRONTEND_DIR := $(PWD)/ui

# Backend environment variables
BACKEND_ENV_VARS = \
      APP_NAME=olake-server \
      HTTP_PORT=8000 \
      RUN_MODE=localdev \
      OLAKE_POSTGRES_USER=temporal \
      OLAKE_POSTGRES_PASSWORD=temporal \
      OLAKE_POSTGRES_HOST=localhost \
      OLAKE_POSTGRES_PORT=5432 \
      OLAKE_POSTGRES_DBNAME=postgres \
      OLAKE_POSTGRES_SSLMODE=disable \
      LOGS_DIR=$(PWD)/logger/logs \
      SESSION_ON=true \
      TEMPORAL_ADDRESS=localhost:7233 \
      CONTAINER_REGISTRY_BASE=docker.io \
	  PERSISTENT_DIR=$(PWD)/olake-config

# Frontend environment variables
FRONTEND_ENV_VARS = \
      VITE_IS_DEV=true

# Start frontend dev server with env vars
start-frontend:
	cd $(FRONTEND_DIR) && \
	  pnpm install && \
	$(FRONTEND_ENV_VARS) pnpm run dev

# Start backend server with env vars
start-backend:
	cd $(SERVER_DIR) && \
	$(BACKEND_ENV_VARS) go run .


# Start Temporal services using Docker Compose
start-temporal:
	cd $(SERVER_DIR) &&  docker compose down && $(BACKEND_ENV_VARS) docker compose up -d

# Start Temporal Go worker
start-temporal-server:
	cd $(SERVER_DIR) && $(BACKEND_ENV_VARS)  go run ./cmd/temporal-worker/main.go

# Create a user with specified username, password and email (e.g. make create-user username=admin password=admin123 email=admin@example.com)
create-user:
	@curl -s -X POST http://localhost:8000/signup -H "Content-Type: application/json" -d "{\"username\":\"$(username)\",\"password\":\"$(password)\",\"email\":\"$(email)\"}" | grep -q "\"success\": true" && echo "User $(username) created successfully" || echo "Failed to create user $(username)"

# --- integration tests --------------------------------------------------------------------------
# The stacks run on the machine's own Docker, as in olake-go: `go test` does not start them, these
# targets do. Each target can be run again, and a stack that is already up is reused.
#
#   make test.integration   build the UI image, start all stacks, run the test
#   make test.stack.up      only build and start, then rerun the `go test` line as often as needed
#   make test.stack.down    remove the stacks and their volumes

TESTS_DIR := $(PWD)/server/tests
OLAKE_COMPOSE := docker compose -f $(PWD)/docker-compose.yml -f $(TESTS_DIR)/docker-compose.ci.yml
SOURCE_COMPOSE := docker compose -p olake-source-test -f $(TESTS_DIR)/docker-compose.yml
DESTINATION_COMPOSE := docker compose -p olake-destination-test -f $(TESTS_DIR)/docker-compose.destination.yml
DESTINATION_SERVICES := minio mc postgres spark-iceberg

# CI swaps in a buildx build that reuses the GitHub Actions cache.
UI_IMAGE_BUILD ?= docker build

# How connector containers reach the ports the stacks publish on the Docker host (see
# ui/tests/utils/constants.ts): the bridge gateway on Linux, host.docker.internal on Docker Desktop.
TEST_SERVICES_HOST ?= $(if $(filter Darwin,$(shell uname -s)),host.docker.internal,172.17.0.1)
export TEST_SERVICES_HOST

.PHONY: test.ui.image test.source.up test.destination.up test.olake.up test.playwright.install \
	test.stack.up test.stack.down test.integration

test.ui.image:
	$(UI_IMAGE_BUILD) -t olakego/ui:local .

# Source postgres. Ready once its entrypoint has created the olake_slot replication slot.
test.source.up:
	$(SOURCE_COMPOSE) up -d
	@for i in $$(seq 1 90); do \
		docker exec olake_postgres-test psql -U postgres -tAc \
			"SELECT 1 FROM pg_replication_slots WHERE slot_name = 'olake_slot'" 2>/dev/null | grep -q 1 && \
			{ echo "source postgres ready"; exit 0; }; \
		sleep 2; \
	done; echo "source postgres not ready"; $(SOURCE_COMPOSE) logs; exit 1

# Iceberg JDBC catalog (postgres), minio and Spark Connect. The test queries Spark at the end.
test.destination.up:
	$(DESTINATION_COMPOSE) up -d $(DESTINATION_SERVICES)
	@for i in $$(seq 1 120); do \
		nc -z localhost 15002 2>/dev/null && { echo "spark connect ready"; exit 0; }; \
		sleep 2; \
	done; echo "spark connect not ready"; $(DESTINATION_COMPOSE) logs spark-iceberg; exit 1

# OLake UI from the local image, with temporal, the worker and the signup of the test user.
# Ready once the test user can log in, which also means signup-init has run.
test.olake.up: test.ui.image
	mkdir -p $(PWD)/olake-data
	$(OLAKE_COMPOSE) up -d
	@for i in $$(seq 1 90); do \
		curl -sf -X POST http://localhost:8000/login -H 'Content-Type: application/json' \
			-d '{"username":"admin","password":"password"}' >/dev/null && { echo "olake ui ready"; exit 0; }; \
		sleep 2; \
	done; echo "olake ui not ready"; $(OLAKE_COMPOSE) logs; exit 1

test.playwright.install:
	cd ui && pnpm install --frozen-lockfile && pnpm exec playwright install --with-deps chromium

# The three stacks and the browser install do not depend on each other, so they run in parallel.
test.stack.up:
	@$(MAKE) --no-print-directory -j4 \
		test.source.up test.destination.up test.olake.up test.playwright.install

test.stack.down:
	$(OLAKE_COMPOSE) down --volumes --remove-orphans
	$(SOURCE_COMPOSE) down --volumes --remove-orphans
	$(DESTINATION_COMPOSE) down --volumes --remove-orphans

test.integration: test.stack.up
	cd server && go test -v ./tests -timeout 0 -count=1 -run 'TestIntegration'


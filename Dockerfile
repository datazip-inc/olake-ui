# Stage 1: Go Builder (Backend)
FROM --platform=$BUILDPLATFORM golang:1.26.12-alpine AS go-builder


# Install git, as it might be needed by go mod download or go build
RUN apk add --no-cache git

WORKDIR /app

# Copy go.mod and go.sum for the entire server project
COPY server/go.mod server/go.sum ./
RUN go mod download

# Copy the entire server source code
COPY server/ ./server/

ARG TARGETARCH
# Build backend (assuming main package is at the root of 'server/' content)
# Using -ldflags to create smaller binaries
RUN cd server && CGO_ENABLED=0 GOARCH=${TARGETARCH} go build -ldflags="-w -s" -o /app/olake-server .

# Stage 2: Frontend Builder
FROM --platform=$BUILDPLATFORM node:22-alpine AS node-builder

# Reuse build-time arguments during UI build if needed
WORKDIR /app/ui

# Install pnpm globally
RUN npm install -g pnpm@11.24.0

# Copy package files
COPY ui/package.json ui/pnpm-lock.yaml ui/pnpm-workspace.yaml ./
# Install dependencies
RUN pnpm install

# Copy the rest of the UI code
COPY ui/ ./
# Build the UI
RUN pnpm build

# Stage 3: Final Runtime Image
FROM alpine:3.25

# Accept build argument for version
ARG APP_VERSION=unknown

# Make version available at runtime
ENV APP_VERSION=${APP_VERSION}

# Install docker-cli. The base image can lag behind Alpine package fixes, so upgrade first.
RUN apk upgrade --no-cache && apk add --no-cache docker-cli

# Set working directory
WORKDIR /app/olake-ui

# Create directories for applications
RUN mkdir -p config /opt/frontend/dist

# Copy built artifacts from builder stages
COPY --from=go-builder /app/olake-server ./olake-server
COPY server/config/app.yaml ./config/app.yaml
COPY server/internal/services/optimization/resources/spec.json ./server/internal/services/optimization/resources/spec.json
COPY --from=node-builder /app/ui/dist /opt/frontend/dist

# Expose the Go backend port (which serves both API and frontend)
EXPOSE 8000

# Run the olake-ui app
CMD ["./olake-server"]

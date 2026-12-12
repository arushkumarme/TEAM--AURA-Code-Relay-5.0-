#!/usr/bin/env bash
# Starts TrueForge locally (SQLite, port 8790). Allows our localhost MCP server for local development only.
export OUTBOUND_URL_ALLOWED_HOSTS='["localhost","127.0.0.1"]'
mkdir -p "$(dirname "$0")/../.trueforge" && cd "$(dirname "$0")/../.trueforge"
npx -y @truefoundry/trueforge@latest --port 8790

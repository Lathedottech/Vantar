#!/bin/sh
# OpenClaw container entrypoint (C-007).
# Reads the two tokens from Docker secret files into this process's environment only, so the
# config's ${...} references resolve without the values appearing in `docker inspect`, the
# image, or the compose file. Fails closed if a secret or the Bedrock credential file is missing.
set -eu

read_secret() {
  [ -r "$1" ] || { echo "missing secret $1" >&2; exit 1; }
  value=$(tr -d '\r\n' < "$1")
  [ "${#value}" -ge 32 ] || { echo "secret $1 is too short" >&2; exit 1; }
  printf '%s' "$value"
}

OPENCLAW_GATEWAY_TOKEN=$(read_secret /run/secrets/openclaw_gateway_token)
LINK_MCP_TOKEN=$(read_secret /run/secrets/link_mcp_token)
[ "$OPENCLAW_GATEWAY_TOKEN" != "$LINK_MCP_TOKEN" ] || { echo "gateway and link tokens must differ" >&2; exit 1; }
export OPENCLAW_GATEWAY_TOKEN LINK_MCP_TOKEN

# Written by the host refresher (vantar-bedrock-credentials.timer); the AWS SDK reads it through
# credential_process in /opt/claw/aws-config and refreshes before expiry.
[ -r /run/bedrock/credentials.json ] || { echo "missing Bedrock credential file" >&2; exit 1; }

exec tini -s -- node /app/docker-entrypoint.mjs node /app/openclaw.mjs gateway

#!/bin/sh
# C-007: writes short-lived keys of vantar-agent-bedrock-role for the OpenClaw container.
# Runs on the host as root every 20 minutes (vantar-bedrock-credentials.timer). The host may use
# IMDS; the containers may not. OpenClaw's AWS SDK reads the file through credential_process and
# re-reads it before the keys expire. The region and role ARN placeholders below are filled in at synth.
set -eu
umask 077
dir=/opt/vantar/bedrock
tmp=$(mktemp "$dir/.credentials.XXXXXX")
trap 'rm -f "$tmp"' EXIT

aws sts assume-role \
  --region __REGION__ \
  --role-arn __ROLE_ARN__ \
  --role-session-name claw-sd-01 \
  --duration-seconds 3600 \
  --query 'Credentials.[AccessKeyId,SecretAccessKey,SessionToken,Expiration]' \
  --output text |
  awk 'NF == 4 { printf "{\"Version\":1,\"AccessKeyId\":\"%s\",\"SecretAccessKey\":\"%s\",\"SessionToken\":\"%s\",\"Expiration\":\"%s\"}\n", $1, $2, $3, $4; ok = 1 }
       END { exit ok ? 0 : 1 }' > "$tmp"

chown 1000:1000 "$tmp"
chmod 0400 "$tmp"
mv -f "$tmp" "$dir/credentials.json"
trap - EXIT

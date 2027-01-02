#!/bin/sh
# C-004 isolation check, repeatable by A-022. Run on the agent host from infrastructure/agent-ec2/compose
# with the stack running:  sh ../scripts/verify-isolation.sh
# Every check must print PASS. Exit code 1 if any check fails.
# Uses node inside the containers (both images ship it), so no extra tools are installed.
set -u
# Git Bash on Windows rewrites /etc/... arguments into Windows paths; this turns that off. No effect on Linux.
export MSYS_NO_PATHCONV=1
PROJECT="${PROJECT:-vantar-agent}"
FAILED=0
BEDROCK=bedrock-runtime.eu-central-1.amazonaws.com

pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAILED=1; }

# probe <service> <direct|proxy> <url>: prints the HTTP status, or ERR when no connection was possible.
probe() {
  svc="$1"; mode="$2"; url="$3"
  if [ "$mode" = direct ]; then envs="-e NODE_USE_ENV_PROXY= -e HTTPS_PROXY= -e HTTP_PROXY="; else envs=""; fi
  # shellcheck disable=SC2086
  docker compose -p "$PROJECT" exec -T $envs "$svc" node -e '
    const ac = new AbortController(); setTimeout(() => ac.abort(), 5000);
    fetch(process.argv[1], { signal: ac.signal, redirect: "manual" })
      .then(r => console.log(r.status), () => console.log("ERR"));' "$url" 2>/dev/null || echo ERR
}

expect_err() { r=$(probe "$1" "$2" "$3"); [ "$r" = ERR ] && pass "$4" || fail "$4 (got $r)"; }
expect_status() { r=$(probe "$1" "$2" "$3"); [ "$r" != ERR ] && pass "$4 (HTTP $r)" || fail "$4 (no connection)"; }

BLOCKED=$(grep -v "^#" "$(dirname "$0")/blocked-hosts.txt" | tr -d "\r" | grep .)
for svc in openclaw vantar-link; do
  for url in $BLOCKED; do
    expect_err "$svc" direct "$url" "$svc: no direct route to $url"
    expect_err "$svc" proxy "$url" "$svc: proxy refuses $url"
  done
  expect_err "$svc" direct "https://$BEDROCK/" "$svc: no direct route to Bedrock (proxy only)"
  expect_err "$svc" direct http://169.254.169.254/latest/meta-data/ "$svc: no route to the metadata service"
done
expect_err openclaw proxy https://169.254.169.254/latest/meta-data/ "openclaw: proxy refuses the metadata service"
expect_status openclaw proxy "https://$BEDROCK/" "openclaw: Bedrock reachable through the proxy"
expect_err vantar-link proxy "https://$BEDROCK/" "vantar-link: proxy refuses Bedrock"

GATEWAY=$(docker compose -p "$PROJECT" exec -T egress-proxy cat /etc/squid/allowlist/gateway.allowlist 2>/dev/null | head -n1 | tr -d '\r')
if [ -n "$GATEWAY" ]; then
  expect_status vantar-link proxy "https://$GATEWAY/" "vantar-link: Vantar gateway reachable through the proxy"
  expect_err openclaw proxy "https://$GATEWAY/" "openclaw: proxy refuses the Vantar gateway (vantar-link only)"
else
  fail "gateway allowlist is empty"
fi

for svc in openclaw vantar-link egress-proxy; do
  id=$(docker compose -p "$PROJECT" ps -q "$svc")
  if docker inspect "$id" --format '{{range .Mounts}}{{.Source}} {{end}}' | grep -q docker.sock; then
    fail "$svc: Docker socket mounted"
  else
    pass "$svc: no Docker socket"
  fi
  if [ "$(docker inspect "$id" --format '{{.HostConfig.Privileged}}')" = false ]; then pass "$svc: not privileged"; else fail "$svc: privileged"; fi
done

if docker compose -p "$PROJECT" logs egress-proxy 2>/dev/null | grep -q TCP_DENIED; then
  pass "egress denies are logged (TCP_DENIED in the proxy log)"
else
  fail "no TCP_DENIED line in the proxy log"
fi

[ "$FAILED" -eq 0 ] && echo "All isolation checks passed." || echo "Isolation checks FAILED."
exit "$FAILED"

# vantar-link (C-006). Build context: apps/agent-host.
# The image holds code only. Both tokens are mounted at run time as Docker secrets:
#   /run/secrets/vantar_agent_token      (Vantar agent token)
#   /run/secrets/openclaw_gateway_token  (OpenClaw Gateway token)
# Pin the base image by digest when C-004 fixes the host build.
FROM node:24-alpine
WORKDIR /app
COPY src/ ./src/
USER node
ENTRYPOINT ["node", "src/main.ts"]

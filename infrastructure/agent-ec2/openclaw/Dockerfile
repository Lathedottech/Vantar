# OpenClaw runtime for Claw-SD-01 (C-007). Build context: repository root.
#   docker build -f infrastructure/agent-ec2/openclaw/Dockerfile -t vantar/openclaw:2026.12.15-c007 .
# Base pinned by digest (C-001 findings). The workspace and config are baked in read-only:
# the agent cannot change its own instructions, skill or tool policy.
FROM ghcr.io/openclaw/openclaw:2026.12.15@sha256:53a39786e380ae9766459d790b593905bd39744edbb736e38de6da295df2f7d2

# The Bedrock provider is an official external plugin (not bundled). Installed at build time from npm,
# exact version, into the state dir; nothing is downloaded at run time.
ARG BEDROCK_PLUGIN=npm:@openclaw/amazon-bedrock-provider@2026.12.15
RUN mkdir -p /tmp/plugin-cfg && echo "{}" > /tmp/plugin-cfg/openclaw.json \
 && OPENCLAW_CONFIG_PATH=/tmp/plugin-cfg/openclaw.json OPENCLAW_STATE_DIR=/home/node/.openclaw OPENCLAW_NO_AUTO_UPDATE=1 \
    node /app/openclaw.mjs plugins install "$BEDROCK_PLUGIN" --pin \
 && rm -rf /tmp/plugin-cfg /home/node/.openclaw/logs /home/node/.openclaw/tmp

USER root
RUN install -d -m 0555 /opt/claw /opt/claw/workspace /opt/claw/workspace/skills /opt/claw/workspace/skills/sd-support
COPY --chown=root:root --chmod=0444 agent/sd-support/AGENTS.md /opt/claw/workspace/AGENTS.md
COPY --chown=root:root --chmod=0444 agent/sd-support/SKILL.md /opt/claw/workspace/skills/sd-support/SKILL.md
COPY --chown=root:root --chmod=0444 agent/sd-support/config/openclaw.json /opt/claw/openclaw.json
COPY --chown=root:root --chmod=0444 infrastructure/agent-ec2/openclaw/aws-config /opt/claw/aws-config
COPY --chown=root:root --chmod=0555 infrastructure/agent-ec2/openclaw/entrypoint.sh /opt/claw/entrypoint.sh
USER node

ENV OPENCLAW_CONFIG_PATH=/opt/claw/openclaw.json \
    OPENCLAW_CONFIG_READONLY=1 \
    OPENCLAW_STATE_DIR=/home/node/.openclaw \
    OPENCLAW_NO_AUTO_UPDATE=1 \
    DO_NOT_TRACK=1 \
    AWS_CONFIG_FILE=/opt/claw/aws-config \
    AWS_SHARED_CREDENTIALS_FILE=/dev/null \
    AWS_EC2_METADATA_DISABLED=true \
    AWS_REGION=eu-central-1

ENTRYPOINT ["/opt/claw/entrypoint.sh"]

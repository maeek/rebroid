# syntax=docker/dockerfile:1

ARG ALPINE_IMAGE=alpine:3

FROM ${ALPINE_IMAGE}

LABEL com.rebroid.egress-adapter.version="2"

# iptables brings the nft and legacy backends: the adapter uses whichever one
# the VPN container's firewall uses. curl and jq serve the exit IP test.
RUN apk add --no-cache \
      ca-certificates \
      curl \
      iproute2 \
      iptables \
      iptables-legacy \
      jq

# Plain COPY and chmod: the orchestrator builds this through the engine API,
# which can use Docker's classic builder, where COPY --chmod fails.
COPY egress-adapter /usr/local/bin/egress-adapter
RUN chmod 755 /usr/local/bin/egress-adapter \
    && mkdir -p /run/egress-adapter

# Runs as root with only NET_ADMIN and NET_RAW, in the VPN container's network
# namespace. /run/egress-adapter is a tmpfs on a read-only root filesystem.
HEALTHCHECK --interval=5s --timeout=3s --start-period=15s --retries=2 \
  CMD ["egress-adapter", "health"]
ENTRYPOINT ["egress-adapter"]
CMD ["run"]

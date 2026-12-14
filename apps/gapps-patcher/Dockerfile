# syntax=docker/dockerfile:1.7

FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e

ARG DEBIAN_FRONTEND=noninteractive
LABEL com.rebroid.gapps-patcher.version="3"

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      bash \
      ca-certificates \
      curl \
      git \
      jq \
      make \
      openjdk-17-jre-headless \
      python3 \
      unzip \
      wget \
      xz-utils \
      zip \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --gid 10001 worker \
    && useradd --uid 10001 --gid 10001 --create-home worker \
    && mkdir -p /work /output \
    && chown -R 10001:10001 /work /output

# Plain COPY and chmod: the orchestrator builds this through the engine API,
# which can use Docker's classic builder, where COPY --chmod fails.
COPY run.sh /usr/local/bin/build-gapps
COPY android16.py /usr/local/lib/android16.py
RUN chmod 755 /usr/local/bin/build-gapps

USER 10001:10001
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/build-gapps"]

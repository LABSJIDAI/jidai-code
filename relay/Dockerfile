# The relay: OpenTunnel's server (MIT, https://github.com/anomalyco/opentunnel), built from its source at one commit, with our own page,
# the document that tells MCP servers who is asking, and the program that writes DNS records in Azure.
FROM rust:1.94-bookworm AS server
ARG OPENTUNNEL_COMMIT=7e3f276b5c16cd060821109dcd130e8e59da47e9
WORKDIR /src
RUN git init -q . \
 && git fetch -q --depth 1 https://github.com/anomalyco/opentunnel "$OPENTUNNEL_COMMIT" \
 && git checkout -q FETCH_HEAD \
 && test "$(git rev-parse HEAD)" = "$OPENTUNNEL_COMMIT"
# Linking everything at once takes more memory than a small machine has, and gains nothing here.
ENV CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16
RUN cargo build --release --locked -p opentunnel-server

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl jq util-linux && rm -rf /var/lib/apt/lists/*
COPY --from=server /src/target/release/opentunnel-server /usr/local/bin/opentunnel-server
COPY --from=server /src/LICENSE /usr/share/doc/opentunnel/LICENSE
COPY server/azure-dns /usr/local/bin/azure-dns
COPY site /app/website
ENV WEBSITE_DIR=/app/website DNS_PROVIDER=exec DNS_HOOK=/usr/local/bin/azure-dns
ENTRYPOINT ["/usr/local/bin/opentunnel-server"]

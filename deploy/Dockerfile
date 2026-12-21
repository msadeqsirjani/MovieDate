FROM node:22-bookworm-slim AS frontend
WORKDIR /src/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM rust:bookworm AS backend
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates/ crates/
COPY migrations/ migrations/
COPY --from=frontend /src/frontend/dist/ frontend/dist/
RUN cargo build --locked --release -p moviedate

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd -g 10001 moviedate \
    && useradd -u 10001 -g 10001 -M -s /usr/sbin/nologin moviedate \
    && mkdir -p /data && chown 10001:10001 /data
COPY --from=backend /src/target/release/moviedate /usr/local/bin/moviedate
USER 10001:10001
ENV MOVIEDATE_DATA=/data MOVIEDATE_BIND=0.0.0.0:8080
EXPOSE 8080
VOLUME ["/data"]
ENTRYPOINT ["/usr/local/bin/moviedate"]

# web/Dockerfile
#
# Build from the repository root:
# docker build -f web/Dockerfile -t plush-toy-erp-web:dev .

ARG NODE_BUILDER_IMAGE=node:24.24.0
ARG RUNTIME_BASE_IMAGE=node:24.24.0-slim

FROM ${NODE_BUILDER_IMAGE} AS builder

WORKDIR /app

COPY web/package.json web/pnpm-lock.yaml ./web/
COPY web/patches ./web/patches

RUN npm config set registry https://registry.npmmirror.com && \
    npm install -g pnpm@10.34.10 && \
    pnpm config set store-dir /app/.pnpm-store && \
    pnpm config set registry https://registry.npmmirror.com && \
    cd web && \
    pnpm install --frozen-lockfile

COPY web ./web
COPY config ./config
COPY scripts ./scripts
COPY server/internal/unitpolicy/units.json ./server/internal/unitpolicy/units.json
COPY server/internal/biz/admin_erp_appearance.json ./server/internal/biz/admin_erp_appearance.json

WORKDIR /app/web

ARG ERP_CUSTOMER_PACKAGE=
ARG GIT_SHA=
ARG RELEASE_VERSION=

ENV VITE_GIT_SHA=${GIT_SHA}
ENV VITE_RELEASE_VERSION=${RELEASE_VERSION}

# CI has already generated and checked the committed error-code projection.
# The Web-only image builder consumes that projection and does not install Go.
RUN pnpm build:committed && \
    node ../scripts/build/apply-customer-web-config.mjs \
      --customer "${ERP_CUSTOMER_PACKAGE}" \
      --config-root /app/config \
      --web-build-dir /app/web/build

FROM ${RUNTIME_BASE_IMAGE} AS runtime

ARG GIT_SHA
ARG RELEASE_VERSION

ENV NODE_ENV=production
ENV GIT_SHA=${GIT_SHA}
ENV RELEASE_VERSION=${RELEASE_VERSION}
ENV HOST=0.0.0.0
ENV APP_ID=desktop
ENV PORT=5175
ENV API_ORIGIN=
ENV PROXY_PREFIXES=/rpc,/templates,/readyz/runtime-identity
ENV PROXY_TIMEOUT_MS=30000

WORKDIR /app

COPY --from=builder /app/web/build ./build
COPY --from=builder /app/web/scripts/serveStaticApp.mjs ./scripts/serveStaticApp.mjs
COPY --from=builder /app/web/src/common/consts/attachments.generated.mjs ./src/common/consts/attachments.generated.mjs

USER node

EXPOSE 5175

CMD ["node", "scripts/serveStaticApp.mjs"]

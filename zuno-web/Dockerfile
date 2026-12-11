# ============================================
# Zuno web client (rebranded Stoat for Web, AGPL-3.0)
# Based on Stoat (stoat.chat) - https://github.com/stoatchat/for-web @ 7e46da7
# Build arg LOGO selects the logo set in zuno/logos/: clyde (default) or chat
# ============================================
# Stage 1: Build the web client
# ============================================
FROM node:24-alpine AS builder

RUN apk add --no-cache git python3 make g++

# Optional npm mirror (useful where registry.npmjs.org is slow or blocked)
ARG NPM_REGISTRY=https://registry.npmjs.org/
ENV npm_config_registry=${NPM_REGISTRY} COREPACK_NPM_REGISTRY=${NPM_REGISTRY}

# Install pnpm
RUN corepack enable && corepack prepare pnpm@11.3.0 --activate

WORKDIR /build

# Copy workspace config files for dependency resolution
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./

COPY packages/ packages/

COPY patches/ patches/

# Zuno logo sets + logo switcher
COPY zuno/ zuno/
ARG LOGO=clyde
RUN node zuno/apply-logo.mjs "${LOGO}"

# Install dependencies
RUN pnpm install --frozen-lockfile

# Build sub-dependencies (stoat.js, livekit-components, lingui plugins, panda css etc)
RUN pnpm --filter stoat.js build && \
  pnpm --filter solid-livekit-components build && \
  pnpm --filter client exec lingui compile --typescript && \
  pnpm --filter client exec node scripts/copyAssets.mjs && \
  pnpm --filter client exec panda codegen

RUN pnpm --filter client exec lingui extract
RUN pnpm --filter client exec lingui compile --typescript

# Build the client with placeholder env vars for runtime injection 
# these are replaced by inject.js at container run startup
ENV VITE_HOST=__VITE_HOST__
ENV VITE_API_URL=__VITE_API_URL__
ENV VITE_DEV_WS_URL=__VITE_WS_URL__
ENV VITE_DEV_MEDIA_URL=__VITE_MEDIA_URL__
ENV VITE_DEV_PROXY_URL=__VITE_PROXY_URL__
ENV VITE_DEV_GIFBOX_URL=__VITE_GIFBOX_URL__
ENV VITE_RNNOISE_WORKLET_CDN_URL=__VITE_RNNOISE_WORKLET_CDN_URL__

ARG BASE_PATH=/
ARG PWA_SCOPE
ENV BASE_PATH=${BASE_PATH}
ENV PWA_SCOPE=${PWA_SCOPE}

# plugin-legacy's polyfill detection needs more than Node's default heap
RUN NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--max-old-space-size=4096" pnpm --filter client exec vite build

# ============================================
# Stage 2: Minimal runtime image
# ============================================
FROM node:24-alpine

LABEL org.opencontainers.image.title="zuno-web" \
      org.opencontainers.image.description="Zuno web client. Based on Stoat (stoat.chat)" \
      org.opencontainers.image.licenses="AGPL-3.0-only"

WORKDIR /app

# Copy the server package and install dependencies
ARG NPM_REGISTRY=https://registry.npmjs.org/
COPY docker/package.json docker/inject.js ./
RUN npm install --omit=dev --registry="${NPM_REGISTRY}"

# Copy built static assets stage 1
COPY --from=builder /build/packages/client/dist ./dist

EXPOSE 5000

CMD ["npm", "start"]

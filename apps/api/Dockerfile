FROM node:24-bookworm-slim AS media-tools
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg libimage-exiftool-perl util-linux \
    && rm -rf /var/lib/apt/lists/*

FROM node:24-bookworm-slim AS manifests
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/api-client/package.json packages/api-client/

FROM manifests AS build
RUN npm ci
COPY tsconfig.base.json ./
COPY packages/ packages/
COPY apps/api/ apps/api/
RUN npm run build:api

FROM media-tools AS devtools
WORKDIR /app
ENV METADATA_TEST_TOOLS=1
COPY --from=manifests /app/ /app/
RUN npm ci
COPY --chown=node:node . .
RUN mkdir -p node_modules/.vite && chown node:node /app /app/node_modules/.vite
USER node
CMD ["npm", "test"]

FROM manifests AS production-deps
RUN npm ci --workspace @photos/api --omit=dev

FROM media-tools AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=production-deps /app/ /app/
COPY --from=build /app/apps/api/dist/ apps/api/dist/
COPY --from=build /app/packages/shared/dist/ packages/shared/dist/
RUN install -d -o node -g node -m 0700 /var/lib/photos/media
USER node
EXPOSE 3000
CMD ["node", "apps/api/dist/server.js"]

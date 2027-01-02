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
COPY packages/documents-api/package.json packages/documents-api/
COPY packages/ui/package.json packages/ui/
COPY apps/documents-web/package.json apps/documents-web/
COPY packages/auth/package.json packages/auth/
COPY packages/server-core/package.json packages/server-core/
COPY packages/storage/package.json packages/storage/
COPY apps/auth-api/package.json apps/auth-api/
COPY apps/auth-web/package.json apps/auth-web/
COPY apps/home-api/package.json apps/home-api/
COPY apps/home-web/package.json apps/home-web/

FROM manifests AS build
RUN npm ci
COPY tsconfig.base.json ./
COPY packages/ packages/
COPY apps/auth-api/ apps/auth-api/
COPY apps/home-api/ apps/home-api/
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
COPY --from=build /app/packages/documents-api/dist/ packages/documents-api/dist/
COPY --from=build /app/packages/auth/dist/ packages/auth/dist/
COPY --from=build /app/packages/server-core/dist/ packages/server-core/dist/
COPY --from=build /app/packages/storage/dist/ packages/storage/dist/
COPY --from=build /app/apps/auth-api/dist/ apps/auth-api/dist/
COPY --from=build /app/apps/home-api/dist/ apps/home-api/dist/
RUN install -d -o node -g node -m 0700 /var/lib/photos/media /var/lib/photos/document-jobs /var/lib/photos/android-releases
USER node
EXPOSE 3000
CMD ["node", "apps/api/dist/server.js"]

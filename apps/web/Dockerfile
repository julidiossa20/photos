FROM node:24-bookworm-slim AS build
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
RUN npm ci
COPY tsconfig.base.json ./
COPY packages/ packages/
COPY apps/auth-api/ apps/auth-api/
COPY apps/home-api/ apps/home-api/
COPY apps/web/ apps/web/
COPY apps/documents-web/ apps/documents-web/
COPY apps/auth-web/ apps/auth-web/
COPY apps/home-web/ apps/home-web/
COPY docs/user-guide/ docs/user-guide/
COPY docs/evidence/ docs/evidence/
RUN npm run build:web

FROM nginxinc/nginx-unprivileged:stable-alpine
ENV PHOTOS_TLS_PROXY_IP=172.30.106.1 NGINX_ENVSUBST_FILTER=^PHOTOS_TLS_PROXY_IP$
COPY infrastructure/nginx/default.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/apps/web/dist/ /usr/share/nginx/html/
COPY --from=build /app/apps/documents-web/dist/ /usr/share/nginx/html/documents/
COPY --from=build /app/apps/auth-web/dist/ /usr/share/nginx/html/auth/
COPY --from=build /app/apps/home-web/dist/ /usr/share/nginx/html/home/
EXPOSE 8080

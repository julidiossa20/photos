FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY packages/api-client/package.json packages/api-client/
RUN npm ci
COPY tsconfig.base.json ./
COPY packages/ packages/
COPY apps/web/ apps/web/
COPY docs/user-guide/ docs/user-guide/
COPY docs/evidence/ docs/evidence/
RUN npm run build:web

FROM nginxinc/nginx-unprivileged:stable-alpine
ENV PHOTOS_TLS_PROXY_IP=172.30.106.1 NGINX_ENVSUBST_FILTER=^PHOTOS_TLS_PROXY_IP$
COPY infrastructure/nginx/default.conf /etc/nginx/templates/default.conf.template
COPY --from=build /app/apps/web/dist/ /usr/share/nginx/html/
EXPOSE 8080

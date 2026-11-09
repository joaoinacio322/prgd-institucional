ARG NODE_IMAGE=node:24-bookworm-slim
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY apps/web ./apps/web
RUN npm run build

FROM nginx:1.27.4 AS runtime
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
COPY nginx/default.conf /etc/nginx/conf.d/default.conf
COPY docker-entrypoint.d/40-prgd-config.sh /docker-entrypoint.d/40-prgd-config.sh
RUN chmod +x /docker-entrypoint.d/40-prgd-config.sh
EXPOSE 3000

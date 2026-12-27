# The website. Build it from the main folder of the project, because the guide is in docs/:
#   docker build -f apps/site/Dockerfile -t sandcord-site .
#   docker run -d --restart unless-stopped -p 8080:80 sandcord-site
FROM oven/bun:1.4.0-alpine AS build
WORKDIR /app
COPY . .
ENV ASTRO_TELEMETRY_DISABLED=1
RUN bun install --frozen-lockfile --ignore-scripts --filter @sandcord/site
RUN bun run --bun --cwd apps/site build

FROM nginx:1.30-alpine
COPY apps/site/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/site/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO /dev/null http://127.0.0.1/ || exit 1

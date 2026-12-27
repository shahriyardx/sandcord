FROM oven/bun:1.4.0-alpine AS build
WORKDIR /app
COPY . .
RUN bun install --frozen-lockfile --filter '!@sandcord/site'

FROM oven/bun:1.4.0-alpine
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/server ./apps/server
COPY --from=build /app/apps/web/dist ./apps/web/dist
RUN mkdir /data && chown bun /data
ENV SANDCORD_HOST=0.0.0.0 SANDCORD_DATA=/data
USER bun
VOLUME /data
EXPOSE 4500 4500/udp
CMD ["bun", "apps/server/src/cli.ts", "start"]

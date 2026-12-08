# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*
FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build -- --webpack

FROM build AS tools
ENV NODE_ENV=production
ENTRYPOINT ["sh", "/app/deploy/container-entrypoint.sh"]
CMD ["npm", "run", "db:migrate"]

FROM base AS runtime
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
RUN mkdir -p /app/.next/cache && chown -R node:node /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/scripts/verify-pdf.cjs ./scripts/verify-pdf.cjs
COPY --from=build --chown=node:node /app/deploy/container-entrypoint.sh /app/deploy/check-config.mjs ./deploy/
USER node
EXPOSE 3000
ENTRYPOINT ["sh", "/app/deploy/container-entrypoint.sh"]
CMD ["node", "server.js"]

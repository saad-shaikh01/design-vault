# DesignVault Studio: dashboard (next start) and worker (npm run studio:worker) share this image.
# Studio needs a long-lived Node process and a persistent disk (node:sqlite). Vercel is not supported for Studio.
FROM node:24-bookworm-slim AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    STUDIO_DIR=/data \
    PORT=3000 \
    HOSTNAME=0.0.0.0
# the worker runs through tsx, so dev dependencies stay installed
COPY --from=build --chown=node:node /app /app
COPY --chown=node:node scripts/docker-entrypoint.sh /usr/local/bin/studio-entrypoint
RUN chmod +x /usr/local/bin/studio-entrypoint \
    && mkdir -p /data && chown node:node /data /app/.next /app/.next/cache 2>/dev/null; true
VOLUME ["/data"]
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["studio-entrypoint"]
CMD ["npm", "start", "--", "-H", "0.0.0.0"]

# Production image, used by Railway. Every start applies pending migrations
# (scripts/start.mjs). Build with --build-arg NEXT_PUBLIC_DEMO=1 for the demo.

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm install --no-audit --no-fund

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
ENV DOCKER_BUILD=1
# NEXT_PUBLIC_ values are fixed at build time.
ARG NEXT_PUBLIC_DEMO=0
ARG NEXT_PUBLIC_SENTRY_DSN
ENV NEXT_PUBLIC_DEMO=$NEXT_PUBLIC_DEMO
ENV NEXT_PUBLIC_SENTRY_DSN=$NEXT_PUBLIC_SENTRY_DSN
RUN npm run build && npm run build:start

FROM node:22-alpine AS runner
WORKDIR /app
ARG NEXT_PUBLIC_DEMO=0
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/dist/start.cjs ./start.cjs
COPY --from=builder --chown=nextjs:nodejs /app/drizzle ./drizzle
RUN if [ "$NEXT_PUBLIC_DEMO" != "0" ]; then touch demo-build; fi

USER nextjs
EXPOSE 3000
CMD ["node", "start.cjs"]

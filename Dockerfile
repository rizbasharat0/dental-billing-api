# 1) Install all dependencies (dev deps are needed to compile TypeScript).
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# 2) Compile the API and the web UI (into public/), then drop dev dependencies.
FROM deps AS build
COPY web/package.json web/package-lock.json ./web/
RUN npm --prefix web ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
COPY web ./web
RUN npm run build && npm --prefix web run build && npm prune --omit=dev

# 3) Small runtime image: compiled JS + production node_modules, non-root user.
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/public ./public
COPY --chown=node:node package.json docker-entrypoint.sh ./
USER node
EXPOSE 3000
# Migrate, optionally seed demo data, then start. See docker-entrypoint.sh.
ENTRYPOINT ["./docker-entrypoint.sh"]

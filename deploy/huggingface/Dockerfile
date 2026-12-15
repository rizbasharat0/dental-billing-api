# Dockerfile for the Hugging Face Space that hosts the live demo.
# The Space repo holds only this file and README.md; the code is cloned from GitHub.
# Postgres, Redis and the API run in this one container (scripts/start-all-in-one.sh).

FROM node:22-alpine AS build
RUN apk add --no-cache git
WORKDIR /src
# Re-downloaded on every build: when main gets a new commit this file changes,
# which invalidates the cache below so the Space always builds the latest code.
ADD https://api.github.com/repos/rizbasharat0/dental-billing-api/git/refs/heads/main /tmp/main-ref.json
RUN git clone --depth 1 https://github.com/rizbasharat0/dental-billing-api . \
 && npm ci --no-audit --no-fund \
 && npm run build \
 && npm prune --omit=dev

FROM node:22-alpine
RUN apk add --no-cache postgresql16 postgresql16-client redis
ENV NODE_ENV=production \
    PORT=7860 \
    DATA_DIR=/home/node/data
WORKDIR /app
COPY --from=build --chown=node:node /src/node_modules ./node_modules
COPY --from=build --chown=node:node /src/dist ./dist
COPY --from=build --chown=node:node /src/package.json /src/docker-entrypoint.sh /src/scripts/start-all-in-one.sh ./
# Spaces run the container as uid 1000, which is the node user in this image.
USER node
EXPOSE 7860
CMD ["./start-all-in-one.sh"]

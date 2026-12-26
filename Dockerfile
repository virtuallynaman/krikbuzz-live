# Build both dist directories on the development machine before packaging.
FROM caddy:2-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0 AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY client/dist/ /srv/

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS dependencies
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/
COPY client/package.json client/
# Resolve the native Argon2 binding on the target CPU, never copy host modules.
RUN npm install -g pnpm@11.22.0 && pnpm --filter @krikbuzz/server install --prod --frozen-lockfile --ignore-scripts

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=dependencies /app/node_modules node_modules/
COPY --from=dependencies /app/server server/
COPY server/dist/ server/dist/
COPY server/migrations/ server/migrations/
USER node
RUN node -e "require('./server/node_modules/@node-rs/argon2').hashSync('build check')"
CMD ["node", "server/dist/main.js"]

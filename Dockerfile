FROM node:24-bookworm AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN corepack enable && pnpm --filter @telos/api... install --frozen-lockfile

COPY apps/api apps/api
COPY packages/contracts packages/contracts
RUN pnpm --filter @telos/api... build \
    && rm -rf node_modules apps/api/node_modules packages/contracts/node_modules \
    && pnpm --filter @telos/api... install --prod --frozen-lockfile --offline

FROM node:24-bookworm-slim
WORKDIR /app/apps/api
ENV NODE_ENV=production PORT=8080
# Preserve o layout do workspace para os links de dependências criados pelo pnpm.
COPY --from=build --chown=node:node /app/node_modules /app/node_modules
COPY --from=build --chown=node:node /app/packages/contracts/node_modules /app/packages/contracts/node_modules
COPY --from=build --chown=node:node /app/packages/contracts/package.json /app/packages/contracts/package.json
COPY --from=build --chown=node:node /app/packages/contracts/dist /app/packages/contracts/dist
COPY --from=build --chown=node:node /app/apps/api/package.json ./
COPY --from=build --chown=node:node /app/apps/api/dist ./dist
COPY --from=build --chown=node:node /app/apps/api/node_modules ./node_modules
USER node
EXPOSE 8080
CMD ["node", "--enable-source-maps", "dist/main.js"]

FROM node:24-alpine AS build
WORKDIR /repo
# The workspace root resolves @starter/contracts, so the whole monorepo is needed to install.
COPY package.json package-lock.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace @starter/api --include-workspace-root
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN npm run build -w @starter/api

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/package.json ./
COPY --from=build /repo/packages/contracts ./packages/contracts
COPY --from=build /repo/apps/api/dist ./apps/api/dist
COPY --from=build /repo/apps/api/package.json ./apps/api/
COPY --from=build /repo/apps/api/migrations ./apps/api/migrations
WORKDIR /repo/apps/api
USER node
EXPOSE 3000
# Not "npm start": node must receive SIGTERM itself to stop reading MQTT cleanly.
CMD ["node", "dist/main.js"]

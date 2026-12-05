# Single-service image: builds the React frontend and serves it from the
# Express API, so one Render URL serves both the site and /api.
# Build from the REPO ROOT (Render: Root Directory empty, Dockerfile Path ./Dockerfile).

# ---- 1. build the frontend ----
FROM node:22-bookworm-slim AS client-build
WORKDIR /client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# ---- 2. install server production deps ----
FROM node:22-bookworm-slim AS server-deps
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

# ---- 3. runtime ----
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app
COPY --from=server-deps /app/node_modules ./node_modules
COPY server/package.json ./
COPY server/src ./src
# server/src/index.js serves ../../client/dist -> /client/dist
COPY --from=client-build /client/dist /client/dist
RUN mkdir -p uploads/photos && chown -R node:node uploads
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/index.js"]

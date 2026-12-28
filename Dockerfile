# Build in the full image, run in the slim one (same Debian release). SQLite is Node's own (node:sqlite).
FROM node:24-bookworm@sha256:94e2ee3f505eff24c7ce2b866a6df9285f9652c42c9beefd1070ec3effc13e1f AS build
WORKDIR /app
COPY package.json package-lock.json ./
# No package runs a script of its own while it installs; esbuild's is the one the build needs.
RUN npm ci --ignore-scripts && node node_modules/esbuild/install.js
# The model that removes backgrounds: 170 MB, checked against its known fingerprint. Before the code, so that a
# change in the code does not download it again.
COPY scripts/get-model.mjs scripts/
RUN node scripts/get-model.mjs
COPY . .
# The server is bundled; only two packages with programs of their own stay beside it, for this kind of machine alone.
RUN npm run build && node scripts/runtime.mjs /runtime

FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data HOST=0.0.0.0 PORT=8080 NODE_NO_WARNINGS=1
COPY --from=build /runtime/node_modules ./node_modules
COPY --from=build /app/model ./model
COPY --from=build /app/dist ./dist
COPY package.json LICENSE THIRD_PARTY_NOTICES.md ./
# Mount a volume here, or everything is lost with the container. (No VOLUME line: some hosts refuse to build one.)
# Some hosts mount volumes owned by root; there, run the container as root or give the folder to this user.
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]

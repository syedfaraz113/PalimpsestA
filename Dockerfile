FROM node:22-bookworm-slim AS build
WORKDIR /opt/palimpsest
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm test && npm prune --omit=dev
FROM node:22-bookworm-slim
# Only the builder needs npm. Keep development tooling out of the serving image.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /opt/palimpsest
COPY --from=build /opt/palimpsest/node_modules node_modules
COPY --from=build /opt/palimpsest/dist dist
COPY --from=build /opt/palimpsest/public public
COPY data data
COPY ops/schema.sql ops/002.sql ./ops/
ARG REVISION=local
ENV RELEASE=$REVISION
ENV HOST=0.0.0.0
USER node
EXPOSE 3000
CMD ["node","dist/main.js"]

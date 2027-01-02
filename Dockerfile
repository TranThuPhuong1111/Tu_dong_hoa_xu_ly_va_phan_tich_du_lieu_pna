# Giao diện và API chạy chung một container: backend phục vụ luôn bản build của frontend.
FROM node:22-slim AS frontend
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:22-slim AS backend
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci
COPY backend/ ./
RUN npm run build && npm prune --omit=dev

FROM node:22-slim
WORKDIR /app/backend
ENV NODE_ENV=production FRONTEND_DIR=/app/frontend/dist STORAGE_DIR=/data
RUN mkdir /data && chown node:node /data
COPY --from=backend /app/backend/package.json ./
COPY --from=backend /app/backend/node_modules ./node_modules
COPY --from=backend /app/backend/dist ./dist
COPY --from=frontend /app/frontend/dist /app/frontend/dist
USER node
EXPOSE 3000
CMD ["sh", "-c", "node_modules/.bin/typeorm migration:run -d dist/database/data-source.js && exec node dist/main.js"]

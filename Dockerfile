FROM node:22-alpine AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
RUN npm ci
COPY frontend frontend
RUN npm run build -w frontend

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
RUN npm ci --omit=dev
COPY backend backend
COPY --from=frontend /app/frontend/dist frontend/dist
COPY docker/entrypoint.mjs docker/entrypoint.mjs
RUN mkdir -p backend/uploads
EXPOSE 4000
CMD ["node", "docker/entrypoint.mjs"]

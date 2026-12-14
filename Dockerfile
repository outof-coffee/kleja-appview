FROM node:24-alpine AS builder

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY --from=lexicons lexicons /kleja-app/lexicons
COPY --from=lexicons schemas /kleja-app/schemas
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine

WORKDIR /app
COPY package.json schema.sql ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/build ./build
CMD ["node", "build/api.js"]

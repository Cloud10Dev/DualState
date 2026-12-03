FROM node:24.22.3-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/web/package.json apps/web/
RUN npm ci
COPY . .
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY
RUN npm run build

FROM node:24.22.3-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY package.json ./package.json
COPY apps/web/package.json ./apps/web/package.json
COPY apps/web/vite.config.ts ./apps/web/vite.config.ts
COPY --from=build /app/apps/web/dist ./apps/web/dist
WORKDIR /app/apps/web
EXPOSE 3000
CMD ["sh", "-c", "node /app/node_modules/vite/bin/vite.js preview --host 0.0.0.0 --port ${PORT:-3000}"]

FROM node:20-bookworm AS build
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ffmpeg \
    fontconfig \
    fonts-noto-cjk \
  && fc-cache -fv \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ARG VITE_PUBLIC_PATH=/vlog/
ENV VITE_PUBLIC_PATH=$VITE_PUBLIC_PATH
RUN npm run build
RUN npm prune --omit=dev

FROM node:20-bookworm-slim
WORKDIR /app

RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ffmpeg \
    fontconfig \
    fonts-noto-cjk \
  && fc-cache -fv \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PORT=3847
ENV PUBLIC_PATH=/vlog

COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared

RUN mkdir -p server/output server/uploads

EXPOSE 3847
CMD ["node", "server/index.mjs"]

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN npm ci && npx prisma generate
COPY . .
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_NOVU_APPLICATION_IDENTIFIER
ARG NEXT_PUBLIC_NOVU_USER_SUBSCRIBER_ID
ENV NEXT_PUBLIC_APP_URL=${NEXT_PUBLIC_APP_URL}
ENV NEXT_PUBLIC_NOVU_APPLICATION_IDENTIFIER=${NEXT_PUBLIC_NOVU_APPLICATION_IDENTIFIER}
ENV NEXT_PUBLIC_NOVU_USER_SUBSCRIBER_ID=${NEXT_PUBLIC_NOVU_USER_SUBSCRIBER_ID}
# Next imports database routes while collecting page metadata; no connection is made here.
ENV DATABASE_URL=postgresql://postgres:build-placeholder@localhost:5432/spectral
RUN npm run build

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build --chown=node:node /app /app
RUN mkdir -p /app/public/uploads /app/data/post-images && chown -R node:node /app/public/uploads /app/data/post-images
USER node
EXPOSE 3000
CMD ["npm", "run", "start", "--", "-H", "0.0.0.0"]

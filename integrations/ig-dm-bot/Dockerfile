FROM mcr.microsoft.com/playwright:v1.57.0-noble
WORKDIR /bot
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN mkdir -p /bot/data /bot/logs && chown -R 1000:1000 /bot
USER 1000:1000
ENV BOT_ROOT=/bot PAYLOAD_DIR=/bot/logs
EXPOSE 8787
CMD ["node", "server.js"]

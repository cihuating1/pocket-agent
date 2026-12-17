FROM node:22-slim

WORKDIR /app
COPY package.json server.mjs cli.mjs config.example.json ./
COPY adapters ./adapters
COPY public ./public

ENV AGY_WEB_HOST=0.0.0.0
ENV AGY_WEB_PORT=3296
ENV AGY_DATA_DIR=/data
ENV AGY_WORKDIR=/workspace

RUN mkdir -p /data /workspace
EXPOSE 3296

CMD ["node", "server.mjs"]

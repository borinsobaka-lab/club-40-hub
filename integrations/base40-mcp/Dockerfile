# MCP-сервер Base40 для Claude (только чтение). Контекст сборки — корень
# монорепозитория (Coolify: Base Directory «/», Dockerfile Location
# «/integrations/base40-mcp/Dockerfile», Watch Paths
# «integrations/base40-mcp/**»). ОДИН экземпляр: клиенты OAuth и токены — в
# SQLite на томе /data.
FROM oven/bun:1.4.3-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data

COPY integrations/base40-mcp/package.json integrations/base40-mcp/bun.lock ./
RUN bun install --frozen-lockfile --production
COPY integrations/base40-mcp/src ./src

# Клиенты OAuth, токены и журнал вызовов — на томе: в Coolify добавить
# Persistent Storage с путём /data, иначе после деплоя Claude придётся
# подключать заново, а журнал пропадёт.
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["bun", "src/index.ts"]

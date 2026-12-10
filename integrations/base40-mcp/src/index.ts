import { configProblems, loadConfig } from "./config";
import { connect, makeDirectory, userIdByEmailHash } from "./db";
import { makeDevAuth, makeGoTrue } from "./gotrue";
import { makeHandler } from "./server";
import { Store } from "./store";

// MCP-сервер Base40 для Claude (README.md): только чтение, вход — OAuth,
// суперадминистратор портала. Один экземпляр и том /data (клиенты OAuth,
// токены, журнал вызовов).
const cfg = loadConfig();
const missing = configProblems(cfg);
if (missing.length) console.error("[mcp] не заданы переменные:", missing.join(", "));

const store = new Store(cfg.dataDir);
const sql = connect(cfg.databaseUrl || "postgres://invalid@127.0.0.1:1/none");
const auth = cfg.devLogin ? makeDevAuth((hash) => userIdByEmailHash(sql, hash)) : makeGoTrue(cfg);
if (cfg.devLogin) console.warn("[mcp] DEV_LOGIN: вход без письма, код 000000 — только для проверки на своём компьютере");
const handle = makeHandler({ cfg, store, auth, dir: makeDirectory(sql), sql });

Bun.serve({
  port: cfg.port,
  maxRequestBodySize: 1024 * 1024,
  fetch(req, server) {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || server.requestIP(req)?.address || "unknown";
    return handle(req, ip);
  },
});
console.log(`[mcp] сервер слушает :${cfg.port}, адрес ${cfg.publicUrl}/mcp`);

store.cleanup();
setInterval(() => store.cleanup(), 3_600_000);

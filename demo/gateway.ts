/**
 * Шлюз демо: один порт вместо Supabase и двух приложений.
 *
 * /rest/v1    → PostgREST (настоящая база с RLS)
 * /auth/v1    → заглушка входа: сессия уже есть, пароль и код не нужны
 * /storage/v1 → картинки из demo/assets/storage (только чтение)
 * остальное   → портал или мобильное приложение — по имени хоста
 *
 * Портал — demo.*, приложение — demo-app.* (локально: порт 3000 и 3001).
 * /demo/trainer в приложении — войти тренером, /demo/client — клиенткой.
 */
import { SQL } from "bun";
import { readFileSync } from "node:fs";
import { join, normalize } from "node:path";
import { jwt, type Keys } from "./keys";
import { fixedId } from "./seed/util";

const HERE = import.meta.dir;
const keys = JSON.parse(readFileSync(process.env.DEMO_KEYS!, "utf8")) as Keys;
const PG = process.env.DEMO_PG ?? "postgres://postgres@127.0.0.1:5432";
const ADMIN_DIR = process.env.DEMO_ADMIN ?? "/srv/admin";
const CLIENT_DIR = process.env.DEMO_CLIENT ?? "/srv/client";
const INNER = "http://127.0.0.1:3000";
const REST = "http://127.0.0.1:4003";

// Процессы -------------------------------------------------------------------
type Proc = ReturnType<typeof Bun.spawn>;
let rest: Proc | null = null;
const apps: Record<number, Proc> = {};
let stopping = false;
let resetting: Promise<void> | null = null;

function startRest() {
  rest = Bun.spawn([process.env.DEMO_POSTGREST ?? "postgrest"], {
    env: {
      PGRST_DB_URI: `postgres://authenticator:demo@${new URL(PG).host}/demo`,
      PGRST_DB_SCHEMAS: "public",
      PGRST_DB_ANON_ROLE: "anon",
      PGRST_JWT_SECRET: keys.secret,
      PGRST_DB_MAX_ROWS: "1000",
      PGRST_DB_POOL: "12",
      PGRST_SERVER_HOST: "127.0.0.1",
      PGRST_SERVER_PORT: "4003",
      PGRST_LOG_LEVEL: "crit",
    },
    stdout: "inherit",
    stderr: "inherit",
    onExit: () => {
      if (!stopping && !resetting) setTimeout(startRest, 1000);
    },
  });
}
function startApp(dir: string, port: number) {
  apps[port] = Bun.spawn(["bun", "server/index.mjs"], {
    cwd: dir,
    // Только демо-ключи: ни почты, ни SMS, ни AI, ни пушей.
    env: { PATH: process.env.PATH, NODE_ENV: "production", TZ: "Asia/Tbilisi", HOST: "127.0.0.1", PORT: String(port), VITE_SUPABASE_URL: INNER, SUPABASE_URL: INNER, VITE_SUPABASE_PUBLISHABLE_KEY: keys.anon, SUPABASE_PUBLISHABLE_KEY: keys.anon, APP_SUPABASE_SERVICE_KEY: keys.service, PUSH_WORKER: "off" },
    stdout: "inherit",
    stderr: "inherit",
    onExit: () => {
      if (!stopping) setTimeout(() => startApp(dir, port), 1000);
    },
  });
}
async function run(cmd: string[], env: Record<string, string> = {}) {
  const p = Bun.spawn(cmd, { env: { ...process.env, ...env }, stdout: "inherit", stderr: "inherit" });
  if ((await p.exited) !== 0) throw new Error(`${cmd[0]}: код ${p.exitCode}`);
}

/** База с нуля от сегодняшнего дня: сначала наполняем рядом, потом подменяем. */
async function reset() {
  await run(["psql", "-qX", "-v", "ON_ERROR_STOP=1", `${PG}/postgres`, "-c", "drop database if exists demo_next with (force)", "-c", "create database demo_next template demo_template"]);
  await run(["bun", join(HERE, "seed/index.ts")], { DATABASE_URL: `${PG}/demo_next` });
  rest?.kill();
  await rest?.exited;
  await run(["psql", "-qX", "-v", "ON_ERROR_STOP=1", `${PG}/postgres`, "-c", "drop database if exists demo with (force)", "-c", "alter database demo_next rename to demo"]);
}
function scheduledReset() {
  resetting = reset()
    .catch((e) => console.error("Пересборка демо-базы:", e))
    .finally(() => {
      resetting = null;
      if (!rest || rest.exitCode !== null || rest.killed) startRest();
    });
  return resetting;
}

/** Закончившиеся занятия отмечаются сами — днём демо не «застревает». */
async function markAttended() {
  if (resetting) return;
  const db = new SQL(`${PG}/demo`, { max: 1 });
  try {
    await db.begin(async (tx) => {
      await tx`set local session_replication_role = replica`;
      await tx`update schedule_bookings b set status = 'attended' from schedule_entries e
        where e.id = b.entry_id and b.status = 'booked' and e.ends_at < now() - interval '90 minutes'`;
      await tx`update bookings_log set status = 'attended', completed_at = ends_at, updated_at = now()
        where status = 'booked' and ends_at < now() - interval '90 minutes'`;
    });
  } catch (e) {
    console.error("Отметка посещений:", (e as Error).message);
  } finally {
    await db.end();
  }
}

// Вход -----------------------------------------------------------------------
const USERS = {
  admin: { id: fixedId("owner"), name: "Елена Соколова", email: "e.sokolova@example.com" },
  client: { id: fixedId("hero-user"), name: "Анна Белова", email: "a.belova@example.com" },
  trainer: { id: fixedId("hero-trainer-user"), name: "Полина Орлова", email: "p.orlova@example.com" },
};
type Persona = keyof typeof USERS;
const user = (p: Persona) => ({
  id: USERS[p].id, aud: "authenticated", role: "authenticated", email: USERS[p].email, email_confirmed_at: "2025-01-10T09:00:00Z", phone: "",
  app_metadata: { provider: "email", providers: ["email"] }, user_metadata: { full_name: USERS[p].name, first_name: USERS[p].name.split(" ")[0], locale: "ru" },
  identities: [], created_at: "2025-01-10T09:00:00Z", updated_at: "2025-01-10T09:00:00Z", is_anonymous: false,
});
const EXPIRES = 2082758400;
const session = (p: Persona) => ({
  access_token: jwt(keys.secret, { sub: USERS[p].id, role: "authenticated", aud: "authenticated", email: USERS[p].email, session_id: fixedId(`session-${p}`), is_anonymous: false }),
  token_type: "bearer", expires_in: EXPIRES - Math.floor(Date.now() / 1000), expires_at: EXPIRES, refresh_token: `demo-${p}`, user: user(p),
});
const personaOfToken = (req: Request): Persona | null => {
  try {
    const sub = JSON.parse(Buffer.from(req.headers.get("authorization")!.split(".")[1], "base64url").toString()).sub;
    return (Object.keys(USERS) as Persona[]).find((p) => USERS[p].id === sub) ?? null;
  } catch {
    return null;
  }
};
const json = (v: unknown, status = 200) => Response.json(v, { status, headers: { "access-control-allow-origin": "*" } });

async function auth(req: Request, path: string) {
  if (path === "/user" && req.method === "GET") {
    const p = personaOfToken(req);
    return p ? json(user(p)) : json({ msg: "no session" }, 401);
  }
  if (path === "/token") {
    const body = (await req.json().catch(() => ({}))) as { refresh_token?: string };
    const p = body.refresh_token?.replace("demo-", "") as Persona;
    return USERS[p] ? json(session(p)) : json({ error: "invalid_grant" }, 400);
  }
  if (path === "/logout") return new Response(null, { status: 204 });
  if (path === "/health" || path === "/settings") return json({});
  return json({ msg: "В демо это выключено" }, 403);
}

// Картинки -------------------------------------------------------------------
const FILES = join(HERE, "assets/storage");
async function storage(req: Request, path: string) {
  const open = /^\/(?:object|render\/image)\/(?:public|sign|authenticated)\/(.+)$/.exec(path);
  if (open && (req.method === "GET" || req.method === "HEAD")) {
    const file = Bun.file(join(FILES, normalize(`/${decodeURIComponent(open[1])}`)));
    if (!(await file.exists())) return json({ message: "not found" }, 404);
    return new Response(file, { headers: { "cache-control": "public, max-age=86400", "access-control-allow-origin": "*" } });
  }
  const sign = /^\/object\/sign\/([^/]+)(?:\/(.+))?$/.exec(path);
  if (sign && req.method === "POST") {
    if (sign[2]) return json({ signedURL: `/object/public/${sign[1]}/${sign[2]}` });
    const { paths = [] } = (await req.json()) as { paths?: string[] };
    return json(paths.map((p) => ({ path: p, error: null, signedURL: `/object/public/${sign[1]}/${p}` })));
  }
  if (path.startsWith("/object/list")) return json([]);
  return json({ statusCode: "403", error: "demo", message: "В демо загрузка файлов выключена" }, 403);
}

// Прокси ---------------------------------------------------------------------
const HOP = ["host", "connection", "content-length", "accept-encoding", "transfer-encoding"];
async function proxy(req: Request, target: string) {
  const headers = new Headers(req.headers);
  HOP.forEach((h) => headers.delete(h));
  const res = await fetch(target, { method: req.method, headers, body: req.method === "GET" || req.method === "HEAD" ? undefined : await req.arrayBuffer(), redirect: "manual" });
  const out = new Headers(res.headers);
  ["content-encoding", "content-length", "transfer-encoding", "connection"].forEach((h) => out.delete(h));
  return { res, out };
}

/** Сессия — в localStorage до загрузки приложения: оно открывается уже внутри. */
const boot = (p: Persona) => `<script>try{var k="sb-"+location.hostname.split(".")[0]+"-auth-token",s=${JSON.stringify(session(p)).replace(/</g, "\\u003c")},o=null;try{o=JSON.parse(localStorage.getItem(k))}catch(e){}if(!o||!o.user||o.user.id!==s.user.id||o.access_token!==s.access_token){Object.keys(localStorage).forEach(function(n){if(/queryCache|activity/.test(n))localStorage.removeItem(n)});localStorage.setItem(k,JSON.stringify(s))}var a="base40.activeStudioId";if(${p === "admin"}&&!localStorage.getItem(a))localStorage.setItem(a,"${fixedId("studio-arbat")}")}catch(e){}</script>`;

async function page(req: Request, url: URL, isClient: boolean) {
  if (url.pathname === "/robots.txt") return new Response("User-agent: *\nDisallow: /\n");
  const sw = isClient && /^\/demo\/(client|trainer)\/?$/.exec(url.pathname);
  if (sw) return new Response(null, { status: 302, headers: { location: "/", "set-cookie": `demo_persona=${sw[1]}; Path=/; Max-Age=604800; SameSite=Lax` } });
  const persona: Persona = !isClient ? "admin" : /demo_persona=trainer/.test(req.headers.get("cookie") ?? "") ? "trainer" : "client";
  const { res, out } = await proxy(req, `http://127.0.0.1:${isClient ? 4002 : 4001}${url.pathname}${url.search}`);
  out.set("x-robots-tag", "noindex, nofollow");
  const type = out.get("content-type") ?? "";
  if (!/text\/html|manifest\+json/.test(type)) return new Response(res.body, { status: res.status, headers: out });
  const proto = req.headers.get("x-forwarded-proto") ?? "http";
  const origin = `${proto}://${req.headers.get("host")}`;
  let html = (await res.text()).replaceAll(INNER, origin).replaceAll(INNER.replaceAll("/", "\\/"), origin.replaceAll("/", "\\/"));
  if (type.includes("text/html")) {
    html = html.replace(/<head([^>]*)>/, (m) => m + boot(persona));
    out.set("cache-control", "no-store");
    out.delete("content-security-policy");
  }
  return new Response(html, { status: res.status, headers: out });
}

function serve(port: number) {
  Bun.serve({
    port,
    hostname: "0.0.0.0",
    idleTimeout: 60,
    async fetch(req) {
      const url = new URL(req.url);
      const p = url.pathname;
      const isClient = port === 3001 || /^demo-app\./.test(req.headers.get("host") ?? "");
      try {
        if (req.method === "OPTIONS" && /^\/(rest|auth|storage)\//.test(p)) return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
        if (p === "/demo-health") return new Response(ready ? "ok" : "starting", { status: ready ? 200 : 503 });
        if (p.startsWith("/rest/v1/")) {
          if (resetting) await resetting;
          const { res, out } = await proxy(req, `${REST}/${p.slice(9)}${url.search}`);
          return new Response(res.body, { status: res.status, headers: out });
        }
        if (p.startsWith("/auth/v1/")) return await auth(req, p.slice(8));
        if (p.startsWith("/storage/v1/")) return await storage(req, p.slice(11));
        if (p.startsWith("/realtime/")) return new Response(null, { status: 404 });
        return await page(req, url, isClient);
      } catch (e) {
        console.error(p, (e as Error).message);
        return new Response("Демо запускается, обновите страницу через минуту", { status: 502, headers: { "content-type": "text/plain; charset=utf-8" } });
      }
    },
  });
}

let ready = false;
for (const s of ["SIGTERM", "SIGINT"] as const) process.on(s, () => {
    stopping = true;
    for (const p of [rest, ...Object.values(apps)]) p?.kill();
    process.exit(0);
  });
serve(3000);
serve(3001);
startApp(ADMIN_DIR, 4001);
startApp(CLIENT_DIR, 4002);
await scheduledReset();
ready = true;
console.log("Демо готово");
setInterval(markAttended, 10 * 60_000);
// Раз в сутки, в 04:00 по Москве, — всё заново от нового дня.
let lastReset = new Date().toISOString().slice(0, 10);
setInterval(() => {
  const now = new Date(), today = now.toISOString().slice(0, 10);
  if (now.getUTCHours() === 1 && lastReset !== today) { lastReset = today; void scheduledReset(); }
}, 60_000);

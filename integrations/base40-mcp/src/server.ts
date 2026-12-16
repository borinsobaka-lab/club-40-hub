import type { SQL } from "bun";

import type { Config } from "./config";
import type { EmailAuth } from "./gotrue";
import { codePage, emailPage, homePage, messagePage } from "./pages";
import { randomToken, sha256, type OAuthClient, type Store } from "./store";
import { TOOLS, ToolInputError } from "./tools";

/**
 * HTTP: OAuth 2.1 для custom connector Claude (метаданные RFC 9728 / RFC
 * 8414, динамическая регистрация RFC 7591, код с PKCE S256, обновление
 * токенов с ротацией) и MCP по Streamable HTTP без сессий: POST /mcp —
 * JSON-RPC, ответ — JSON. Войти может только суперадминистратор портала
 * (право portal.admin) — проверка при входе и при каждом запросе (раз в
 * минуту из базы).
 */

export type Directory = {
  /** Есть ли суперадминистратор с такой почтой (SHA-256 от почты в нижнем регистре). */
  isSuperadminEmail(emailHash: string): Promise<boolean>;
  isSuperadmin(userId: string): Promise<boolean>;
};

export type Deps = {
  cfg: Config;
  store: Store;
  auth: EmailAuth;
  dir: Directory;
  /** Подключение ролью mcp_reader — для инструментов. */
  sql: SQL;
  /** Сколько помнить, что человек — суперадминистратор (по умолчанию минута). */
  adminCacheMs?: number;
};

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const SCOPE = "base40.read";
const REQUEST_TTL_MS = 15 * 60_000;
const CODE_TTL_MS = 5 * 60_000;
const MAX_CODE_ATTEMPTS = 5;
/** Сколько после входа повторная отправка формы снова ведёт в Claude. */
const DONE_TTL_MS = 2 * 60_000;
const MAX_CLIENTS = 500;

// --- мелочи -----------------------------------------------------------------

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-expose-headers": "www-authenticate, mcp-session-id",
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...CORS, ...headers },
  });
}

/**
 * form-action: куда может уйти форма, в том числе по перенаправлению —
 * после кода форма ведёт 302 в Claude, и с одним 'self' браузер молча
 * останавливался. Задаёт makeHandler из разрешённых адресов возврата.
 */
let formAction = "'self'";

function html(body: string, status = 200) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-frame-options": "DENY",
      "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; form-action ${formAction}; frame-ancestors 'none'`,
      "referrer-policy": "no-referrer",
    },
  });
}

const oauthError = (error: string, description: string, status = 400) =>
  json({ error, error_description: description }, status);

/** Простой лимит частоты: не больше `max` за `windowMs` на ключ. */
class RateLimit {
  private hits = new Map<string, { n: number; until: number }>();
  allow(key: string, max: number, windowMs: number) {
    const now = Date.now();
    const h = this.hits.get(key);
    if (!h || h.until < now) {
      this.hits.set(key, { n: 1, until: now + windowMs });
      if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.until < now) this.hits.delete(k);
      return true;
    }
    h.n++;
    return h.n <= max;
  }
}

async function readForm(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v ?? "")]));
  }
  const text = await req.text();
  return Object.fromEntries(new URLSearchParams(text));
}

const s256 = (verifier: string) => new Bun.CryptoHasher("sha256").update(verifier).digest("base64url");

function safeEqual(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// --- обработчик -------------------------------------------------------------

export function makeHandler(d: Deps) {
  const { cfg, store, auth, dir } = d;
  const limits = new RateLimit();
  const resourceUrl = `${cfg.publicUrl}/mcp`;
  formAction = [
    "'self'",
    ...cfg.redirectHosts.map((h) => `https://${h}`),
    ...(cfg.allowLocalhostRedirects ? ["http://localhost:*", "http://127.0.0.1:*", "https://localhost:*"] : []),
  ].join(" ");
  const adminCache = new Map<string, { ok: boolean; until: number }>();

  async function stillSuperadmin(userId: string) {
    const c = adminCache.get(userId);
    if (c && c.until > Date.now()) return c.ok;
    const ok = await dir.isSuperadmin(userId);
    adminCache.set(userId, { ok, until: Date.now() + (d.adminCacheMs ?? 60_000) });
    if (!ok) store.deleteUserTokens(userId);
    return ok;
  }

  function redirectAllowed(uri: string) {
    let u: URL;
    try {
      u = new URL(uri);
    } catch {
      return false;
    }
    if (u.hash) return false;
    const host = u.hostname.toLowerCase();
    if (u.protocol === "https:" && cfg.redirectHosts.includes(host)) return true;
    return (
      cfg.allowLocalhostRedirects &&
      (u.protocol === "http:" || u.protocol === "https:") &&
      (host === "localhost" || host === "127.0.0.1" || host === "[::1]")
    );
  }

  function issueTokens(clientId: string, userId: string, scope: string | null) {
    const access = randomToken();
    const refresh = randomToken();
    const now = Date.now();
    store.addToken(access, {
      kind: "access",
      client_id: clientId,
      user_id: userId,
      scope,
      expires_at: now + cfg.accessTokenTtlSec * 1000,
    });
    store.addToken(refresh, {
      kind: "refresh",
      client_id: clientId,
      user_id: userId,
      scope,
      expires_at: now + cfg.refreshTokenTtlSec * 1000,
    });
    return json({
      access_token: access,
      token_type: "Bearer",
      expires_in: cfg.accessTokenTtlSec,
      refresh_token: refresh,
      scope: scope ?? SCOPE,
    });
  }

  // --- метаданные -----------------------------------------------------------

  const protectedResource = () =>
    json({
      resource: resourceUrl,
      authorization_servers: [cfg.publicUrl],
      scopes_supported: [SCOPE],
      bearer_methods_supported: ["header"],
      resource_name: "Base40 (только чтение)",
    });

  const authServer = () =>
    json({
      issuer: cfg.publicUrl,
      authorization_endpoint: `${cfg.publicUrl}/authorize`,
      token_endpoint: `${cfg.publicUrl}/token`,
      registration_endpoint: `${cfg.publicUrl}/register`,
      revocation_endpoint: `${cfg.publicUrl}/revoke`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
      revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
      scopes_supported: [SCOPE],
      authorization_response_iss_parameter_supported: true,
    });

  // --- регистрация клиента --------------------------------------------------

  async function register(req: Request, ip: string) {
    if (!limits.allow(`reg:${ip}`, 20, 3_600_000)) return oauthError("slow_down", "Слишком много регистраций", 429);
    if (store.countClients() >= MAX_CLIENTS) return oauthError("invalid_request", "Достигнут предел клиентов", 403);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return oauthError("invalid_client_metadata", "Ожидается JSON");
    const uris = body.redirect_uris;
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || uris.some((u) => typeof u !== "string"))
      return oauthError("invalid_redirect_uri", "redirect_uris — список адресов");
    const bad = (uris as string[]).filter((u) => !redirectAllowed(u));
    if (bad.length) return oauthError("invalid_redirect_uri", `Адрес возврата не разрешён: ${bad.join(", ")}`);
    const method = String(body.token_endpoint_auth_method ?? "none");
    if (!["none", "client_secret_post", "client_secret_basic"].includes(method))
      return oauthError("invalid_client_metadata", "token_endpoint_auth_method не поддерживается");
    const clientId = `c_${randomToken(16)}`;
    const secret = method === "none" ? null : randomToken();
    const name = typeof body.client_name === "string" ? body.client_name.slice(0, 100) : null;
    const now = Math.floor(Date.now() / 1000);
    store.addClient({
      client_id: clientId,
      client_name: name,
      redirect_uris: uris as string[],
      secret_hash: secret ? sha256(secret) : null,
      created_at: Date.now(),
    });
    console.log(`[oauth] новый клиент ${clientId} (${name ?? "без имени"})`);
    return json(
      {
        client_id: clientId,
        client_id_issued_at: now,
        ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
        client_name: name ?? undefined,
        redirect_uris: uris,
        token_endpoint_auth_method: method,
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        scope: SCOPE,
      },
      201,
    );
  }

  // --- вход -----------------------------------------------------------------

  function authorizeStart(url: URL) {
    const q = url.searchParams;
    const client = store.getClient(q.get("client_id") ?? "");
    if (!client) return html(messagePage("Неизвестное приложение", "Подключите сервер в Claude заново."), 400);
    const redirectUri = q.get("redirect_uri") ?? (client.redirect_uris.length === 1 ? client.redirect_uris[0] : "");
    if (!client.redirect_uris.includes(redirectUri))
      return html(messagePage("Неверный адрес возврата", "redirect_uri не совпадает с зарегистрированным."), 400);
    const back = (error: string, description: string) => {
      const u = new URL(redirectUri);
      u.searchParams.set("error", error);
      u.searchParams.set("error_description", description);
      if (q.get("state")) u.searchParams.set("state", q.get("state")!);
      u.searchParams.set("iss", cfg.publicUrl);
      return Response.redirect(u.toString(), 302);
    };
    if (q.get("response_type") !== "code") return back("unsupported_response_type", "Нужен response_type=code");
    const challenge = q.get("code_challenge");
    if (!challenge || q.get("code_challenge_method") !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge))
      return back("invalid_request", "Нужен PKCE: code_challenge с методом S256");
    const resource = q.get("resource");
    if (resource && ![resourceUrl, cfg.publicUrl].includes(resource.replace(/\/+$/, "")))
      return back("invalid_target", "Неизвестный resource");
    const id = randomToken(24);
    store.addRequest({
      id,
      client_id: client.client_id,
      redirect_uri: redirectUri,
      state: q.get("state"),
      code_challenge: challenge,
      scope: q.get("scope"),
      email_hash: null,
      email: null,
      code_sent_at: null,
      attempts: 0,
      expires_at: Date.now() + REQUEST_TTL_MS,
    });
    return html(emailPage(id, client.client_name ?? "Claude"));
  }

  async function authorizeStep(req: Request, ip: string) {
    const f = await readForm(req);
    const r = store.getRequest(f.req ?? "");
    if (!r)
      return html(
        messagePage(
          "Страница входа устарела",
          "Она действует 15 минут. Закройте это окно и нажмите «Connect» у коннектора Base40 в Claude ещё раз.",
        ),
        400,
      );
    // Форму с кодом отправили второй раз (двойное нажатие, «назад»): вход
    // уже выполнен — снова в Claude, а не «устарела».
    if (r.done_redirect) return Response.redirect(r.done_redirect, 302);
    const client = store.getClient(r.client_id);
    const clientName = client?.client_name ?? "Claude";

    if (f.step === "restart") return html(emailPage(r.id, clientName));

    if (f.step === "email") {
      const email = (f.email ?? "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200)
        return html(emailPage(r.id, clientName, "Неверный адрес почты"), 400);
      if (!limits.allow(`otp:ip:${ip}`, 10, 3_600_000) || !limits.allow(`otp:req:${r.id}`, 3, REQUEST_TTL_MS))
        return html(emailPage(r.id, clientName, "Слишком много попыток. Подождите и попробуйте снова."), 429);
      const hash = sha256(email);
      // Код — только суперадминистратору; ответ одинаковый для любой почты.
      if (await dir.isSuperadminEmail(hash)) {
        try {
          await auth.sendCode(email);
        } catch (e) {
          console.error("[auth] отправка кода:", (e as Error).message);
        }
      }
      store.setRequestEmail(r.id, email, hash);
      return html(codePage(r.id, email, clientName));
    }

    if (f.step === "code") {
      if (!r.email || !r.email_hash) return html(emailPage(r.id, clientName));
      const attempts = store.bumpAttempts(r.id);
      if (attempts > MAX_CODE_ATTEMPTS) {
        store.deleteRequest(r.id);
        return html(messagePage("Слишком много попыток", "Начните подключение в Claude заново."), 429);
      }
      const code = (f.code ?? "").trim();
      const fail = () => html(codePage(r.id, r.email!, clientName, "Код неверный или устарел"), 400);
      if (!/^\d{6}$/.test(code)) return fail();
      if (!(await dir.isSuperadminEmail(r.email_hash))) return fail();
      const userId = await auth.verifyCode(r.email, code).catch(() => null);
      if (!userId || !(await dir.isSuperadmin(userId))) return fail();
      const authCode = randomToken();
      store.addCode(authCode, {
        client_id: r.client_id,
        user_id: userId,
        redirect_uri: r.redirect_uri,
        code_challenge: r.code_challenge,
        scope: r.scope,
        expires_at: Date.now() + CODE_TTL_MS,
      });
      console.log(`[oauth] вход ${userId} → клиент ${r.client_id}`);
      const u = new URL(r.redirect_uri);
      u.searchParams.set("code", authCode);
      if (r.state) u.searchParams.set("state", r.state);
      u.searchParams.set("iss", cfg.publicUrl);
      store.finishRequest(r.id, u.toString(), DONE_TTL_MS);
      return Response.redirect(u.toString(), 302);
    }
    return html(messagePage("Ошибка", "Неизвестный шаг."), 400);
  }

  // --- токены ---------------------------------------------------------------

  function clientAuth(req: Request, f: Record<string, string>) {
    let id = f.client_id ?? "";
    let secret = f.client_secret ?? "";
    const basic = req.headers.get("authorization");
    if (basic?.startsWith("Basic ")) {
      const [u, p] = Buffer.from(basic.slice(6), "base64").toString().split(":");
      id = decodeURIComponent(u ?? "");
      secret = decodeURIComponent(p ?? "");
    }
    const client = store.getClient(id);
    if (!client) return null;
    if (client.secret_hash && !safeEqual(sha256(secret), client.secret_hash)) return null;
    return client;
  }

  async function token(req: Request, ip: string) {
    if (!limits.allow(`token:${ip}`, 120, 60_000)) return oauthError("slow_down", "Слишком часто", 429);
    const f = await readForm(req);
    const client = clientAuth(req, f);
    if (!client) {
      console.warn(`[oauth] token: неизвестный клиент ${String(f.client_id ?? "").slice(0, 40)}`);
      return oauthError("invalid_client", "Неизвестный клиент", 401);
    }
    const res = await tokenGrant(f, client);
    console.log(`[oauth] token ${f.grant_type ?? "?"} клиент ${client.client_id}: ${res.status}`);
    return res;
  }

  async function tokenGrant(f: Record<string, string>, client: OAuthClient) {
    if (f.grant_type === "authorization_code") {
      const c = store.takeCode(f.code ?? "");
      if (!c || c.client_id !== client.client_id) return oauthError("invalid_grant", "Код неверный или устарел");
      if (f.redirect_uri && f.redirect_uri !== c.redirect_uri) return oauthError("invalid_grant", "redirect_uri не совпадает");
      if (!f.code_verifier || !safeEqual(s256(f.code_verifier), c.code_challenge))
        return oauthError("invalid_grant", "PKCE: code_verifier не подходит");
      if (!(await stillSuperadmin(c.user_id))) return oauthError("invalid_grant", "Нет права суперадминистратора");
      return issueTokens(client.client_id, c.user_id, c.scope);
    }

    if (f.grant_type === "refresh_token") {
      const t = store.getToken(f.refresh_token ?? "", "refresh");
      if (!t || t.client_id !== client.client_id) return oauthError("invalid_grant", "Токен неверный или устарел");
      store.deleteToken(f.refresh_token!);
      if (!(await stillSuperadmin(t.user_id))) return oauthError("invalid_grant", "Нет права суперадминистратора");
      return issueTokens(client.client_id, t.user_id, t.scope);
    }

    return oauthError("unsupported_grant_type", "Поддерживаются authorization_code и refresh_token");
  }

  async function revoke(req: Request) {
    const f = await readForm(req);
    const client = clientAuth(req, f);
    if (!client) return oauthError("invalid_client", "Неизвестный клиент", 401);
    const t = f.token ?? "";
    const row = store.getToken(t, "access") ?? store.getToken(t, "refresh");
    if (row && row.client_id === client.client_id) store.deleteToken(t);
    return new Response(null, { status: 200, headers: CORS });
  }

  // --- MCP ------------------------------------------------------------------

  function unauthorized(description: string) {
    return json({ error: "invalid_token", error_description: description }, 401, {
      // Заголовок — только ASCII: описание по-русски — в теле.
      "www-authenticate": `Bearer resource_metadata="${cfg.publicUrl}/.well-known/oauth-protected-resource/mcp", error="invalid_token"`,
    });
  }

  type RpcMessage = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

  const rpcResult = (id: RpcMessage["id"], result: unknown) => ({ jsonrpc: "2.0", id, result });
  const rpcError = (id: RpcMessage["id"], code: number, message: string) => ({
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code, message },
  });

  async function callTool(msg: RpcMessage, who: { userId: string; clientId: string; ip: string }) {
    const name = String(msg.params?.name ?? "");
    const args = (msg.params?.arguments ?? {}) as Record<string, unknown>;
    const tool = TOOLS.find((t) => t.name === name);
    if (!tool) return rpcError(msg.id, -32602, `Неизвестный инструмент: ${name}`);
    if (typeof args !== "object" || Array.isArray(args) || args === null)
      return rpcError(msg.id, -32602, "arguments — объект");
    const started = performance.now();
    let ok = false;
    let error: string | null = null;
    try {
      const data = await tool.run(d.sql, args);
      ok = true;
      return rpcResult(msg.id, { content: [{ type: "text", text: JSON.stringify(data) }] });
    } catch (e) {
      error = (e as Error).message;
      const text = e instanceof ToolInputError ? `Неверные параметры: ${error}` : "Ошибка запроса к базе — попробуйте позже или сузьте период.";
      if (!(e instanceof ToolInputError)) console.error(`[mcp] ${name}:`, error);
      return rpcResult(msg.id, { content: [{ type: "text", text }], isError: true });
    } finally {
      const ms = performance.now() - started;
      store.logToolCall({ user_id: who.userId, client_id: who.clientId, tool: name, args, ok, error, ms, ip: who.ip });
      console.log(
        JSON.stringify({ at: new Date().toISOString(), event: "tool_call", tool: name, user: who.userId, client: who.clientId, ok, ms: Math.round(ms), args, ...(error ? { error } : {}) }),
      );
    }
  }

  async function handleRpc(msg: RpcMessage, who: { userId: string; clientId: string; ip: string }) {
    if (!msg || typeof msg !== "object" || typeof msg.method !== "string") {
      // Ответ клиента на наш запрос (у нас их нет) — молча.
      return msg && "id" in msg && !("method" in msg) ? null : rpcError(msg?.id, -32600, "Invalid Request");
    }
    const isNotification = !("id" in msg) || msg.id === undefined;
    if (isNotification) return null;
    switch (msg.method) {
      case "initialize": {
        console.log(`[mcp] initialize ${who.userId} клиент ${who.clientId}`);
        const asked = String(msg.params?.protocolVersion ?? "");
        return rpcResult(msg.id, {
          protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: "base40", title: "Base40 (только чтение)", version: "1.0.0" },
          instructions:
            "Данные фитнес-клубов Base40 / Lady Stretch (Грузия, суммы в лари ₾, даты по Тбилиси), только чтение. " +
            "id клубов — инструмент catalog (studios). Персональных данных клиентов нет: клиент — только client_id. " +
            "Для показателей «как в дашборде» — analytics; для разделов — membership_sales, schedule, bookings, clients_stats, cash, feedback; смены администраторов — admin_shifts.",
        });
      }
      case "ping":
        return rpcResult(msg.id, {});
      case "tools/list":
        return rpcResult(msg.id, {
          tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({
            name,
            title,
            description,
            inputSchema,
            annotations: { title, ...annotations },
          })),
        });
      case "tools/call":
        return callTool(msg, who);
      case "resources/list":
        return rpcResult(msg.id, { resources: [] });
      case "resources/templates/list":
        return rpcResult(msg.id, { resourceTemplates: [] });
      case "prompts/list":
        return rpcResult(msg.id, { prompts: [] });
      default:
        return rpcError(msg.id, -32601, `Метод не поддерживается: ${msg.method}`);
    }
  }

  async function mcp(req: Request, ip: string) {
    if (req.method !== "POST")
      return new Response("Только POST (Streamable HTTP без потока событий)", {
        status: 405,
        headers: { allow: "POST", ...CORS },
      });
    const origin = req.headers.get("origin");
    if (origin && !redirectAllowed(origin) && origin !== cfg.publicUrl)
      return json(rpcError(null, -32600, "Origin не разрешён"), 403);
    const bearer = req.headers.get("authorization");
    if (!bearer?.startsWith("Bearer ")) return unauthorized("Нужен вход");
    const t = store.getToken(bearer.slice(7).trim(), "access");
    if (!t) return unauthorized("Токен неверный или устарел");
    if (!(await stillSuperadmin(t.user_id))) return unauthorized("Нет права суперадминистратора");
    if (!limits.allow(`mcp:${t.user_id}`, 120, 60_000)) return json(rpcError(null, -32000, "Слишком часто"), 429);

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return json(rpcError(null, -32700, "Parse error"), 400);
    }
    const who = { userId: t.user_id, clientId: t.client_id, ip };
    if (Array.isArray(body)) {
      const out = (await Promise.all(body.map((m) => handleRpc(m as RpcMessage, who)))).filter(Boolean);
      return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
    }
    const out = await handleRpc(body as RpcMessage, who);
    return out ? json(out) : new Response(null, { status: 202, headers: CORS });
  }

  // --- маршруты -------------------------------------------------------------

  return async function handle(req: Request, ip = "unknown"): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    try {
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      if (path === "/health") return json({ ok: true });
      if (path === "/" && req.method === "GET") return html(homePage(cfg.publicUrl));
      if (path.startsWith("/.well-known/oauth-protected-resource")) return protectedResource();
      if (path.startsWith("/.well-known/oauth-authorization-server") || path.startsWith("/.well-known/openid-configuration"))
        return authServer();
      if (path === "/register" && req.method === "POST") return await register(req, ip);
      if (path === "/authorize" && req.method === "GET") return authorizeStart(url);
      if (path === "/authorize" && req.method === "POST") return await authorizeStep(req, ip);
      if (path === "/token" && req.method === "POST") return await token(req, ip);
      if (path === "/revoke" && req.method === "POST") return await revoke(req);
      if (path === "/mcp") return await mcp(req, ip);
      return json({ error: "not_found" }, 404);
    } catch (e) {
      console.error("[http]", path, (e as Error).message);
      return json({ error: "server_error" }, 500);
    }
  };
}

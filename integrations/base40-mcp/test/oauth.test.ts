import type { SQL } from "bun";
import { beforeEach, describe, expect, test } from "bun:test";

import { loadConfig } from "../src/config";
import { makeHandler } from "../src/server";
import { sha256, Store } from "../src/store";

// Путь подключения Claude целиком: регистрация → вход по коду → токены →
// MCP. Вход (GoTrue) и база подменены.

const ADMIN = { email: "boss@example.com", id: "11111111-1111-1111-1111-111111111111", code: "123456" };
const OTHER = { email: "staff@example.com", id: "22222222-2222-2222-2222-222222222222", code: "654321" };
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

function setup() {
  const cfg = loadConfig({ PUBLIC_URL: "https://mcp.test", MCP_DATABASE_URL: "x", SUPABASE_ANON_KEY: "x" });
  const store = new Store(":memory:");
  const sent: string[] = [];
  const admins = new Set([ADMIN.id]);
  const handle = makeHandler({
    cfg,
    store,
    auth: {
      async sendCode(email) {
        sent.push(email);
      },
      async verifyCode(email, code) {
        if (email === ADMIN.email && code === ADMIN.code) return ADMIN.id;
        if (email === OTHER.email && code === OTHER.code) return OTHER.id;
        return null;
      },
    },
    dir: {
      async isSuperadminEmail(hash) {
        return hash === sha256(ADMIN.email) && admins.has(ADMIN.id);
      },
      async isSuperadmin(id) {
        return admins.has(id);
      },
    },
    sql: null as unknown as SQL,
    adminCacheMs: 0,
  });
  const call = (path: string, init?: RequestInit) => handle(new Request(`https://mcp.test${path}`, init), "1.2.3.4");
  return { store, sent, admins, call };
}

const verifier = "v".repeat(64);
const challenge = new Bun.CryptoHasher("sha256").update(verifier).digest("base64url");

const form = (o: Record<string, string>) => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams(o).toString(),
});

async function registerClient(call: ReturnType<typeof setup>["call"]) {
  const res = await call("/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ redirect_uris: [REDIRECT], client_name: "Claude", token_endpoint_auth_method: "none" }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { client_id: string }).client_id;
}

async function startLogin(call: ReturnType<typeof setup>["call"], clientId: string) {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "st-1",
    resource: "https://mcp.test/mcp",
  });
  const res = await call(`/authorize?${q}`);
  expect(res.status).toBe(200);
  const page = await res.text();
  return page.match(/name="req" value="([^"]+)"/)![1];
}

async function login(call: ReturnType<typeof setup>["call"], who = ADMIN) {
  const clientId = await registerClient(call);
  const req = await startLogin(call, clientId);
  await call("/authorize", form({ req, step: "email", email: who.email }));
  const res = await call("/authorize", form({ req, step: "code", code: who.code }));
  return { clientId, res };
}

describe("OAuth и MCP", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  test("метаданные для Claude", async () => {
    const pr = (await (await t.call("/.well-known/oauth-protected-resource/mcp")).json()) as Record<string, unknown>;
    expect(pr).toMatchObject({ resource: "https://mcp.test/mcp", authorization_servers: ["https://mcp.test"] });
    const as = (await (await t.call("/.well-known/oauth-authorization-server")).json()) as Record<string, unknown>;
    expect(as).toMatchObject({
      issuer: "https://mcp.test",
      registration_endpoint: "https://mcp.test/register",
      code_challenge_methods_supported: ["S256"],
    });
  });

  test("без токена — 401 с адресом метаданных", async () => {
    const res = await t.call("/mcp", { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain(
      'resource_metadata="https://mcp.test/.well-known/oauth-protected-resource/mcp"',
    );
  });

  test("регистрация: возврат только в Claude", async () => {
    const res = await t.call("/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ redirect_uris: ["https://evil.example/cb"] }),
    });
    expect(res.status).toBe(400);
  });

  test("суперадминистратор: код → токен → инструменты", async () => {
    const { clientId, res } = await login(t.call);
    expect(t.sent).toEqual([ADMIN.email]);
    expect(res.status).toBe(302);
    const back = new URL(res.headers.get("location")!);
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT);
    expect(back.searchParams.get("state")).toBe("st-1");
    expect(back.searchParams.get("iss")).toBe("https://mcp.test");
    const code = back.searchParams.get("code")!;

    // Чужой verifier — отказ (и код сгорает).
    const bad = await t.call(
      "/token",
      form({ grant_type: "authorization_code", code, client_id: clientId, code_verifier: "x".repeat(64), redirect_uri: REDIRECT }),
    );
    expect(bad.status).toBe(400);

    const { clientId: c2, res: r2 } = await login(t.call);
    const code2 = new URL(r2.headers.get("location")!).searchParams.get("code")!;
    const tok = await t.call(
      "/token",
      form({ grant_type: "authorization_code", code: code2, client_id: c2, code_verifier: verifier, redirect_uri: REDIRECT }),
    );
    expect(tok.status).toBe(200);
    const tokens = (await tok.json()) as { access_token: string; refresh_token: string };

    // Повтор кода — нельзя.
    const again = await t.call(
      "/token",
      form({ grant_type: "authorization_code", code: code2, client_id: c2, code_verifier: verifier }),
    );
    expect(again.status).toBe(400);

    const rpc = (body: unknown, token = tokens.access_token) =>
      t.call("/mcp", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify(body),
      });
    const init = (await (await rpc({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } })).json()) as {
      result: { protocolVersion: string; capabilities: { tools: unknown } };
    };
    expect(init.result.protocolVersion).toBe("2025-06-18");
    expect((await rpc({ jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    const list = (await (await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list" })).json()) as {
      result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] };
    };
    expect(list.result.tools.map((x) => x.name)).toEqual([
      "membership_sales",
      "schedule",
      "bookings",
      "clients_stats",
      "cash",
      "feedback",
      "admin_shifts",
      "catalog",
      "analytics",
    ]);
    expect(list.result.tools.every((x) => x.annotations.readOnlyHint)).toBe(true);

    // Неверные параметры — ошибка инструмента, не падение (и запись в журнал).
    const wrong = (await (await rpc({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "cash", arguments: { date_from: "вчера" } } })).json()) as {
      result: { isError: boolean };
    };
    // resolveStudios идёт в базу раньше проверки дат: в этом тесте базы нет.
    expect(wrong.result.isError).toBe(true);
    expect((t.store.recentToolCalls(5) as { tool: string }[])[0].tool).toBe("cash");

    // Обновление токена с ротацией.
    const ref = await t.call("/token", form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: c2 }));
    expect(ref.status).toBe(200);
    const reuse = await t.call("/token", form({ grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: c2 }));
    expect(reuse.status).toBe(400);

    // Право сняли — токены больше не действуют.
    t.admins.delete(ADMIN.id);
    const t2 = (await ref.json()) as { access_token: string };
    expect((await rpc({ jsonrpc: "2.0", id: 4, method: "tools/list" }, t2.access_token)).status).toBe(401);
  });

  test("не суперадминистратор: письмо не уходит, вход не проходит", async () => {
    const { res } = await login(t.call, OTHER);
    expect(t.sent).toEqual([]);
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Код неверный или устарел");
  });

  test("неверный код — не больше 5 попыток", async () => {
    const clientId = await registerClient(t.call);
    const req = await startLogin(t.call, clientId);
    await t.call("/authorize", form({ req, step: "email", email: ADMIN.email }));
    for (let i = 0; i < 5; i++) expect((await t.call("/authorize", form({ req, step: "code", code: "000000" }))).status).toBe(400);
    expect((await t.call("/authorize", form({ req, step: "code", code: ADMIN.code }))).status).toBe(429);
  });

  test("повторная отправка формы с кодом — снова в Claude с тем же кодом", async () => {
    const clientId = await registerClient(t.call);
    const req = await startLogin(t.call, clientId);
    await t.call("/authorize", form({ req, step: "email", email: ADMIN.email }));
    const first = await t.call("/authorize", form({ req, step: "code", code: ADMIN.code }));
    expect(first.status).toBe(302);
    const again = await t.call("/authorize", form({ req, step: "code", code: ADMIN.code }));
    expect(again.status).toBe(302);
    expect(again.headers.get("location")).toBe(first.headers.get("location"));
  });

  test("неизвестный запрос входа — понятная страница", async () => {
    const res = await t.call("/authorize", form({ req: "nope", step: "code", code: "123456" }));
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("Страница входа устарела");
  });

  test("CSP страницы входа пускает форму в Claude (302 после кода)", async () => {
    const clientId = await registerClient(t.call);
    const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256" });
    const res = await t.call(`/authorize?${q}`);
    const csp = res.headers.get("content-security-policy") ?? "";
    expect(csp).toContain(`form-action 'self' ${new URL(REDIRECT).origin}`);
  });
});

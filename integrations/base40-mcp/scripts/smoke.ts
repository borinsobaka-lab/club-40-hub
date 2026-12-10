/**
 * Проверка сервера целиком, как это делает Claude: регистрация клиента →
 * вход (почта → код) → токен → initialize → tools/list → вызов каждого
 * инструмента. Для локального сервера с DEV_LOGIN=1 и OAUTH_ALLOW_LOCALHOST=1
 * (README.md, «Проверка на своём компьютере»):
 *
 *   bun scripts/smoke.ts http://localhost:3000 owner@example.com
 */
const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/+$/, "");
const email = process.argv[3] ?? "owner@example.com";
const code = process.argv[4] ?? "000000";
const redirect = "http://localhost:9/callback";

function check(ok: boolean, what: string) {
  if (!ok) throw new Error(`✗ ${what}`);
  console.log(`✓ ${what}`);
}

const meta = await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json();
check(meta.resource === `${base}/mcp`, `метаданные ресурса: ${meta.resource}`);
const unauth = await fetch(`${base}/mcp`, { method: "POST", body: "{}" });
check(unauth.status === 401, "без токена — 401");

const reg = await (
  await fetch(`${base}/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: "smoke", redirect_uris: [redirect], token_endpoint_auth_method: "none" }),
  })
).json();
check(!!reg.client_id, `клиент зарегистрирован: ${reg.client_id}`);

const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(48))).toString("base64url");
const challenge = new Bun.CryptoHasher("sha256").update(verifier).digest("base64url");
const q = new URLSearchParams({
  response_type: "code",
  client_id: reg.client_id,
  redirect_uri: redirect,
  code_challenge: challenge,
  code_challenge_method: "S256",
  state: "smoke",
});
const page = await (await fetch(`${base}/authorize?${q}`)).text();
const req = page.match(/name="req" value="([^"]+)"/)?.[1];
check(!!req, "страница входа открылась");

const post = (body: Record<string, string>) =>
  fetch(`${base}/authorize`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  });
await post({ req: req!, step: "email", email });
const done = await post({ req: req!, step: "code", code });
check(done.status === 302, `код принят (${done.status})`);
const authCode = new URL(done.headers.get("location")!).searchParams.get("code")!;

const tok = await (
  await fetch(`${base}/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: authCode,
      client_id: reg.client_id,
      code_verifier: verifier,
      redirect_uri: redirect,
    }),
  })
).json();
check(!!tok.access_token, "токен получен");

let id = 0;
async function rpc(method: string, params?: unknown) {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${tok.access_token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
  });
  return (await res.json()) as { result?: any; error?: { message: string } };
}

const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "smoke", version: "1" } });
check(!!init.result?.serverInfo, `initialize: ${init.result?.serverInfo?.name} ${init.result?.protocolVersion}`);
const tools = (await rpc("tools/list")).result.tools as { name: string }[];
check(tools.length === 8, `инструментов: ${tools.map((t) => t.name).join(", ")}`);

for (const t of tools) {
  const r = await rpc("tools/call", { name: t.name, arguments: { date_from: "2026-01-01" } });
  const text: string = r.result?.content?.[0]?.text ?? "";
  check(!r.result?.isError, `${t.name}: ${text.length} знаков${r.result?.isError ? ` — ${text}` : ""}`);
  if (process.env.SHOW) console.log(JSON.stringify(JSON.parse(text), null, 2).slice(0, 3000));
}
console.log("Готово: сервер работает.");

import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync, randomUUID } from "node:crypto";

import { callbackOrderId, keepzConfig, seal, unseal } from "./keepz";

/**
 * Оплата в приложении — сервер без сети: база (PostgREST) и KEEPZ —
 * подставные. KEEPZ отвечает настоящим «конвертом» своими ключами, поэтому
 * проверяются и шифрование, и формат запросов по документации.
 */

const pair = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
const theirs = pair();
const ours = pair();
const der = (k: ReturnType<typeof pair>["publicKey"]) =>
  k.export({ type: "spki", format: "der" }).toString("base64");
const THEIR_PUBLIC = der(theirs.publicKey);
const THEIR_PRIVATE = theirs.privateKey.export({ type: "pkcs8", format: "pem" }) as string;
const OUR_PUBLIC = der(ours.publicKey);
const OUR_PRIVATE = ours.privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");

const USER = randomUUID();
const PACK = randomUUID();

type Row = Record<string, unknown> & { id: string; status: string };
type Call = { method: string; path: string; payload: Record<string, unknown> };

let rows: Map<string, Row>;
let orders: Map<string, string>;
let calls: Call[];
let portalUser: boolean;
let stale: string[];
let deny: number | null;
let cancelFails: boolean;

const realFetch = globalThis.fetch;
let mod: typeof import("./service.server");

const row = (extra: Partial<Row> = {}): Row => ({
  id: randomUUID(),
  is_test: true,
  user_id: USER,
  membership_name: "Пакет 8",
  amount: 160,
  status: "open",
  issued_at: null,
  error: null,
  created_at: new Date().toISOString(),
  checked_at: null,
  ...extra,
});
const put = (extra: Partial<Row> = {}, order = "INITIAL") => {
  const r = row(extra);
  rows.set(r.id, r);
  orders.set(r.id, order);
  return r.id;
};

beforeAll(async () => {
  Object.assign(process.env, {
    VITE_SUPABASE_URL: "https://sb.test",
    VITE_SUPABASE_PUBLISHABLE_KEY: "anon",
    APP_SUPABASE_SERVICE_KEY: "service",
    KEEPZ_INTEGRATOR_ID: "integrator",
    KEEPZ_RECEIVER_ID: "receiver",
    KEEPZ_PUBLIC_KEY: THEIR_PUBLIC,
    KEEPZ_PRIVATE_KEY: OUR_PRIVATE,
  });
  delete process.env.KEEPZ_MODE;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? "GET";
    const json = (b: unknown, status = 200) =>
      new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

    if (url.host === "gateway.dev.keepz.me") {
      const env =
        method === "POST"
          ? JSON.parse(String(init!.body))
          : Object.fromEntries(url.searchParams.entries());
      expect(env.identifier).toBe("integrator");
      expect(String(env.aes)).toBe("true");
      const payload = unseal(env, THEIR_PRIVATE);
      const path = url.pathname.replace("/ecommerce-service", "");
      calls.push({ method, path, payload });
      const id = String(payload.integratorOrderId);
      const ok = (b: unknown) => json(seal(b, OUR_PUBLIC));
      if (path === "/api/integrator/order") {
        if (deny && payload.callbackUri)
          return json({ message: "no permission", statusCode: deny, exceptionGroup: 3 }, 403);
        orders.set(id, "INITIAL");
        return ok({ integratorOrderId: id, urlForQR: `https://pay.keepz.me/${id}` });
      }
      const status = orders.get(id);
      if (!status) return json({ message: "not found", statusCode: 6005, exceptionGroup: 5 }, 404);
      if (path === "/api/integrator/order/cancel") {
        if (cancelFails) {
          orders.set(id, "SUCCESS");
          return json({ message: "finalised", statusCode: 6006, exceptionGroup: 2 }, 409);
        }
        orders.set(id, "CANCELED");
        return ok({ integratorOrderId: id, status: "CANCELED" });
      }
      return ok({ integratorOrderId: id, status, transactionId: 42 });
    }

    const args = init?.body ? JSON.parse(String(init.body)) : {};
    if (url.pathname.endsWith("/rpc/is_portal_user")) return json(portalUser);
    if (url.pathname.endsWith("/rpc/app_payment_start")) {
      const r = row();
      rows.set(r.id, r);
      return json({ payment: r, stale });
    }
    if (url.pathname.endsWith("/rpc/app_payment_opened")) return json(null);
    if (url.pathname.endsWith("/rpc/app_payments_due")) return json([...rows.values()]);
    if (url.pathname.endsWith("/rpc/app_payment_settle")) {
      const r = rows.get(args.p_id)!;
      const s = args.p_provider_status as string;
      if (s === "SUCCESS") Object.assign(r, { status: "paid", issued_at: "now" });
      else if (r.status === "open" && s === "FAILED") r.status = "failed";
      else if (r.status === "open" && s === "CANCELED") r.status = "canceled";
      return json(r);
    }
    if (url.pathname.endsWith("/rest/v1/app_payments")) {
      const r = rows.get(url.searchParams.get("id")!.replace("eq.", ""));
      return json(r ? [r] : []);
    }
    throw new Error(`лишний запрос ${url}`);
  }) as typeof fetch;
  mod = await import("./service.server");
});

beforeEach(() => {
  rows = new Map();
  orders = new Map();
  calls = [];
  portalUser = true;
  stale = [];
  deny = null;
  cancelFails = false;
});

afterAll(() => {
  globalThis.fetch = realFetch;
});

const start = () =>
  mod.startPayment({
    userId: USER,
    membershipId: PACK,
    locale: "ru",
    appOrigin: "https://app.lady-stretch.one",
    callbackUrl: "https://admin.base40.fit/api/keepz-callback",
  });

describe("настройки KEEPZ", () => {
  test("без ключей выключено; боевой режим — только явно", () => {
    expect(keepzConfig({})).toBeNull();
    expect(keepzConfig(process.env)?.test).toBe(true);
    const live = keepzConfig({ ...process.env, KEEPZ_MODE: "live" });
    expect(live?.baseUrl).toBe("https://gateway.keepz.me/ecommerce-service");
  });

  test("в тестовом режиме оплата — только сотрудникам портала", async () => {
    expect(await mod.paymentsEnabled(USER)).toBe(true);
    portalUser = false;
    expect(await mod.paymentsEnabled(USER)).toBe(false);
    expect(await start()).toEqual({ error: "not_configured" });
    expect(calls).toEqual([]);
  });
});

describe("оплата", () => {
  test("заказ: сумма из базы, адреса возврата и колбэка", async () => {
    const res = await start();
    if (!("url" in res)) throw new Error("нет адреса");
    expect(res.url).toBe(`https://pay.keepz.me/${res.id}`);
    expect(calls[0].payload).toEqual({
      amount: 160,
      currency: "GEL",
      receiverId: "receiver",
      receiverType: "BRANCH",
      integratorId: "integrator",
      integratorOrderId: res.id,
      language: "EN",
      successRedirectUri: `https://app.lady-stretch.one/payment?id=${res.id}`,
      failRedirectUri: `https://app.lady-stretch.one/payment?id=${res.id}`,
      callbackUri: "https://admin.base40.fit/api/keepz-callback",
    });
  });

  test("свои адреса не разрешены — заказ без них; другая ошибка — отказ", async () => {
    deny = 6056;
    expect("url" in (await start())).toBe(true);
    expect(calls[1].payload.callbackUri).toBeUndefined();
    deny = 6022;
    expect(await start()).toEqual({ error: "provider_error" });
  });

  test("прежняя неоплаченная попытка отменяется у KEEPZ", async () => {
    stale = [put()];
    expect("url" in (await start())).toBe(true);
    expect(rows.get(stale[0])!.status).toBe("canceled");
    expect(calls.map((c) => c.method)).toEqual(["GET", "DELETE", "POST"]);
  });

  test("прежняя успела оплатиться — второй заказ не создаётся", async () => {
    stale = [put()];
    cancelFails = true;
    const res = await start();
    expect(res).toMatchObject({ payment: { id: stale[0], status: "paid" } });
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  test("статус спрашивают у KEEPZ; чужую оплату не показывают", async () => {
    const id = put();
    expect(await mod.checkPayment(USER, id)).toMatchObject({ payment: { status: "pending" } });
    orders.set(id, "SUCCESS");
    expect(await mod.checkPayment(randomUUID(), id)).toEqual({ error: "not_found" });
    expect(await mod.checkPayment(USER, id)).toMatchObject({ payment: { status: "paid" } });
  });

  test("колбэк — только повод спросить статус", async () => {
    const id = put();
    const body = { integratorOrderId: id, status: "SUCCESS", amount: 160 };
    expect(callbackOrderId(body, OUR_PRIVATE)).toBe(id);
    expect(callbackOrderId(seal(body, OUR_PUBLIC), OUR_PRIVATE)).toBe(id);
    expect(callbackOrderId({ integratorOrderId: "1" }, OUR_PRIVATE)).toBeNull();
    await mod.paymentCallback(id);
    expect(rows.get(id)!.status).toBe("open");
    orders.set(id, "SUCCESS");
    await mod.paymentCallback(id);
    expect(rows.get(id)!.status).toBe("paid");
  });

  test("фоновый проход: оплаченное выдаёт, забытое через час закрывает", async () => {
    const old = new Date(Date.now() - 2 * 3600_000).toISOString();
    const paid = put({}, "SUCCESS");
    const forgotten = put({ created_at: old });
    const thinking = put({ created_at: old }, "PROCESSING");
    await mod.runAppPayments();
    expect(rows.get(paid)!.status).toBe("paid");
    expect(rows.get(forgotten)!.status).toBe("canceled");
    expect(rows.get(thinking)!.status).toBe("open");
  });
});

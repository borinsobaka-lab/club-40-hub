import {
  constants,
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
  type KeyObject,
} from "node:crypto";

/**
 * KEEPZ eCommerce API (https://www.developers.keepz.me, документация —
 * bitbucket.org/keepzme/keepz-integration-skill): оплата картой, через банк,
 * криптовалютой на странице KEEPZ. Запросы и ответы — в «конверте»: данные под
 * AES-256-CBC со своим ключом на запрос, ключ и IV — под RSA-OAEP-SHA256.
 * Ошибки приходят открытым JSON { message, statusCode, exceptionGroup }.
 */

export type KeepzConfig = {
  baseUrl: string;
  test: boolean;
  /** identifier в конверте; у KEEPZ на практике совпадает с integratorId. */
  identifier: string;
  integratorId: string;
  receiverId: string;
  /** Открытый ключ KEEPZ — шифруем запросы. */
  publicKey: string;
  /** Наш закрытый ключ — расшифровываем ответы. */
  privateKey: string;
};

const LIVE_URL = "https://gateway.keepz.me/ecommerce-service";
const TEST_URL = "https://gateway.dev.keepz.me/ecommerce-service";
const TIMEOUT_MS = 15_000;

/** Настройки из окружения; null — не заданы, оплата в приложении выключена. */
export function keepzConfig(env: Record<string, string | undefined>): KeepzConfig | null {
  const get = (k: string) => env[k]?.trim() || "";
  const integratorId = get("KEEPZ_INTEGRATOR_ID");
  const receiverId = get("KEEPZ_RECEIVER_ID");
  const publicKey = get("KEEPZ_PUBLIC_KEY");
  const privateKey = get("KEEPZ_PRIVATE_KEY");
  if (!integratorId || !receiverId || !publicKey || !privateKey) return null;
  // Боевой режим — только явным KEEPZ_MODE=live: забытая переменная не должна
  // открыть оплату всем.
  const test = get("KEEPZ_MODE") !== "live";
  return {
    baseUrl: test ? TEST_URL : LIVE_URL,
    test,
    identifier: get("KEEPZ_IDENTIFIER") || integratorId,
    integratorId,
    receiverId,
    publicKey,
    privateKey,
  };
}

export type KeepzEnvelope = { encryptedData: string; encryptedKeys: string; aes: true };

/** Ключ — PEM (в том числе с «\n» текстом) или base64 DER, как выдаёт KEEPZ. */
function loadKey(raw: string, kind: "public" | "private"): KeyObject {
  const text = raw.replace(/\\n/g, "\n").trim();
  if (text.includes("-----BEGIN"))
    return kind === "public" ? createPublicKey(text) : createPrivateKey(text);
  const key = Buffer.from(text, "base64");
  if (kind === "public") {
    try {
      return createPublicKey({ key, format: "der", type: "spki" });
    } catch {
      return createPublicKey({ key, format: "der", type: "pkcs1" });
    }
  }
  try {
    return createPrivateKey({ key, format: "der", type: "pkcs8" });
  } catch {
    return createPrivateKey({ key, format: "der", type: "pkcs1" });
  }
}

const OAEP = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" } as const;

export function seal(data: unknown, publicKey: string): KeepzEnvelope {
  const key = randomBytes(32);
  const iv = randomBytes(16);
  const cipher = createCipheriv("aes-256-cbc", key, iv);
  const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()]);
  const keys = Buffer.from(`${key.toString("base64")}.${iv.toString("base64")}`, "utf8");
  return {
    encryptedData: body.toString("base64"),
    encryptedKeys: publicEncrypt({ key: loadKey(publicKey, "public"), ...OAEP }, keys).toString(
      "base64",
    ),
    aes: true,
  };
}

export function unseal(
  envelope: { encryptedData: string; encryptedKeys: string },
  privateKey: string,
): Record<string, unknown> {
  const [key, iv] = privateDecrypt(
    { key: loadKey(privateKey, "private"), ...OAEP },
    Buffer.from(envelope.encryptedKeys, "base64"),
  )
    .toString("utf8")
    .split(".")
    .map((part) => Buffer.from(part, "base64"));
  const decipher = createDecipheriv("aes-256-cbc", key, iv);
  const body = Buffer.concat([
    decipher.update(Buffer.from(envelope.encryptedData, "base64")),
    decipher.final(),
  ]);
  return JSON.parse(body.toString("utf8")) as Record<string, unknown>;
}

function isEnvelope(v: unknown): v is KeepzEnvelope {
  const o = v as Partial<KeepzEnvelope> | null;
  return typeof o?.encryptedData === "string" && typeof o.encryptedKeys === "string";
}

/** Ответ KEEPZ с ошибкой; code — statusCode из тела (0 — сеть, таймаут, не JSON). */
export class KeepzError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

/** Заказ не найден у KEEPZ. */
export const KEEPZ_NOT_FOUND = 6005;
/** Нет разрешения на свои адреса возврата / колбэка — их задают в KEEPZ один раз. */
const NO_DYNAMIC_URLS = new Set([6036, 6056]);

async function call(
  cfg: KeepzConfig,
  method: "GET" | "POST" | "DELETE",
  path: string,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const body = { identifier: cfg.identifier, ...seal(payload, cfg.publicKey) };
  let url = cfg.baseUrl + path;
  if (method !== "POST") {
    url += `?${new URLSearchParams({ ...body, aes: "true" })}`;
  }
  let res: Response;
  let data: unknown;
  try {
    res = await fetch(url, {
      method,
      headers: {
        Accept: "application/json",
        ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
      },
      body: method === "POST" ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    data = await res.json();
  } catch (e) {
    throw new KeepzError(0, (e as Error).message);
  }
  if (res.ok && isEnvelope(data)) return unseal(data, cfg.privateKey);
  const err = data as { message?: unknown; statusCode?: unknown } | null;
  throw new KeepzError(
    typeof err?.statusCode === "number" ? err.statusCode : 0,
    `${res.status} ${typeof err?.message === "string" ? err.message : "неожиданный ответ"}`,
  );
}

/** Создать заказ; ответ — адрес страницы оплаты. */
export async function createOrder(
  cfg: KeepzConfig,
  order: {
    id: string;
    amount: number;
    language: "EN" | "KA";
    returnUrl: string;
    callbackUrl: string;
  },
): Promise<string> {
  const base = {
    amount: order.amount,
    currency: "GEL",
    receiverId: cfg.receiverId,
    receiverType: "BRANCH",
    integratorId: cfg.integratorId,
    integratorOrderId: order.id,
    language: order.language,
  };
  let data: Record<string, unknown>;
  try {
    data = await call(cfg, "POST", "/api/integrator/order", {
      ...base,
      successRedirectUri: order.returnUrl,
      failRedirectUri: order.returnUrl,
      callbackUri: order.callbackUrl,
    });
  } catch (e) {
    if (!(e instanceof KeepzError) || !NO_DYNAMIC_URLS.has(e.code)) throw e;
    // Без разрешения оплата всё равно работает: статус спрашиваем сами.
    console.warn(`[keepz] свои адреса возврата не разрешены: ${e.code} ${e.message}`);
    data = await call(cfg, "POST", "/api/integrator/order", base);
  }
  const url = data.urlForQR;
  if (typeof url !== "string" || !url.startsWith("https://"))
    throw new KeepzError(0, "в ответе нет адреса оплаты");
  return url;
}

export type KeepzOrder = { status: string; transactionId: string | null };

const orderRef = (cfg: KeepzConfig, id: string) => ({
  integratorId: cfg.integratorId,
  integratorOrderId: id,
});

/** Состояние заказа — единственный источник правды об оплате. */
export async function orderStatus(cfg: KeepzConfig, id: string): Promise<KeepzOrder> {
  const data = await call(cfg, "GET", "/api/integrator/order/status", orderRef(cfg, id));
  if (data.integratorOrderId !== id || typeof data.status !== "string")
    throw new KeepzError(0, "ответ о другом заказе или без статуса");
  return {
    status: data.status,
    transactionId: data.transactionId != null ? String(data.transactionId) : null,
  };
}

/** Отменить неоплаченный заказ (INITIAL / PROCESSING). */
export async function cancelOrder(cfg: KeepzConfig, id: string): Promise<void> {
  await call(cfg, "DELETE", "/api/integrator/order/cancel", orderRef(cfg, id));
}

/**
 * Номер заказа из колбэка: тело — открытый JSON или такой же конверт.
 * Больше ничего из колбэка не берём: подписи у него нет.
 */
export function callbackOrderId(body: unknown, privateKey: string): string | null {
  let data = body as Record<string, unknown> | null;
  if (isEnvelope(body)) {
    try {
      data = unseal(body, privateKey);
    } catch {
      return null;
    }
  }
  const id = data?.integratorOrderId;
  return typeof id === "string" && isUuid(id) ? id.toLowerCase() : null;
}

export const isUuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

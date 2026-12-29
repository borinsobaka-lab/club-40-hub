import { getSupabaseAdmin, hasSupabaseAdmin } from "@/integrations/supabase/client.server";
import {
  cancelOrder,
  createOrder,
  KEEPZ_NOT_FOUND,
  KeepzError,
  keepzConfig,
  orderStatus,
  type KeepzConfig,
} from "./keepz";

/**
 * Оплата абонементов в мобильном приложении (решение владельца 2026-12-29).
 * Кому можно и что выдать, решает база (app_payment_*,
 * db/migrations/2026-12-29_zzzzzzzzzzz_app_payments.sql); оплачено ли —
 * только ответ KEEPZ на запрос статуса. Его спрашивают трое: приложение после
 * возврата, колбэк KEEPZ и фоновый проход раз в минуту — поэтому закрытое
 * приложение или потерянный колбэк выдаче не мешают.
 *
 * Тестовый режим (KEEPZ_MODE не live): деньги не настоящие, а абонемент
 * выдаётся настоящий, поэтому оплата открыта только сотрудникам портала.
 */

type Payment = {
  id: string;
  is_test: boolean;
  user_id: string | null;
  membership_name: string;
  amount: number;
  status: "open" | "paid" | "failed" | "canceled" | "refunded";
  provider_status: string | null;
  issued_at: string | null;
  error: string | null;
  created_at: string;
  checked_at: string | null;
};

export type PaymentError =
  | "not_configured"
  | "no_client"
  | "not_available"
  | "has_membership"
  | "too_many_requests"
  | "payment_pending"
  | "provider_error"
  | "server_error"
  | "not_found";

/** Что видит приложение: paid — только когда абонемент уже выдан. */
export type PaymentView = {
  id: string;
  status: "pending" | "paid" | "failed";
  membership: string;
  amount: number;
};

const MINUTE = 60_000;
/** Не начатую оплату закрываем через час, начатую (банк думает) — через сутки. */
const INITIAL_TTL = 60 * MINUTE;
const PROCESSING_TTL = 24 * 60 * MINUTE;
/** Заказ мог не успеть появиться у KEEPZ — «не найден» сразу не окончательно. */
const NOT_FOUND_GRACE = 10 * MINUTE;
/** Чаще этого один заказ у KEEPZ не спрашиваем. */
const CHECK_EVERY = 2_500;

const config = () => (hasSupabaseAdmin() ? keepzConfig(process.env) : null);

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getSupabaseAdmin().rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data as T;
}

async function configFor(userId: string): Promise<KeepzConfig | null> {
  const cfg = config();
  if (!cfg || !cfg.test) return cfg;
  return (await rpc<boolean>("is_portal_user", { _user_id: userId })) ? cfg : null;
}

/** Показывать ли этому человеку кнопку «Оплатить». */
export async function paymentsEnabled(userId: string): Promise<boolean> {
  return (await configFor(userId)) !== null;
}

/** Работает ли оплата — для подсказки в «Номенклатурах». */
export function paymentsMode(): "off" | "test" | "live" {
  const cfg = config();
  return !cfg ? "off" : cfg.test ? "test" : "live";
}

async function settle(id: string, order: { status: string; transactionId?: string | null }) {
  const row = await rpc<Payment>("app_payment_settle", {
    p_id: id,
    p_provider_status: order.status,
    p_transaction: order.transactionId ?? null,
  });
  if (row.status === "paid" && !row.issued_at)
    console.error(
      `[app-payments] ${id}: оплачен, абонемент не выдан — ${row.error ?? order.status}`,
    );
  return row;
}

/** Спросить KEEPZ и записать; close — закрыть, если ещё не оплачен. */
async function refresh(cfg: KeepzConfig, p: Payment, close = false): Promise<Payment> {
  // Попытка из другого режима: у этого шлюза её нет.
  if (p.is_test !== cfg.test) return p.status === "open" ? settle(p.id, { status: "CANCELED" }) : p;
  const age = Date.now() - Date.parse(p.created_at);
  try {
    const order = await orderStatus(cfg, p.id);
    const waiting = order.status === "INITIAL" || order.status === "PROCESSING";
    const expired = age > (order.status === "INITIAL" ? INITIAL_TTL : PROCESSING_TTL);
    if (!waiting || !(close || expired)) return await settle(p.id, order);
    try {
      await cancelOrder(cfg, p.id);
      return await settle(p.id, { status: "CANCELED" });
    } catch (e) {
      if (!(e instanceof KeepzError)) throw e;
      // Не отменился — вероятно, только что оплачен.
      return await settle(p.id, await orderStatus(cfg, p.id));
    }
  } catch (e) {
    if (e instanceof KeepzError && e.code === KEEPZ_NOT_FOUND && (close || age > NOT_FOUND_GRACE))
      return settle(p.id, { status: "FAILED" });
    throw e;
  }
}

async function load(id: string): Promise<Payment | null> {
  const { data, error } = await getSupabaseAdmin()
    .from("app_payments")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`app_payments: ${error.message}`);
  return data as Payment | null;
}

function view(p: Payment): PaymentView {
  return {
    id: p.id,
    status:
      p.status === "paid"
        ? p.issued_at
          ? "paid"
          : "pending"
        : p.status === "open"
          ? "pending"
          : "failed",
    membership: p.membership_name,
    amount: Number(p.amount),
  };
}

const recentlyChecked = (p: Payment) =>
  p.checked_at !== null && Date.now() - Date.parse(p.checked_at) < CHECK_EVERY;

/** Начать оплату: адрес страницы KEEPZ или прежняя, как оказалось, оплаченная попытка. */
export async function startPayment(args: {
  userId: string;
  membershipId: string;
  locale: unknown;
  appOrigin: string;
  callbackUrl: string;
}): Promise<{ url: string; id: string } | { payment: PaymentView } | { error: PaymentError }> {
  const cfg = await configFor(args.userId);
  if (!cfg) return { error: "not_configured" };
  const res = await rpc<{ error?: PaymentError; payment?: Payment; stale?: string[] }>(
    "app_payment_start",
    { p_user: args.userId, p_membership: args.membershipId, p_test: cfg.test },
  );
  if (!res.payment) return { error: res.error ?? "server_error" };
  const { id, amount } = res.payment;

  // Прежние неоплаченные попытки закрываем: иначе в забытой вкладке банка
  // можно заплатить второй раз.
  for (const staleId of res.stale ?? []) {
    let old: Payment | null = null;
    try {
      const row = await load(staleId);
      old = row && (await refresh(cfg, row, true));
    } catch (e) {
      console.error(`[app-payments] ${staleId}: закрыть —`, (e as Error).message);
      await settle(id, { status: "CANCELED" });
      return { error: "payment_pending" };
    }
    if (old && (old.status === "paid" || old.status === "open")) {
      await settle(id, { status: "CANCELED" });
      return { payment: view(old) };
    }
  }

  try {
    const url = await createOrder(cfg, {
      id,
      amount: Number(amount),
      language: args.locale === "ka" ? "KA" : "EN",
      returnUrl: `${args.appOrigin}/payment?id=${id}`,
      callbackUrl: args.callbackUrl,
    });
    await rpc("app_payment_opened", { p_id: id, p_url: url });
    return { url, id };
  } catch (e) {
    console.error(`[app-payments] ${id}: создать заказ —`, (e as Error).message);
    await settle(id, { status: "FAILED" });
    return { error: "provider_error" };
  }
}

/** Состояние своей попытки — приложение спрашивает после возврата с оплаты. */
export async function checkPayment(
  userId: string,
  id: string,
): Promise<{ payment: PaymentView } | { error: PaymentError }> {
  const p = await load(id);
  if (!p || p.user_id !== userId) return { error: "not_found" };
  const cfg = config();
  // Закрытую тоже перепроверяем: отказ мог смениться оплатой.
  if (!cfg || p.issued_at || p.status === "refunded" || recentlyChecked(p))
    return { payment: view(p) };
  try {
    return { payment: view(await refresh(cfg, p)) };
  } catch (e) {
    console.error(`[app-payments] ${id}: статус —`, (e as Error).message);
    return { payment: view(p) };
  }
}

/** Колбэк KEEPZ — только повод спросить статус самим. */
export async function paymentCallback(id: string): Promise<void> {
  const cfg = config();
  const p = cfg && (await load(id));
  if (!cfg || !p || recentlyChecked(p)) return;
  await refresh(cfg, p);
}

const g = globalThis as typeof globalThis & {
  __base40AppPayments?: { started: boolean; running: boolean };
};
const worker = (g.__base40AppPayments ??= { started: false, running: false });

/** Фоновый проход: открытые попытки и оплаченные, но не выданные. */
export function startAppPayments() {
  if (worker.started || !config() || process.env.PUSH_WORKER === "off") return;
  worker.started = true;
  setInterval(() => void runAppPayments(), MINUTE);
}

export async function runAppPayments(): Promise<void> {
  const cfg = config();
  if (!cfg || worker.running) return;
  worker.running = true;
  try {
    for (const p of await rpc<Payment[]>("app_payments_due", {})) {
      try {
        await refresh(cfg, p);
      } catch (e) {
        console.error(`[app-payments] ${p.id}:`, (e as Error).message);
      }
    }
  } catch (e) {
    console.error("[app-payments]", (e as Error).message);
  } finally {
    worker.running = false;
  }
}

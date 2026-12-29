/**
 * Оплата абонементов в приложении через KEEPZ
 * (db/migrations/2026-12-29_zzzzzzzzzzz_app_payments.sql): кому можно платить,
 * выдача абонемента ровно один раз и только по статусу от KEEPZ.
 *
 * База — как у db/packages.test.ts (TEST_SCHEMA_DATABASE_URL); сценарии
 * откатываются.
 */
import { SQL } from "bun";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";

const url = process.env.TEST_SCHEMA_DATABASE_URL;

class Rollback extends Error {}

describe.skipIf(!url)("оплата в приложении (база)", () => {
  let db: SQL;

  beforeAll(() => {
    db = new SQL(url!);
  });
  afterAll(async () => {
    await db.close();
  });

  type Seed = { studio: string; client: string; user: string; pack: string };

  async function scenario(fn: (tx: SQL, s: Seed) => Promise<void>) {
    try {
      await db.begin(async (raw) => {
        const tx = raw as unknown as SQL;
        const [{ id: studio }] = await tx`
          insert into studios (name, format) values ('Тест', 'packages') returning id`;
        const email = `anna-${studio}@example.com`;
        const [{ id: client }] = await tx`
          insert into clients (studio_id, first_name, last_name, email)
          values (${studio}, 'Анна', 'Тестова', ${email}) returning id`;
        const [{ id: user }] = await tx`
          insert into auth.users (id, email) values (gen_random_uuid(), ${email}) returning id`;
        await tx`update clients set user_id = ${user} where id = ${client}`;
        const [{ id: pack }] = await tx`
          insert into memberships (studio_id, name, kind, visits_count, duration_days, price, app_purchase)
          values (${studio}, 'Пакет 8', 'package', 8, 30, 160, true) returning id`;
        await fn(tx, { studio, client, user, pack });
        throw new Rollback();
      });
    } catch (e) {
      if (!(e instanceof Rollback)) throw e;
    }
  }

  const start = async (tx: SQL, s: Seed, membership = s.pack) =>
    (await tx`select app_payment_start(${s.user}, ${membership}) as r`)[0].r;
  const settle = async (tx: SQL, id: string, status: string) =>
    (await tx`select app_payment_settle(${id}, ${status}, '777') as r`)[0].r;
  const sell = (tx: SQL, s: Seed, membership = s.pack, kind = "new") => tx`
    insert into sales (studio_id, client_id, membership_id, total_amount, sold_at, sale_kind)
    values (${s.studio}, ${s.client}, ${membership}, 160, current_date, ${kind}) returning id`;
  const memberships = (tx: SQL, s: Seed) => tx`
    select status, visits_left, source, sale_id from client_memberships
     where client_id = ${s.client} order by created_at, status`;

  test("SUCCESS выдаёт абонемент один раз; до него — ничего", () =>
    scenario(async (tx, s) => {
      const { payment, stale } = await start(tx, s);
      expect(stale).toEqual([]);
      expect(payment).toMatchObject({ amount: 160, status: "open", client_id: s.client });
      for (const st of ["INITIAL", "PROCESSING"])
        expect(await settle(tx, payment.id, st)).toMatchObject({ status: "open", sale_id: null });
      expect((await memberships(tx, s)).length).toBe(0);

      const paid = await settle(tx, payment.id, "SUCCESS");
      expect(paid).toMatchObject({ status: "paid", transaction_id: "777", error: null });
      expect((await settle(tx, payment.id, "SUCCESS")).sale_id).toBe(paid.sale_id);
      const list = await memberships(tx, s);
      expect(list.length).toBe(1);
      expect(list[0]).toMatchObject({ status: "active", visits_left: 8, source: "mobile" });

      const [sale] = await tx`select * from sales where id = ${paid.sale_id}`;
      expect(sale).toMatchObject({
        sale_kind: "new",
        payment_method: "app",
        remaining_installments: 0,
        seller_id: null,
        studio_id: s.studio,
      });
      expect(Number(sale.total_amount)).toBe(160);
      const [row] = await tx`
        select payment_state, added_via from client_packages_list where id = ${paid.sale_id}`;
      expect(row).toMatchObject({ payment_state: "paid", added_via: "mobile" });

      // Удалённую продажу повторная проверка не выдаёт снова.
      await tx`delete from sales where id = ${paid.sale_id}`;
      await settle(tx, payment.id, "SUCCESS");
      expect((await memberships(tx, s)).length).toBe(0);
    }));

  test("без галочки, скрытую и чужому пользователю — нельзя", () =>
    scenario(async (tx, s) => {
      expect((await tx`select app_payment_start(gen_random_uuid(), ${s.pack}) as r`)[0].r).toEqual({
        error: "no_client",
      });
      await tx`update memberships set app_purchase = false where id = ${s.pack}`;
      expect(await start(tx, s)).toEqual({ error: "not_available" });
      await tx`update memberships set app_purchase = true, is_active = false where id = ${s.pack}`;
      expect(await start(tx, s)).toEqual({ error: "not_available" });
    }));

  test("с живым абонементом нельзя, после отхоженного — можно (продление в отчётах)", () =>
    scenario(async (tx, s) => {
      await sell(tx, s);
      expect(await start(tx, s)).toEqual({ error: "has_membership" });
      await tx`update client_memberships set visits_left = 0 where client_id = ${s.client}`;
      const { payment } = await start(tx, s);
      const paid = await settle(tx, payment.id, "SUCCESS");
      const [sale] = await tx`select sale_kind from sales where id = ${paid.sale_id}`;
      expect(sale.sale_kind).toBe("renewal");
      const live = (await memberships(tx, s)).filter(
        (m: { status: string }) => m.status === "active",
      );
      expect(live.length).toBe(1);
      expect(live[0].sale_id).toBe(paid.sale_id);
    }));

  test("пока платил, абонемент оформил администратор — оплаченный ждёт в очереди", () =>
    scenario(async (tx, s) => {
      const { payment } = await start(tx, s);
      await sell(tx, s);
      const paid = await settle(tx, payment.id, "SUCCESS");
      const list = await memberships(tx, s);
      expect(list.map((m: { status: string }) => m.status).sort()).toEqual(["active", "pending"]);
      expect(list.find((m: { status: string }) => m.status === "pending").sale_id).toBe(
        paid.sale_id,
      );
    }));

  test("вторая попытка отдаёт прежнюю на закрытие; поздний SUCCESS отменённой выдаётся", () =>
    scenario(async (tx, s) => {
      const first = (await start(tx, s)).payment.id;
      const second = await start(tx, s);
      expect(second.stale).toEqual([first]);
      expect(await settle(tx, first, "CANCELED")).toMatchObject({ status: "canceled" });
      expect(await settle(tx, first, "SUCCESS")).toMatchObject({ status: "paid" });
      expect((await memberships(tx, s)).length).toBe(1);
    }));

  test("не выдалось — «оплачен» с причиной, повтор выдаёт; новая оплата не начинается", () =>
    scenario(async (tx, s) => {
      const { payment } = await start(tx, s);
      await tx`update app_payments set membership_id = null where id = ${payment.id}`;
      const stuck = await settle(tx, payment.id, "SUCCESS");
      expect(stuck).toMatchObject({ status: "paid", issued_at: null });
      expect(stuck.error).toContain("удалены");
      expect(await start(tx, s)).toEqual({ error: "payment_pending" });
      await tx`update app_payments set created_at = now() - interval '1 hour', checked_at = null
                where id = ${payment.id}`;
      expect(
        (await tx`select id from app_payments_due(50)`).map((r: { id: string }) => r.id),
      ).toContain(payment.id);
      await tx`update app_payments set membership_id = ${s.pack} where id = ${payment.id}`;
      expect((await settle(tx, payment.id, "SUCCESS")).issued_at).not.toBeNull();
    }));

  test("отказ и возврат абонемент не выдают", () =>
    scenario(async (tx, s) => {
      const a = (await start(tx, s)).payment.id;
      expect(await settle(tx, a, "FAILED")).toMatchObject({ status: "failed" });
      const b = (await start(tx, s)).payment.id;
      expect(await settle(tx, b, "REFUNDED_BY_KEEPZ")).toMatchObject({ status: "refunded" });
      expect((await memberships(tx, s)).length).toBe(0);
    }));

  test("клиент не зовёт функции оплаты, не видит попыток и не вставляет продажу", () =>
    scenario(async (tx, s) => {
      const { payment } = await start(tx, s);
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: s.user, role: "authenticated" })}, true)`;
      await tx.unsafe("set local role authenticated");
      expect((await tx`select id from app_payments`).length).toBe(0);
      for (const q of [
        () => tx`select app_payment_settle(${payment.id}, 'SUCCESS', null)`,
        () => tx`select app_payment_start(${s.user}, ${s.pack})`,
        () => tx`update app_payments set status = 'paid'`,
        () => sell(tx, s),
      ]) {
        await tx`savepoint t`;
        let failed = false;
        try {
          await q();
        } catch {
          failed = true;
        }
        await tx`rollback to savepoint t`;
        expect(failed).toBe(true);
      }
    }));
});

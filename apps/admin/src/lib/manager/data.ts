import { queryOptions, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { overdueDebt, type ControlPayment } from "@/lib/dashboard-control";
import { loadClassEntries, loadSalesHistory, type SalesHistory } from "@/lib/dashboard-data";
import {
  entriesFrom,
  metricFact,
  metricOf,
  monthRange,
  shiftMonth,
  type BoardKey,
  type Fact,
  type ManagerGoal,
  type ManagerLogRow,
  type ManagerMonth,
  type ManagerTask,
  type MetricKey,
} from "@/lib/manager/logic";
import { BOARDS, BOARD_KEYS, firstNameOf } from "@/lib/manager/boards";
import { usePersonShort, type PersonShort } from "@/lib/people";
import { unwrap } from "@/lib/query";

/** Загрузка и правка разделов «Настя» и «Лиза» (правила — lib/manager/logic.ts). */

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export const managerMonthsQuery = (board: BoardKey) =>
  queryOptions({
    queryKey: ["manager_months", board],
    queryFn: async (): Promise<ManagerMonth[]> => {
      const rows = await unwrap<ManagerMonth[]>(
        supabase.from("manager_months").select("*").eq("board", board).order("month"),
      );
      return rows.map((r) => ({
        ...r,
        base_salary: Number(r.base_salary),
        closed_bonus: num(r.closed_bonus),
      }));
    },
    meta: { errorMessage: "Не удалось загрузить месяцы" },
  });

/** Цели от месяца `from` на `count` месяцев — для карточек и таблицы плана. */
export const managerGoalsQuery = (board: BoardKey, from: string, count: number) =>
  queryOptions({
    queryKey: ["manager_goals", board, from, count],
    queryFn: async (): Promise<ManagerGoal[]> => {
      const rows = await unwrap<ManagerGoal[]>(
        supabase
          .from("manager_goals")
          .select("*")
          .eq("board", board)
          .gte("month", from)
          .lt("month", shiftMonth(from, count))
          .order("month")
          .order("sort_order")
          .order("title"),
      );
      return rows.map((r) => ({
        ...r,
        target: Number(r.target),
        bonus: Number(r.bonus),
        input_value: num(r.input_value),
        manual_value: num(r.manual_value),
        prev_input: num(r.prev_input),
        prev_value: num(r.prev_value),
        closed_value: num(r.closed_value),
      }));
    },
    meta: { errorMessage: "Не удалось загрузить цели" },
  });

export const managerTasksQuery = (board: BoardKey, month: string) =>
  queryOptions({
    queryKey: ["manager_tasks", board, month],
    queryFn: async (): Promise<ManagerTask[]> => {
      const rows = await unwrap<ManagerTask[]>(
        supabase
          .from("manager_tasks")
          .select("*")
          .eq("board", board)
          .eq("month", month)
          .order("due_on", { nullsFirst: false })
          .order("sort_order")
          .order("title"),
      );
      return rows.map((r) => ({ ...r, bonus: Number(r.bonus) }));
    },
    meta: { errorMessage: "Не удалось загрузить задачи" },
  });

export const managerLogQuery = (board: BoardKey, month: string) =>
  queryOptions({
    queryKey: ["manager_log", board, month],
    queryFn: () =>
      unwrap<ManagerLogRow[]>(
        supabase
          .from("manager_log")
          .select("id, month, entity, title, action, changes, by_name, at")
          .eq("board", board)
          .eq("month", month)
          .order("id", { ascending: false })
          .limit(100),
      ),
    meta: { errorMessage: "Не удалось загрузить историю" },
  });

/** Невнесённые платежи рассрочки со сроком раньше `before`. */
async function loadOverdue(studioIds: string[], before: string) {
  let sum = 0;
  for (let lo = 0; ; lo += 1000) {
    const rows = await unwrap<{ payments: ControlPayment[] | null }[]>(
      supabase
        .from("client_packages_list")
        .select("id, payments")
        .in("studio_id", studioIds)
        .eq("payment_state", "overdue")
        .order("id")
        .range(lo, lo + 999),
    );
    for (const r of rows) sum += overdueDebt(r.payments, before).amount;
    if (rows.length < 1000) return sum;
  }
}

/**
 * Просрочка на последний день прошедшего месяца: срок до `next` (первого
 * числа следующего) и к этому дню не внесено — в том числе внесённое позже.
 */
async function loadOverdueAt(studioIds: string[], next: string) {
  let sum = 0;
  for (let lo = 0; ; lo += 1000) {
    const rows = await unwrap<{ amount: number | string }[]>(
      supabase
        .from("sale_installments")
        .select("id, amount, sales!inner(studio_id)")
        .in("sales.studio_id", studioIds)
        .eq("refunded", false)
        .lt("due_date", next)
        .or(`paid.eq.false,paid_at.gte.${next}`)
        .order("id")
        .range(lo, lo + 999),
    );
    for (const r of rows) sum += Number(r.amount);
    if (rows.length < 1000) return sum;
  }
}

/** Показатели, которым нужны продажи. */
const SALES_METRICS = new Set(["trial_to_sale", "renewal", "returned", "cash", "sold", "sold_new"]);
const NO_SALES: SalesHistory = { sales: [], otherSales: [], refunds: [] };

/** Что считать: цель (ключ), показатель, клуб и число, которого нет в портале. */
export type FactRequest = {
  id: string;
  metric: string | null;
  studio_id: string | null;
  input_value: number | null;
};

/**
 * Факты месяца: по клубу цели или по всем клубам сотрудника. Месяц, который
 * не начался, не грузим.
 */
export function useGoalFacts(
  month: string,
  requests: FactRequest[],
  clubIds: string[],
  today: string,
  enabled: boolean,
) {
  const qc = useQueryClient();
  const auto = requests.filter((g) => metricOf(g.metric));
  const scopes = [...new Set(auto.map((g) => g.studio_id ?? "all"))].sort();
  // Грузим только то, что нужно показателям: у старшего тренера — без кассы.
  const metrics = new Set(auto.map((g) => g.metric));
  const withSales = [...metrics].some((m) => m && SALES_METRICS.has(m));
  const withOverdue = metrics.has("overdue");
  const query = useQuery({
    queryKey: [
      "dashboard",
      clubIds.join(","),
      "manager-facts",
      month,
      scopes.join(","),
      withSales,
      withOverdue,
    ],
    queryFn: async () => {
      const { to } = monthRange(month);
      return Object.fromEntries(
        await Promise.all(
          scopes.map(async (scope) => {
            const ids = scope === "all" ? clubIds : [scope];
            const [history, entries, overdue] = await Promise.all([
              // Продажи за всё время одни на оба месяца — и общие с дашбордом.
              withSales
                ? qc.fetchQuery({
                    queryKey: ["dashboard", ids.join(","), "sales-history"],
                    queryFn: () => loadSalesHistory(ids),
                    staleTime: 60_000,
                  })
                : NO_SALES,
              loadClassEntries(ids, entriesFrom(month), to),
              !withOverdue
                ? 0
                : today <= to
                  ? loadOverdue(ids, today)
                  : loadOverdueAt(ids, shiftMonth(month, 1)),
            ]);
            return [scope, { ...history, entries, overdue }] as const;
          }),
        ),
      );
    },
    enabled: enabled && scopes.length > 0 && clubIds.length > 0 && today >= month,
    meta: { errorMessage: "Не удалось посчитать показатели" },
  });
  const facts = new Map<string, Fact>();
  if (query.data)
    for (const g of auto) {
      const input = query.data[g.studio_id ?? "all"];
      if (input)
        facts.set(g.id, metricFact(g.metric as MetricKey, input, g, month, today, Date.now()));
    }
  return { facts, isLoading: query.isLoading, isError: query.isError };
}

/** Сотрудники справочника — кому начислить премию. */
export const payeesQuery = queryOptions({
  queryKey: ["trainers", "manager-payees"],
  queryFn: () =>
    unwrap<{ id: string; full_name: string; deactivated_at: string | null }[]>(
      supabase.from("trainers").select("id, full_name, deactivated_at").order("full_name"),
    ),
  meta: { errorMessage: "Не удалось загрузить сотрудников" },
});

/** Пользователи портала — чей это раздел (RPC, только утверждающему). */
export const portalPeopleQuery = queryOptions({
  queryKey: ["manager_people"],
  queryFn: () =>
    unwrap<{ user_id: string; full_name: string; avatar_url: string | null }[]>(
      supabase.rpc("manager_people"),
    ),
  meta: { errorMessage: "Не удалось загрузить пользователей" },
});

const boardsQuery = queryOptions({
  queryKey: ["manager_boards"],
  queryFn: () =>
    unwrap<{ board: BoardKey; user_id: string | null }[]>(
      supabase.from("manager_boards").select("board, user_id"),
    ),
  staleTime: 10 * 60_000,
});

export type BoardPerson = {
  userId: string;
  name: string;
  avatar: string | null;
  /** Имя в меню и в заголовке страницы. */
  title: string;
};

/** Чьи разделы: сотрудник портала каждого; не выбран — записи нет. */
export function useBoardPeople(enabled = true): Record<string, BoardPerson | undefined> {
  const { data = [] } = useQuery({ ...boardsQuery, enabled });
  const idOf = (key: BoardKey) => data.find((b) => b.board === key)?.user_id ?? null;
  const people: Record<BoardKey, PersonShort | null | undefined> = {
    manager: usePersonShort(enabled ? idOf("manager") : null).data,
    coach: usePersonShort(enabled ? idOf("coach") : null).data,
  };
  return Object.fromEntries(
    BOARD_KEYS.flatMap((key) => {
      const p = people[key];
      if (!p) return [];
      const title = firstNameOf(p.full_name) ?? BOARDS[key].title;
      return [
        [
          key,
          { userId: p.user_id, name: p.full_name ?? title, avatar: p.avatar_url, title },
        ] as const,
      ];
    }),
  );
}

export const saveBoardPerson = (board: BoardKey, userId: string | null) =>
  touched(
    supabase.from("manager_boards").update({ user_id: userId }).eq("board", board).select("board"),
  );

export const invalidateManager = (qc: QueryClient) =>
  Promise.all(
    [
      "manager_months",
      "manager_goals",
      "manager_tasks",
      "manager_log",
      "manager_boards",
      "coach_visits",
      "coach_meetings",
    ].map((key) => qc.invalidateQueries({ queryKey: [key] })),
  );

// Запись -----------------------------------------------------------------------------

/** update / delete под RLS без доступа меняют ноль строк молча — проверяем. */
async function touched(query: PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const rows = await unwrap<unknown[]>(query);
  if (!rows.length) throw new Error("Строка не найдена: обновите страницу");
}

export type MonthPatch = Partial<
  Pick<
    ManagerMonth,
    | "status"
    | "base_salary"
    | "payee_id"
    | "preliminary"
    | "trial"
    | "note"
    | "min_visits"
    | "min_meetings"
  >
>;

export const createMonth = (board: BoardKey, month: string) =>
  unwrap(supabase.from("manager_months").insert({ board, month, preliminary: true }));
export const saveMonth = (board: BoardKey, month: string, patch: MonthPatch) =>
  touched(
    supabase
      .from("manager_months")
      .update(patch)
      .eq("board", board)
      .eq("month", month)
      .select("month"),
  );
export const deleteMonth = (board: BoardKey, month: string) =>
  touched(
    supabase.from("manager_months").delete().eq("board", board).eq("month", month).select("month"),
  );
export const copyMonth = (board: BoardKey, from: string, to: string) =>
  unwrap(supabase.rpc("manager_month_copy", { p_from: from, p_to: to, p_board: board }));
export const closeMonth = (board: BoardKey, month: string, facts: Record<string, number>) =>
  unwrap<number>(
    supabase.rpc("manager_month_close", { p_month: month, p_facts: facts, p_board: board }),
  );
export const reopenMonth = (board: BoardKey, month: string) =>
  unwrap(supabase.rpc("manager_month_reopen", { p_month: month, p_board: board }));

export type GoalPatch = Partial<
  Omit<ManagerGoal, "id" | "board" | "month" | "closed_value" | "closed_done">
>;
/** Раздел и месяц новой строки. */
export type Slot = { board: BoardKey; month: string };
export const saveGoal = (id: string | null, slot: Slot, patch: GoalPatch) =>
  id
    ? touched(supabase.from("manager_goals").update(patch).eq("id", id).select("id"))
    : unwrap(
        supabase.from("manager_goals").insert({ ...patch, board: slot.board, month: slot.month }),
      );
export const deleteGoal = (id: string) =>
  touched(supabase.from("manager_goals").delete().eq("id", id).select("id"));
export const orderGoals = (ids: string[]) =>
  Promise.all(
    ids.map((id, i) =>
      touched(
        supabase
          .from("manager_goals")
          .update({ sort_order: i + 1 })
          .eq("id", id)
          .select("id"),
      ),
    ),
  );

export type TaskPatch = Partial<Omit<ManagerTask, "id" | "board" | "month" | "done_at">>;
export const saveTask = (id: string | null, slot: Slot, patch: TaskPatch) =>
  id
    ? touched(supabase.from("manager_tasks").update(patch).eq("id", id).select("id"))
    : unwrap(
        supabase.from("manager_tasks").insert({ ...patch, board: slot.board, month: slot.month }),
      );
export const deleteTask = (id: string) =>
  touched(supabase.from("manager_tasks").delete().eq("id", id).select("id"));

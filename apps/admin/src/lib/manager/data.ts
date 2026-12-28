import { queryOptions, useQuery, type QueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { overdueDebt, type ControlPayment } from "@/lib/dashboard-control";
import { loadClassEntries, loadSalesHistory } from "@/lib/dashboard-data";
import {
  metricFact,
  metricOf,
  monthRange,
  shiftMonth,
  type Fact,
  type ManagerGoal,
  type ManagerLogRow,
  type ManagerMonth,
  type ManagerTask,
  type MetricKey,
} from "@/lib/manager/logic";
import { unwrap } from "@/lib/query";

/** Загрузка и правка «Руководителя клуба» (правила — lib/manager/logic.ts). */

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export const managerMonthsQuery = queryOptions({
  queryKey: ["manager_months"],
  queryFn: async (): Promise<ManagerMonth[]> => {
    const rows = await unwrap<ManagerMonth[]>(
      supabase.from("manager_months").select("*").order("month"),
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
export const managerGoalsQuery = (from: string, count: number) =>
  queryOptions({
    queryKey: ["manager_goals", from, count],
    queryFn: async (): Promise<ManagerGoal[]> => {
      const rows = await unwrap<ManagerGoal[]>(
        supabase
          .from("manager_goals")
          .select("*")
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
        closed_value: num(r.closed_value),
      }));
    },
    meta: { errorMessage: "Не удалось загрузить цели" },
  });

export const managerTasksQuery = (month: string) =>
  queryOptions({
    queryKey: ["manager_tasks", month],
    queryFn: async (): Promise<ManagerTask[]> => {
      const rows = await unwrap<ManagerTask[]>(
        supabase
          .from("manager_tasks")
          .select("*")
          .eq("month", month)
          .order("due_on", { nullsFirst: false })
          .order("sort_order")
          .order("title"),
      );
      return rows.map((r) => ({ ...r, bonus: Number(r.bonus) }));
    },
    meta: { errorMessage: "Не удалось загрузить задачи" },
  });

export const managerLogQuery = (month: string) =>
  queryOptions({
    queryKey: ["manager_log", month],
    queryFn: () =>
      unwrap<ManagerLogRow[]>(
        supabase
          .from("manager_log")
          .select("id, month, entity, title, action, changes, by_name, at")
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
 * Факты целей месяца: по клубу цели или по всем клубам сотрудника. До начала
 * месяца и у закрытого ничего не грузим.
 */
export function useGoalFacts(
  month: string,
  goals: ManagerGoal[] | undefined,
  clubIds: string[],
  today: string,
  enabled: boolean,
) {
  const auto = (goals ?? []).filter((g) => metricOf(g.metric));
  const scopes = [...new Set(auto.map((g) => g.studio_id ?? "all"))].sort();
  const query = useQuery({
    queryKey: ["dashboard", clubIds.join(","), "manager-facts", month, scopes.join(",")],
    queryFn: async () => {
      const { from, to } = monthRange(month);
      const before = today <= to ? today : shiftMonth(month, 1);
      return Object.fromEntries(
        await Promise.all(
          scopes.map(async (scope) => {
            const ids = scope === "all" ? clubIds : [scope];
            const [history, entries, overdue] = await Promise.all([
              loadSalesHistory(ids),
              loadClassEntries(ids, from, to),
              loadOverdue(ids, before),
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

export const managerPeopleQuery = queryOptions({
  queryKey: ["trainers", "manager-people"],
  queryFn: () =>
    unwrap<{ id: string; full_name: string }[]>(
      supabase.from("trainers").select("id, full_name").order("full_name"),
    ),
  meta: { errorMessage: "Не удалось загрузить сотрудников" },
});

export const invalidateManager = (qc: QueryClient) =>
  Promise.all(
    ["manager_months", "manager_goals", "manager_tasks", "manager_log"].map((key) =>
      qc.invalidateQueries({ queryKey: [key] }),
    ),
  );

// Запись -----------------------------------------------------------------------------

/** update / delete под RLS без доступа меняют ноль строк молча — проверяем. */
async function touched(query: PromiseLike<{ data: unknown; error: { message: string } | null }>) {
  const rows = await unwrap<unknown[]>(query);
  if (!rows.length) throw new Error("Строка не найдена: обновите страницу");
}

export type MonthPatch = Partial<
  Pick<ManagerMonth, "status" | "base_salary" | "payee_id" | "preliminary" | "trial" | "note">
>;

export const createMonth = (month: string) =>
  unwrap(supabase.from("manager_months").insert({ month, preliminary: true }));
export const saveMonth = (month: string, patch: MonthPatch) =>
  touched(supabase.from("manager_months").update(patch).eq("month", month).select("month"));
export const deleteMonth = (month: string) =>
  touched(supabase.from("manager_months").delete().eq("month", month).select("month"));
export const copyMonth = (from: string, to: string) =>
  unwrap(supabase.rpc("manager_month_copy", { p_from: from, p_to: to }));
export const closeMonth = (month: string, facts: Record<string, number>) =>
  unwrap<number>(supabase.rpc("manager_month_close", { p_month: month, p_facts: facts }));
export const reopenMonth = (month: string) =>
  unwrap(supabase.rpc("manager_month_reopen", { p_month: month }));

export type GoalPatch = Partial<Omit<ManagerGoal, "id" | "month" | "closed_value" | "closed_done">>;
export const saveGoal = (id: string | null, month: string, patch: GoalPatch) =>
  id
    ? touched(supabase.from("manager_goals").update(patch).eq("id", id).select("id"))
    : unwrap(supabase.from("manager_goals").insert({ ...patch, month }));
export const deleteGoal = (id: string) =>
  touched(supabase.from("manager_goals").delete().eq("id", id).select("id"));
export const orderGoals = (ids: string[]) =>
  Promise.all(ids.map((id, i) => saveGoal(id, "", { sort_order: i + 1 })));

export type TaskPatch = Partial<Omit<ManagerTask, "id" | "month" | "done_at">>;
export const saveTask = (id: string | null, month: string, patch: TaskPatch) =>
  id
    ? touched(supabase.from("manager_tasks").update(patch).eq("id", id).select("id"))
    : unwrap(supabase.from("manager_tasks").insert({ ...patch, month }));
export const deleteTask = (id: string) =>
  touched(supabase.from("manager_tasks").delete().eq("id", id).select("id"));

import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/query";

/**
 * «Администратор» в продажах (абонементы и прочие продажи, оба формата):
 * кто из администраторов студии продал — выбирается каждый раз из
 * справочника «Сотрудники» (роль «Администратор», отмечена эта студия), а не
 * подставляется вошедший в админку. Так продажу можно внести за коллегу, а
 * зарплата не зависит от учётных записей. Пишется sales.seller_id /
 * other_sales.seller_id + снимок имени admin_name; admin_id — по-прежнему тот,
 * кто внёс (db/migrations/2026-10-11_zzzz_sales_seller.sql).
 */

export const SELLER_TIP =
  "Кто из администраторов клуба продал — продажа идёт в его зарплату. Список — сотрудники с ролью «Администратор» в «Сотрудниках».";

export type StudioStaffRow = {
  id: string;
  full_name: string;
  role: string;
  /** Фото из справочника — аватарка в выпадающих списках (StaffOption). */
  photo_url: string | null;
};

/** «Без тренера» в списке тренеров (Radix Select не принимает пустое значение). */
export const NO_TRAINER = "none";

/** Тренер продажи: sales.trainer_id и снимок имени trainer_name. */
export type SaleTrainer = { trainer_id: string | null; trainer_name: string | null };

/**
 * Что выбрано в списке для сохранённой продажи. Имя без id — тренера удалили
 * из «Сотрудников»: значения в списке нет ("" — показывается имя-снимок),
 * чтобы «Без тренера» было отличимым выбором.
 */
export function saleTrainerValue(s: SaleTrainer): string {
  return s.trainer_id ?? (s.trainer_name ? "" : NO_TRAINER);
}

/**
 * Поменять тренера продажи. Бонус в «Зарплатах» и «Выплатах» приложения
 * база считает по sales.trainer_id на лету (payroll_sale_payment_rows) —
 * пересчитываются все платежи, и прошлые. Пишет только сотрудник клуба
 * продажи (RLS «sales studio rw», sales_network_update_guard). Возвращает
 * текст ошибки или null.
 */
export async function saveSaleTrainer(
  saleId: string,
  trainer: { id: string; full_name: string } | null,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("sales")
    .update({ trainer_id: trainer?.id ?? null, trainer_name: trainer?.full_name ?? null })
    .eq("id", saleId)
    .select("id");
  if (error) return "Не удалось поменять тренера: " + error.message;
  if (!data?.length) return "Поменять тренера может только сотрудник клуба продажи";
  return null;
}

/** Те же колонки и ключ, что у «Расписания» и поля «Тренер», — общий кэш. */
export const STUDIO_STAFF_COLS = "id, full_name, role, photo_url, trainer_studios!inner(studio_id)";

/** Работающие сотрудники студии из справочника — для выбора (без неактивных). */
export function useStudioStaff(studioId: string | null) {
  return useQuery({
    queryKey: ["trainers", studioId, STUDIO_STAFF_COLS],
    queryFn: () =>
      unwrap<StudioStaffRow[]>(
        supabase
          .from("trainers")
          .select(STUDIO_STAFF_COLS)
          .eq("trainer_studios.studio_id", studioId!)
          .is("deactivated_at", null)
          .order("full_name"),
      ),
    enabled: !!studioId,
    meta: { errorMessage: "Не удалось загрузить сотрудников клуба" },
  });
}

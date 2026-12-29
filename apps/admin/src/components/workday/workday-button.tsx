import { lazy, Suspense, useState } from "react";
import { ClipboardList } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkdayGroups, useWorkdayStudio } from "@/lib/workday/data";
import { cn } from "@/lib/utils";

// Панель с пунктами — отдельным чанком: в шапке нужна только
// кнопка с отметкой «просрочено». Наведение грузит заранее.
const loadPanel = () => import("@/components/workday/workday-panel");
const WorkdayPanel = lazy(() => loadPanel().then((m) => ({ default: m.WorkdayPanel })));

/**
 * «Рабочий день» — порядок дня администратора клуба с отметками. В шапке всех
 * разделов (решение владельца 2026-12-28; раньше в базе знаний, «Академии»,
 * «Аналитике» и CRM не было), на телефоне — «Чек-лист» в меню под профилем
 * (`menu`; решение владельца 2026-12-29, была круглая кнопка нижней панели). Есть просроченный пункт — кнопка красная с «!»; до срока
 * осталось меньше 15 минут — оранжевая. Пока раздел не открыли сотрудникам
 * клуба, видна только суперадминистратору (useWorkdayAccess).
 */
export function WorkdayButton({
  compact = false,
  menu = false,
  onOpen,
}: {
  /** Только иконка — в тесной шапке базы знаний. */
  compact?: boolean;
  /** «Чек-лист» в тёмном меню телефона (MobileSectionsMenu). */
  menu?: boolean;
  /** Окно открывают: меню телефона закрывается под ним. */
  onOpen?: () => void;
}) {
  const { studio } = useWorkdayStudio();
  const { summary } = useWorkdayGroups(studio?.id ?? null);
  const [open, setOpen] = useState(false);
  if (!studio) return null;

  const label =
    summary.overdue > 0
      ? `Рабочий день, просрочено пунктов: ${summary.overdue}`
      : summary.soon > 0
        ? `Рабочий день, скоро истекает срок у пунктов: ${summary.soon}`
        : "Рабочий день";
  const tone =
    summary.overdue > 0
      ? "border-destructive text-destructive shadow-[0_0_12px_2px_color-mix(in_oklab,var(--destructive)_40%,transparent)] hover:bg-destructive/10 hover:text-destructive"
      : summary.soon > 0
        ? "border-orange-500 text-orange-700 shadow-[0_0_12px_2px_color-mix(in_oklab,var(--color-orange-500)_35%,transparent)] hover:bg-orange-500/10 hover:text-orange-700"
        : null;
  const common = {
    "aria-label": label,
    title: label,
    "aria-haspopup": "dialog" as const,
    onClick: () => {
      setOpen(true);
      onOpen?.();
    },
    onPointerEnter: () => void loadPanel(),
    onFocus: () => void loadPanel(),
  };
  const mark = summary.overdue > 0 && (
    <span
      aria-hidden
      className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-destructive text-xs leading-none font-bold text-white"
    >
      !
    </span>
  );
  return (
    <>
      {menu ? (
        <button
          type="button"
          className={cn(
            "relative inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-md border px-3 text-sm font-medium text-white outline-none select-none focus-visible:ring-2 focus-visible:ring-white/40 [-webkit-tap-highlight-color:transparent]",
            // Меню тёмное: контур со свечением там не читается — заливка.
            summary.overdue > 0
              ? "border-transparent bg-destructive"
              : summary.soon > 0
                ? "border-transparent bg-orange-700"
                : "border-white/15 bg-white/5 active:bg-white/10",
          )}
          {...common}
          aria-label={label.replace("Рабочий день", "Чек-лист рабочего дня")}
        >
          <ClipboardList className="size-5" />
          Чек-лист
          {summary.overdue > 0 && (
            <span aria-hidden className="tabular-nums">
              {summary.overdue}
            </span>
          )}
        </button>
      ) : (
        <Button
          variant="outline"
          className={cn(
            // До md кнопка — в меню телефона.
            "relative shrink-0 max-md:hidden",
            compact ? "w-10 px-0" : "lg:max-xl:w-10 lg:max-xl:px-0",
            tone,
          )}
          {...common}
        >
          <ClipboardList />
          {/* С lg до xl в шапке тесно — только иконка (подпись — в title). */}
          {!compact && <span className="lg:max-xl:hidden">Рабочий день</span>}
          {mark}
        </Button>
      )}
      {/* Окно по центру (решение владельца 2026-11-03, было — шторка справа);
          на телефоне, как все окна, — шторка снизу. */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:h-[85vh] sm:max-w-2xl">
          <Suspense
            fallback={
              <div className="space-y-3 p-6">
                <DialogTitle>Рабочий день</DialogTitle>
                {Array.from({ length: 6 }, (_, i) => (
                  <Skeleton key={i} className="h-10" />
                ))}
              </div>
            }
          >
            {open && <WorkdayPanel studio={studio} onClose={() => setOpen(false)} />}
          </Suspense>
        </DialogContent>
      </Dialog>
    </>
  );
}

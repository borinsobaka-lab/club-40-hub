import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";

import { useConfirm } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useAudioAction } from "@/lib/audio/data";
import { shiftActions, type Recording } from "@/lib/audio/logic";
import { formatDate } from "@/lib/format";

/**
 * Обслуживание смены — тому, кто управляет разделом: разбор тратит деньги,
 * удаление необратимо. Сам разбор не запускается — платить за пустые дни и
 * проверки оборудования незачем.
 */
export function ShiftActions({
  shift,
  full,
  onDeleted,
  children,
}: {
  shift: Recording;
  /** Показать «Распознать заново» (в разборе смены). */
  full?: boolean;
  onDeleted?: () => void;
  children?: ReactNode;
}) {
  const { run, busy } = useAudioAction();
  const { confirm, confirmDialog } = useConfirm();
  const can = shiftActions(shift);
  const args = { p_id: shift.id };
  const label = `${formatDate(shift.date)}, ${shift.trainer_name || "сотрудник не указан"}`;

  const finish = async () => {
    const ok = await confirm({
      title: "Завершить запись?",
      description:
        "Для смены, которую приложение не закрыло само: ноутбук выключили или программа остановилась. Разбирать можно будет то, что успело загрузиться.",
      confirmLabel: "Завершить",
    });
    if (ok) await run("audio_finish", args, "Запись завершена — смена ждёт разбора");
  };
  const recognize = async () => {
    const ok = await confirm({
      title: "Распознать речь заново?",
      description:
        "Нужно, только если расшифровка получилась плохой: распознавание оплачивается ещё раз. Прежний разбор сохранится, пока не готов новый.",
      confirmLabel: "Распознать",
    });
    if (ok) await run("audio_process", { ...args, p_full: true }, "Смена в очереди");
  };
  const remove = async () => {
    const ok = await confirm({
      title: "Удалить смену?",
      description: `${label}: звук, расшифровка, разбор и договорённости будут стёрты без возможности восстановить.`,
      confirmLabel: "Удалить",
    });
    if (ok && (await run("audio_delete", args, "Смена удалена"))) onDeleted?.();
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {children}
      {can.finish && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void finish()}>
          Завершить запись
        </Button>
      )}
      {can.process && (
        <Button
          size="sm"
          disabled={busy}
          onClick={() => void run("audio_process", args, "Смена в очереди на разбор")}
        >
          {busy && <Loader2 className="animate-spin" />}
          Разобрать
        </Button>
      )}
      {can.rerun && (
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          title={
            shift.stale
              ? "Разбор остановился — поставить его в очередь заново"
              : "Оценить ту же расшифровку заново — например, после правки метрик. Распознавание второй раз не оплачивается."
          }
          onClick={() => void run("audio_process", args, "Смена в очереди на разбор")}
        >
          {shift.stale || shift.status === "error" ? "Запустить заново" : "Пересчитать"}
        </Button>
      )}
      {full && (shift.status === "done" || shift.status === "error") && (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void recognize()}>
          Распознать заново
        </Button>
      )}
      {can.remove && (
        <Button
          size="sm"
          variant="ghost"
          className="text-destructive"
          disabled={busy}
          onClick={() => void remove()}
        >
          Удалить
        </Button>
      )}
      {confirmDialog}
    </div>
  );
}

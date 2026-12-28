import { useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogForm,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CheckboxOption, FormField, InfoNote } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { useMassageAction } from "@/lib/massage/data";
import {
  dayLabel,
  masterName,
  outsideHours,
  rangesError,
  weekDays,
  weekStart,
  type MassageBooking,
  type MassageDay,
  type MassageSpecialist,
  type TimeRange,
} from "@/lib/massage/logic";

function RangeList({
  label,
  value,
  onChange,
  add,
  empty,
}: {
  label: string;
  value: TimeRange[];
  onChange: (v: TimeRange[]) => void;
  add: string;
  empty: string;
}) {
  const set = (i: number, p: Partial<TimeRange>) =>
    onChange(value.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <FormField label={label} htmlFor={null}>
      <div className="space-y-2">
        {value.length === 0 && <p className="text-sm text-muted-foreground">{empty}</p>}
        {value.map((r, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input
              type="time"
              step={300}
              aria-label={`${label}: начало`}
              className="w-32"
              value={r.start}
              onChange={(e) => set(i, { start: e.target.value })}
            />
            –
            <Input
              type="time"
              step={300}
              aria-label={`${label}: конец`}
              className="w-32"
              value={r.end}
              onChange={(e) => set(i, { end: e.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Убрать"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <X />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...value, { start: "", end: "" }])}
        >
          <Plus />
          {add}
        </Button>
      </div>
    </FormField>
  );
}

/**
 * Часы работы массажиста: открывается с дня, те же часы можно поставить на
 * другие дни недели разом. Без часов — выходной.
 */
export function HoursDialog({
  target,
  days,
  bookings,
  onClose,
}: {
  target: { master: MassageSpecialist; date: string } | null;
  days: MassageDay[];
  bookings: MassageBooking[];
  onClose: () => void;
}) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        {target && (
          <HoursForm
            key={target.master.id + target.date}
            master={target.master}
            date={target.date}
            days={days}
            bookings={bookings}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function HoursForm({
  master,
  date,
  days,
  bookings,
  onClose,
}: {
  master: MassageSpecialist;
  date: string;
  days: MassageDay[];
  bookings: MassageBooking[];
  onClose: () => void;
}) {
  const { run, busy } = useMassageAction();
  const current = days.find((d) => d.specialist_id === master.id && d.date === date);
  const [windows, setWindows] = useState<TimeRange[]>(
    current?.windows ?? [{ start: "10:00", end: "20:00" }],
  );
  const [breaks, setBreaks] = useState<TimeRange[]>(current?.breaks ?? []);
  const [dates, setDates] = useState<string[]>([date]);

  const out = dates.flatMap((d) =>
    outsideHours(
      windows,
      bookings.filter(
        (b) => b.specialist_id === master.id && b.date === d && b.status === "confirmed",
      ),
    ),
  );

  const save = async () => {
    const error = rangesError(windows, windows.length ? breaks : []);
    if (error) return toast.error(error);
    const r = await run(
      "massage_days_save",
      { p_days: dates.map((d) => ({ specialist_id: master.id, date: d, windows, breaks })) },
      windows.length ? "Часы работы сохранены" : "Выходной сохранён",
    );
    if (r) onClose();
  };

  return (
    <DialogForm onSubmit={() => void save()}>
      <DialogHeader>
        <DialogTitle>{masterName(master)}</DialogTitle>
        <DialogDescription>
          Часы работы на {dayLabel(date)}: в них клиенты видят свободное время на сайте записи.
        </DialogDescription>
      </DialogHeader>
      <DialogBody className="space-y-4">
        <RangeList
          label="Часы работы"
          value={windows}
          onChange={setWindows}
          add="Добавить часы"
          empty="Выходной"
        />
        {windows.length > 0 && (
          <RangeList
            label="Перерывы"
            value={breaks}
            onChange={setBreaks}
            add="Добавить перерыв"
            empty="Без перерывов"
          />
        )}
        <FormField label="Поставить на дни" htmlFor={null}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {weekDays(weekStart(date)).map((d) => (
              <CheckboxOption
                key={d}
                checked={dates.includes(d)}
                onCheckedChange={(on) =>
                  setDates((v) => (on ? [...v, d] : v.filter((x) => x !== d)))
                }
              >
                {dayLabel(d)}
              </CheckboxOption>
            ))}
          </div>
        </FormField>
        {out.length > 0 && (
          <InfoNote variant="warning">
            Вне этих часов уже есть записи:{" "}
            {out.map((b) => `${dayLabel(b.date)} ${b.start_time}`).join(", ")}. Они не отменятся —
            перенесите или отмените их сами.
          </InfoNote>
        )}
      </DialogBody>
      <DialogFooter>
        {windows.length > 0 && (
          <Button
            type="button"
            variant="outline"
            className="sm:mr-auto"
            onClick={() => {
              setWindows([]);
              setBreaks([]);
            }}
          >
            Сделать выходным
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button type="submit" disabled={busy || dates.length === 0}>
          {busy && <Loader2 className="animate-spin" />}
          Сохранить
        </Button>
      </DialogFooter>
    </DialogForm>
  );
}

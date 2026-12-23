import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NO_TRAINER, type SaleTrainer, type StudioStaffRow } from "@/lib/studio-staff";
import { StaffOption } from "@/components/employee-photo";

/**
 * Тренер при продаже абонемента (sales.trainer_id) — в форме продажи и в
 * правке проданного. `current` — тренер, записанный сейчас: он остаётся в
 * списке, даже если больше не работает в клубе продажи.
 */
export function TrainerSelect({
  trainers,
  loading = false,
  value,
  onChange,
  current,
}: {
  trainers: StudioStaffRow[];
  loading?: boolean;
  value: string;
  onChange: (id: string) => void;
  current?: SaleTrainer;
}) {
  const former =
    !loading && current?.trainer_id && !trainers.some((t) => t.id === current.trainer_id)
      ? { id: current.trainer_id, name: current.trainer_name ?? "—" }
      : null;
  return (
    <Select value={value} onValueChange={onChange} disabled={loading}>
      <SelectTrigger>
        <SelectValue placeholder={loading ? "Загрузка…" : (current?.trainer_name ?? undefined)} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_TRAINER}>Без тренера</SelectItem>
        {former && (
          <SelectItem value={former.id} textValue={former.name}>
            <StaffOption name={former.name} photo={null} />
          </SelectItem>
        )}
        {trainers.map((t) => (
          <SelectItem key={t.id} value={t.id} textValue={t.full_name}>
            <StaffOption name={t.full_name} photo={t.photo_url} />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { AdminShell } from "@/components/admin-shell";
import { AudioCard } from "@/components/audio/parts";
import { StaffOption } from "@/components/employee-photo";
import { AudioSettingsPageSkeleton } from "@/components/page-skeletons";
import { CardSkeleton } from "@/components/skeletons";
import { InfoNote, SwitchRow } from "@/components/ui/form-field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { StatusChip } from "@/components/ui/status-chip";
import {
  audioDirectoryQuery,
  audioPeopleQuery,
  audioStatusQuery,
  useAudioAction,
} from "@/lib/audio/data";
import type { AudioDirectory } from "@/lib/audio/logic";
import { formatDateTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/audio/settings")({
  head: () => ({ meta: [{ title: "Настройки — Аудиоаналитика — Base40 Admin" }] }),
  pendingComponent: AudioSettingsPageSkeleton,
  component: AudioSettingsPage,
});

function AudioSettingsPage() {
  return (
    <AdminShell title="Настройки аудиоаналитики">
      <div className="max-w-3xl space-y-4">
        <Service />
        <Studios />
        <People />
      </div>
    </AdminShell>
  );
}

function Service() {
  const { data: s, isLoading } = useQuery({ ...audioStatusQuery, refetchInterval: 60_000 });
  if (isLoading || !s) return <CardSkeleton rows={1} />;
  return (
    <AudioCard
      title="Сервис обработки"
      aside={
        <StatusChip tone={s.service_online ? "positive" : "warning"}>
          {s.service_online ? "На связи" : s.service_seen_at ? "Не отвечает" : "Не подключён"}
        </StatusChip>
      }
    >
      <p className="text-sm text-muted-foreground">
        Принимает записи с ресепшенов, распознаёт речь и разбирает разговоры.
        {s.service_seen_at && ` Последний раз на связи: ${formatDateTime(s.service_seen_at)}.`}
      </p>
      {s.service_problems.length > 0 && (
        <InfoNote variant="warning">
          <ul className="list-disc space-y-1 pl-4">
            {s.service_problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </InfoNote>
      )}
    </AudioCard>
  );
}

function Studios() {
  const { data, isLoading } = useQuery(audioDirectoryQuery);
  const { run, busy } = useAudioAction();
  if (isLoading || !data) return <CardSkeleton rows={2} />;
  return (
    <AudioCard title="Клубы в приложении записи">
      <p className="text-sm text-muted-foreground">
        Какие клубы можно выбрать на ресепшене. Адрес помогает не перепутать — он берётся из
        «Клубов».
      </p>
      <div className="space-y-2">
        {data.studios.map((s) => (
          <SwitchRow
            key={s.id}
            title={s.name}
            hint={s.address || "Адрес не указан"}
            checked={!s.hidden}
            disabled={busy}
            onCheckedChange={(show) =>
              void run("audio_studio_show", { p_studio: s.id, p_show: show })
            }
          />
        ))}
      </div>
    </AudioCard>
  );
}

const AUTO = "auto";

/** Сотрудник, найденный по связи в приложении клуба. */
function AutoOption({ trainer }: { trainer?: AudioDirectory["trainers"][number] }) {
  if (!trainer) return "Автоматически: найден";
  return (
    <StaffOption name={trainer.name} photo={trainer.photo_url}>
      Автоматически: {trainer.name}
    </StaffOption>
  );
}

function People() {
  const { data = [], isLoading } = useQuery(audioPeopleQuery);
  const { data: dir } = useQuery(audioDirectoryQuery);
  const { run, busy } = useAudioAction();
  if (isLoading) return <CardSkeleton rows={2} />;
  return (
    <AudioCard title="Кто видит только свои смены">
      <p className="text-sm text-muted-foreground">
        Чтобы человек увидел свои смены, свяжите его с сотрудником, которого выбирают в приложении
        записи. Подразделы открываются ролью в{" "}
        <Link to="/access" className="text-link underline-offset-2 hover:underline">
          «Пользователях и ролях»
        </Link>
        .
      </p>
      {data.length === 0 ? (
        <InfoNote variant="empty">Таких пользователей пока нет</InfoNote>
      ) : (
        <ul className="divide-y rounded-md border">
          {data.map((p) => (
            <li
              key={p.user_id}
              className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
            >
              <span className="flex min-w-0 flex-wrap items-center gap-2 font-medium">
                <StaffOption name={p.name} avatar={p.avatar_url} />
                {!p.trainer_id && <StatusChip tone="warning">Не связан</StatusChip>}
              </span>
              <Select
                value={p.auto ? AUTO : (p.trainer_id ?? AUTO)}
                disabled={busy}
                onValueChange={(v) =>
                  void run("audio_people_set", {
                    p_user: p.user_id,
                    p_trainer: v === AUTO ? null : v,
                  })
                }
              >
                <SelectTrigger className="w-64" aria-label={`Сотрудник: ${p.name}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO}>
                    {p.auto && p.trainer_id ? (
                      <AutoOption trainer={dir?.trainers.find((t) => t.id === p.trainer_id)} />
                    ) : (
                      "Автоматически"
                    )}
                  </SelectItem>
                  {dir?.trainers.map((t) => (
                    <SelectItem key={t.id} value={t.id} textValue={t.name}>
                      <StaffOption name={t.name} photo={t.photo_url} />
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </li>
          ))}
        </ul>
      )}
    </AudioCard>
  );
}

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Play, ThumbsDown, ThumbsUp } from "lucide-react";

import { ScoreBar, ScoreChip } from "@/components/audio/parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { StatusChip } from "@/components/ui/status-chip";
import { audioTurnsQuery, useAudioAction } from "@/lib/audio/data";
import {
  clockAt,
  DIALOG_TYPE,
  formatStamp,
  splitCues,
  type Dialog,
  type Evaluation,
  type Vote,
} from "@/lib/audio/logic";
import { cn } from "@/lib/utils";

type OnPlay = (seconds: number) => void;

/** Кнопка «слушать с этого места»; без звука — просто время. */
export function Cue({
  seconds,
  label,
  onPlay,
}: {
  seconds: number;
  label?: string;
  onPlay?: OnPlay;
}) {
  const text = label ?? formatStamp(seconds);
  if (!onPlay) return <span className="text-xs text-muted-foreground tabular-nums">{text}</span>;
  return (
    <button
      type="button"
      title="Слушать с этого места"
      className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-muted px-2 py-0.5 align-baseline text-xs font-medium tabular-nums hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      onClick={() => onPlay(seconds)}
    >
      <Play className="size-2.5 fill-current" />
      {text}
    </button>
  );
}

function WithCues({ text, onPlay }: { text: string; onPlay?: OnPlay }) {
  return splitCues(text).map((part, i) =>
    typeof part === "string" ? (
      part
    ) : (
      <Cue key={i} seconds={part.seconds} label={part.stamp} onPlay={onPlay} />
    ),
  );
}

/** Разговор смены: тип, время, оценки; в раскрытом — разбор и расшифровка. */
export function DialogCard({
  dialog,
  startedAt,
  votes,
  onPlay,
}: {
  dialog: Dialog;
  startedAt: string;
  votes: Vote[];
  onPlay?: OnPlay;
}) {
  const [open, setOpen] = useState(false);
  const applied = dialog.evaluations.filter((e) => e.applicable);
  const type = DIALOG_TYPE[dialog.type];
  return (
    <li className="space-y-2 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip tone={type.tone}>{type.label}</StatusChip>
        <Cue
          seconds={dialog.start_s}
          label={`${formatStamp(dialog.start_s)}–${formatStamp(dialog.end_s)}`}
          onPlay={onPlay}
        />
        <span className="text-xs text-muted-foreground" title="Время на часах клуба">
          в {clockAt(startedAt, dialog.start_s)}
        </span>
        {applied.map(
          (e) =>
            e.score !== null && (
              <ScoreChip
                key={e.metric_id}
                name={e.metric_name}
                score={e.score}
                scale={e.scale_max}
              />
            ),
        )}
        {votes.some((v) => !v.agree) && <StatusChip tone="warning">Есть несогласие</StatusChip>}
      </div>
      {dialog.brief && <p className="text-sm">{dialog.brief}</p>}
      <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Свернуть разбор" : "Смотреть разбор"}
      </Button>
      {open && (
        <div className="space-y-3 pt-1">
          {applied.map((e) => (
            <EvaluationBlock
              key={e.metric_id}
              dialogId={dialog.id}
              ev={e}
              votes={votes.filter((v) => v.metric_id === e.metric_id)}
              onPlay={onPlay}
            />
          ))}
          {applied.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {dialog.evaluations.length > 0
                ? "Ни одна метрика к этому разговору не подошла."
                : dialog.type === "service"
                  ? "Сервисные разговоры по метрикам не оцениваются."
                  : "Разговор не оценивался: в нём слишком мало реплик."}
            </p>
          )}
          <Turns dialogId={dialog.id} onPlay={onPlay} />
        </div>
      )}
    </li>
  );
}

function EvaluationBlock({
  dialogId,
  ev,
  votes,
  onPlay,
}: {
  dialogId: string;
  ev: Evaluation;
  votes: Vote[];
  onPlay?: OnPlay;
}) {
  return (
    <section className="space-y-2 rounded-md border p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">{ev.metric_name}</h4>
        {ev.score !== null && <ScoreBar score={ev.score} scale={ev.scale_max} />}
      </div>
      {ev.comment && (
        <p>
          <WithCues text={ev.comment} onPlay={onPlay} />
        </p>
      )}
      <div className="grid gap-2 md:grid-cols-2">
        <Points title="Сработало" items={ev.good} good onPlay={onPlay} />
        <Points title="Упущено" items={ev.bad} onPlay={onPlay} />
      </div>
      <VoteRow dialogId={dialogId} metricId={ev.metric_id} votes={votes} />
    </section>
  );
}

function Points({
  title,
  items,
  good,
  onPlay,
}: {
  title: string;
  items: string[];
  good?: boolean;
  onPlay?: OnPlay;
}) {
  if (!items.length) return null;
  return (
    <div className={cn("rounded-md p-3", good ? "bg-emerald-50" : "bg-rose-50")}>
      <p className={cn("text-xs font-semibold", good ? "text-emerald-800" : "text-rose-800")}>
        {title}
      </p>
      <ul className="mt-1 list-disc space-y-1 pl-4">
        {items.map((t, i) => (
          <li key={i}>
            <WithCues text={t} onPlay={onPlay} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * «Оценка справедлива?» — голос сотрудника. Повторное нажатие снимает его.
 * Несогласия собираются в «Метриках»: по ним правят промпт.
 */
function VoteRow({
  dialogId,
  metricId,
  votes,
}: {
  dialogId: string;
  metricId: string;
  votes: Vote[];
}) {
  const { run, busy } = useAudioAction();
  const mine = votes.find((v) => v.mine);
  const [comment, setComment] = useState(mine?.comment ?? "");
  const send = (agree: boolean | null) =>
    run("audio_vote", {
      p_dialog: dialogId,
      p_metric: metricId,
      p_agree: agree,
      p_comment: agree === false ? comment.trim() : "",
    });
  const others = votes.filter((v) => !v.mine);
  return (
    <div className="space-y-2 border-t pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">Оценка справедлива?</span>
        {([true, false] as const).map((agree) => (
          <Button
            key={String(agree)}
            size="xs"
            variant={mine?.agree === agree ? "default" : "outline"}
            aria-pressed={mine?.agree === agree}
            disabled={busy}
            onClick={() => void send(mine?.agree === agree ? null : agree)}
          >
            {agree ? <ThumbsUp /> : <ThumbsDown />}
            {agree ? "Согласен" : "Не согласен"}
          </Button>
        ))}
      </div>
      {mine && !mine.agree && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(false);
          }}
        >
          <Input
            value={comment}
            aria-label="Что не так с оценкой"
            placeholder="Что именно не так? По этому поправят метрику"
            maxLength={2000}
            onChange={(e) => setComment(e.target.value)}
          />
          {comment.trim() !== mine.comment && (
            <Button type="submit" variant="outline" disabled={busy}>
              Сохранить
            </Button>
          )}
        </form>
      )}
      {others.length > 0 && (
        <ul className="space-y-0.5 text-xs text-muted-foreground">
          {others.map((v) => (
            <li key={v.id}>
              <b className={v.agree ? "text-emerald-700" : "text-rose-600"}>
                {v.agree ? "Согласен" : "Не согласен"}
              </b>{" "}
              — {v.author_name || "сотрудник"}
              {v.comment && `: ${v.comment}`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Turns({ dialogId, onPlay }: { dialogId: string; onPlay?: OnPlay }) {
  const { data, isLoading } = useQuery(audioTurnsQuery(dialogId));
  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (!data?.length) return null;
  return (
    <div className="max-h-96 space-y-1.5 overflow-y-auto rounded-md bg-muted/40 p-3 text-sm">
      {data.map((t, i) => (
        <p key={i} className="flex items-baseline gap-2">
          <Cue seconds={t.start_s} onPlay={onPlay} />
          <span className="min-w-0">
            <b className={cn("font-medium", !t.is_manager && "text-muted-foreground")}>
              {t.is_manager === null ? t.speaker : t.is_manager ? "Менеджер" : "Клиент"}:
            </b>{" "}
            {t.text}
          </span>
        </p>
      ))}
    </div>
  );
}

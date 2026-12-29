/**
 * «Аудиоаналитика» — типы ответов RPC audio_* и расчёты без React и Supabase
 * (+ тест). Устройство раздела — AUDIO_ANALYTICS.md.
 */
import type { StatusTone } from "@/components/ui/status-chip-styles";

import type { ScriptFields } from "./script";

export type AudioStatus = {
  can_manage: boolean;
  can_view_all: boolean;
  trainer_id: string | null;
  service_url: string | null;
  service_seen_at: string | null;
  service_online: boolean;
  service_problems: string[];
  has_key: boolean;
  key_at: string | null;
  key_by: string | null;
  open_agreements: number;
};

export type AudioStudio = { id: string; name: string; address: string | null; hidden: boolean };
export type AudioDirectory = {
  studios: AudioStudio[];
  trainers: { id: string; name: string; photo_url: string | null }[];
};

export type RecordingStatus = "recording" | "uploaded" | "queued" | "processing" | "done" | "error";

export type Recording = {
  id: string;
  studio_id: string;
  studio_name: string;
  trainer_id: string | null;
  trainer_name: string;
  date: string;
  status: RecordingStatus;
  status_detail: string;
  status_changed_at: string;
  stale: boolean;
  total_duration_s: number | null;
  speech_duration_s: number | null;
  created_at: string;
  has_audio: boolean;
  /** Руководитель обсудил разбор с сотрудником. */
  reviewed_at: string | null;
  reviewed_by_name: string;
  review_note: string;
  // Только с правом «управление».
  cost_usd?: number | null;
  asr_seconds?: number | null;
  llm_calls?: number;
  llm_input_tokens?: number;
  llm_output_tokens?: number;
};

export type MetricStat = {
  metric_id: string;
  name: string;
  scale_max: number;
  triggered: number;
  avg_score: number | null;
};

export type DayRow = Recording & {
  metrics: MetricStat[];
  dialogs_total: number;
  sales_count: number;
};
export type DaysPage = { total: number; live: number; waiting: number; rows: DayRow[] };

export type DialogType = "sale" | "consultation" | "refusal" | "service" | "irrelevant";
export type Evaluation = {
  metric_id: string;
  metric_name: string;
  scale_max: number;
  applicable: boolean;
  score: number | null;
  good: string[];
  bad: string[];
  comment: string;
};
export type Dialog = {
  id: string;
  start_s: number;
  end_s: number;
  type: DialogType;
  brief: string;
  /** Почему без оценки; null — оценивался или разобран до появления причины. */
  skip_reason: "service" | "short" | "no_script" | "failed" | "irrelevant" | null;
  evaluations: Evaluation[];
};
export type Turn = {
  speaker: string;
  is_manager: boolean | null;
  start_s: number;
  text: string;
};
export type Vote = {
  id: string;
  dialog_id: string;
  metric_id: string;
  agree: boolean;
  comment: string;
  author_name: string;
  mine: boolean;
};

export type AgreementStatus = "open" | "done" | "missed" | "cancelled";
export type Agreement = {
  id: string;
  recording_id: string;
  trainer_id: string | null;
  trainer_name: string;
  day_date: string;
  dialog_id: string | null;
  dialog_start_s: number | null;
  text: string;
  status: AgreementStatus;
  resolved_at: string | null;
  resolved_by_name: string;
  resolved_recording_id: string | null;
  created_by_name: string;
  created_at: string;
  mine: boolean;
};

export type ShiftSummary = {
  top_deviations?: string[];
  recommendations?: string[];
  script_suggestions?: string[];
  highlights?: string[];
  error?: string;
};

export type Report = {
  recording: Recording;
  dialogs_total: number;
  sales_count: number;
  summary: ShiftSummary | null;
  metrics: MetricStat[];
  dialogs: Dialog[];
  feedback: Vote[];
  agreements: Agreement[];
  carried: Agreement[];
};

export type Totals = {
  shifts: number;
  dialogs: number;
  sales: number;
  conversion: number | null;
  speech_seconds: number;
  cost_usd?: number | null;
};
export type PeriodMetric = MetricStat & { prev_avg_score: number | null };
export type Summary = {
  from: string;
  to: string;
  prev_from: string;
  prev_to: string;
  totals: Totals;
  previous: Totals;
  metrics: PeriodMetric[];
  people: { trainer_id: string | null; name: string; totals: Totals; metrics: PeriodMetric[] }[];
  trend: { date: string; totals: Totals; scores: Record<string, number | null> }[];
};
/** Учётная запись с правом «свои смены» не связана с сотрудником. */
export type SummaryResult = Summary | { unlinked: true };

export type Metric = {
  id: string;
  name: string;
  prompt: string;
  scale_max: number;
  active: boolean;
  /** Метрика из «Скрипта для ИИ»: правится там. */
  script_key: string | null;
  evaluations: number;
  agree: number;
  disagreements: {
    id: string;
    recording_id: string;
    date: string;
    start_s: number | null;
    subject_name: string;
    author_name: string;
    comment: string;
  }[];
};

export type ScriptData = {
  fields: Partial<ScriptFields>;
  updated_at: string | null;
  updated_by_name: string;
};

export type Release = {
  id: string;
  platform: "darwin" | "windows";
  version: string;
  notes: string;
  size_bytes: number;
  published: boolean;
  created_by_name: string;
  created_at: string;
};
export type AudioPerson = {
  user_id: string;
  name: string;
  avatar_url: string | null;
  trainer_id: string | null;
  auto: boolean;
};

// Подписи --------------------------------------------------------------------------

export const DIALOG_TYPE: Record<DialogType, { label: string; tone: StatusTone; color: string }> = {
  sale: { label: "Продажа", tone: "positive", color: "#059669" },
  consultation: { label: "Консультация", tone: "info", color: "#2563eb" },
  refusal: { label: "Отказ", tone: "negative", color: "#e11d48" },
  service: { label: "Сервис", tone: "neutral", color: "#94a3b8" },
  irrelevant: { label: "Нерелевантно", tone: "neutral", color: "#cbd5e1" },
};

export const AGREEMENT_STATUS: Record<AgreementStatus, { label: string; tone: StatusTone }> = {
  open: { label: "Ждёт проверки", tone: "warning" },
  done: { label: "Выполнено", tone: "positive" },
  missed: { label: "Не выполнено", tone: "negative" },
  cancelled: { label: "Снято", tone: "neutral" },
};

const RECORDING_STATUS: Record<RecordingStatus, { label: string; tone: StatusTone }> = {
  recording: { label: "Идёт запись", tone: "info" },
  uploaded: { label: "Ждёт разбора", tone: "warning" },
  queued: { label: "В очереди", tone: "info" },
  processing: { label: "Разбирается", tone: "info" },
  done: { label: "Разбор готов", tone: "positive" },
  error: { label: "Ошибка", tone: "negative" },
};

export function recordingStatus(r: Pick<Recording, "status" | "stale">): {
  label: string;
  tone: StatusTone;
} {
  if (r.stale)
    return { label: r.status === "recording" ? "Запись прервалась" : "Зависла", tone: "negative" };
  return RECORDING_STATUS[r.status];
}

/** Почему у разговора нет ни одной оценки. */
export function noScoreReason(d: Pick<Dialog, "type" | "skip_reason" | "evaluations">): string {
  if (d.evaluations.length > 0) return "Ни один сценарий скрипта к этому разговору не подошёл.";
  if (d.skip_reason === "service" || d.type === "service")
    return "Сервисный разговор: о покупке или продлении речи не было, поэтому он не оценивается.";
  if (d.skip_reason === "short") return "Разговор не оценивался: в нём слишком мало реплик.";
  if (d.skip_reason === "no_script")
    return "Разговор не оценивался: на момент разбора «Скрипт для ИИ» был пуст. Заполните его и нажмите «Пересчитать».";
  if (d.skip_reason === "failed")
    return "Оценить не удалось: модель не ответила. Нажмите «Пересчитать».";
  return "Разговор не оценивался.";
}

/** Пока что-то идёт само — список обновляется; «Ждёт разбора» ждёт кнопки. */
export function inFlight(r: Pick<Recording, "status" | "stale">): boolean {
  return !r.stale && ["recording", "queued", "processing"].includes(r.status);
}

/** Какие действия со сменой есть у того, кто управляет разделом. */
export function shiftActions(r: Pick<Recording, "status" | "stale">) {
  return {
    finish: r.status === "recording",
    process: r.status === "uploaded",
    /** Повторный разбор: готовая, с ошибкой или потерянная сервисом. */
    rerun: r.status === "done" || r.status === "error" || (r.stale && r.status !== "recording"),
    remove: !inFlight(r),
  };
}

// Числа и время --------------------------------------------------------------------

/** Положение в записи: 3725 → «01:02:05». */
export function formatStamp(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}

/** Длительность: «11 ч 40 мин», «48 мин», «< 1 мин». */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const total = Math.floor(seconds / 60);
  if (total < 1) return "< 1 мин";
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (!h) return `${m} мин`;
  return m ? `${h} ч ${m} мин` : `${h} ч`;
}

export function formatUsd(v: number | null | undefined): string {
  if (v == null) return "—";
  if (v === 0) return "$0";
  return `$${v.toFixed(v < 0.01 ? 4 : v < 1 ? 3 : 2)}`;
}

export function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} КБ`
    : `${(bytes / 1024 / 1024).toFixed(1).replace(".", ",")} МБ`;
}

export const formatScore = (v: number) => (Math.round(v * 10) / 10).toString().replace(".", ",");

export const formatShare = (v: number | null | undefined) =>
  v == null ? "—" : `${Math.round(v * 100)}%`;

/** «суббота» — день недели смены. */
export function weekdayOf(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("ru-RU", {
    weekday: "long",
    timeZone: "UTC",
  });
}

/**
 * Время на часах клуба: запись идёт по часам (паузы пишутся тишиной), поэтому
 * начало смены + смещение — настоящее время разговора. Клубы — в Тбилиси.
 */
export function clockAt(startedAt: string | null, offset = 0): string {
  const t = startedAt ? new Date(startedAt).getTime() : NaN;
  if (Number.isNaN(t)) return "";
  return new Date(t + offset * 1000).toLocaleTimeString("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Tbilisi",
  });
}

/** Хорошо, средне или плохо — доля от верха шкалы. */
export function scoreZone(score: number, scale: number): "good" | "mid" | "bad" {
  const share = scale > 0 ? score / scale : 0;
  return share >= 0.7 ? "good" : share >= 0.45 ? "mid" : "bad";
}

/**
 * Разница с прошлым периодом, как её читают: доли — в процентных пунктах
 * (kind "share"), оценки — в баллах, остальное — штуками. null — не с чем.
 */
export function diffOf(
  kind: "share" | "score" | "count" | "usd",
  cur: number | null | undefined,
  prev: number | null | undefined,
): { text: string; sign: -1 | 0 | 1 } | null {
  if (cur == null || prev == null) return null;
  // Штуки и деньги с пустым прошлым периодом сравнивать не с чем.
  if ((kind === "count" || kind === "usd") && !prev) return null;
  const raw = cur - prev;
  const v =
    kind === "share"
      ? Math.round(raw * 100)
      : kind === "score"
        ? Math.round(raw * 10) / 10
        : kind === "usd"
          ? Math.round(raw * 1000) / 1000
          : raw;
  if (v === 0) return { text: "без изменений", sign: 0 };
  const abs = Math.abs(v);
  const body =
    kind === "share"
      ? `${abs} п.п.`
      : kind === "usd"
        ? formatUsd(abs)
        : kind === "score"
          ? formatScore(abs)
          : String(abs);
  return { text: `${v > 0 ? "+" : "−"}${body}`, sign: v > 0 ? 1 : -1 };
}

/** Метки времени, которые промпт просит ставить в разборе: [ЧЧ:ММ:СС] / [ММ:СС]. */
const STAMP = /\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g;

/** Текст разбора кусками: строки и секунды — из секунд делаются кнопки. */
export function splitCues(text: string): (string | { stamp: string; seconds: number })[] {
  const out: (string | { stamp: string; seconds: number })[] = [];
  let last = 0;
  for (const m of text.matchAll(STAMP)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push({
      stamp: m[1],
      seconds: m[1].split(":").reduce((acc, part) => acc * 60 + Number(part), 0),
    });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function plural(n: number, one: string, few: string, many: string): string {
  const d = Math.abs(n) % 100;
  if (d > 10 && d < 20) return many;
  return d % 10 === 1 ? one : d % 10 >= 2 && d % 10 <= 4 ? few : many;
}

export type PeriodPreset = "7" | "30" | "month" | "prev";
export const PERIOD_PRESETS: { value: PeriodPreset; label: string }[] = [
  { value: "7", label: "7 дней" },
  { value: "30", label: "30 дней" },
  { value: "month", label: "Этот месяц" },
  { value: "prev", label: "Прошлый месяц" },
];

/** Даты готового периода; `today` — ГГГГ-ММ-ДД. */
export function presetPeriod(preset: PeriodPreset, today: string): { from: string; to: string } {
  const [y, m, d] = today.split("-").map(Number);
  const iso = (day: number, month = m) =>
    new Date(Date.UTC(y, month - 1, day)).toISOString().slice(0, 10);
  if (preset === "month") return { from: iso(1), to: today };
  if (preset === "prev") return { from: iso(1, m - 1), to: iso(0) };
  return { from: iso(d - Number(preset) + 1), to: today };
}

/** Файлы сборки: что взять для каждой системы. */
export const PLATFORM: Record<
  Release["platform"],
  { label: string; archive: string; accept: string; ok: (name: string) => boolean }
> = {
  darwin: {
    label: "macOS",
    archive: "Архив …app.tar.gz",
    accept: ".gz,application/gzip",
    ok: (n) => n.endsWith(".app.tar.gz"),
  },
  windows: {
    label: "Windows",
    archive: "Установщик …-setup.exe",
    accept: ".exe",
    ok: (n) => n.endsWith("-setup.exe"),
  },
};

/** Ошибка выбранных файлов сборки; null — можно выкладывать. */
export function releaseFilesError(
  platform: Release["platform"],
  archive: string | null,
  signature: string | null,
): string | null {
  if (!archive || !signature) return "Выберите сборку и подпись";
  if (!PLATFORM[platform].ok(archive)) return `Нужен файл: ${PLATFORM[platform].archive}`;
  if (signature !== `${archive}.sig`)
    return "Подпись — от другой сборки: имя должно совпадать, в конце — .sig";
  return null;
}

/** Заготовка промпта новой метрики. */
export const EXAMPLE_PROMPT = `Оцени, насколько качественно менеджер провёл продажу.

Метрика применима, только если в диалоге была попытка продажи.

Эталон успешной продажи (вставьте свой скрипт):
1. Приветствие и знакомство.
2. Выявление потребности клиента.
3. Презентация услуги под потребность.
4. Работа с возражениями (цена, время, сомнения).
5. Закрытие: запись на занятие с конкретной датой.
6. Предложение абонемента / доп. услуг.

Оценка 10 — все этапы пройдены и получено согласие; снижай за каждый
пропущенный этап; 1–3 — менеджер фактически не пытался продавать.`;

/** Смена лежит в Ogg Opus: старые Safari его не играют. */
export function canPlayRecording(): boolean {
  return document.createElement("audio").canPlayType("audio/ogg; codecs=opus") !== "";
}

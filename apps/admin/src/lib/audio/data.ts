/**
 * «Аудиоаналитика» — загрузка и запись (React Query). Таблицы audio_* закрыты,
 * всё — RPC audio_* (db/migrations/2026-12-28_zzzz_audio_analytics.sql), права
 * проверяют они. Звук смены и сборки приложения — у сервиса
 * (integrations/audio-analytics): браузер обращается к нему сам по одноразовому
 * пропуску (audio_ticket).
 */
import { useCallback, useState } from "react";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { supabase } from "@/integrations/supabase/client";
import {
  inFlight,
  type Agreement,
  type AudioDirectory,
  type AudioPerson,
  type AudioStatus,
  type DaysPage,
  type Metric,
  type Release,
  type Report,
  type ScriptData,
  type SummaryResult,
  type Turn,
} from "./logic";

export const AUDIO_KEY = "audio";
/** Пока смена пишется или разбирается, экран обновляется сам. */
const LIVE_MS = 10_000;

async function audioRpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const audioStatusQuery = queryOptions({
  queryKey: [AUDIO_KEY, "status"],
  queryFn: () => audioRpc<AudioStatus | null>("audio_status"),
  meta: { errorMessage: "Не удалось загрузить «Аудиоаналитику»" },
});

/** Счётчик «Договорённостей» в меню раздела. */
export function useAudioOpenAgreements(enabled: boolean): number {
  const { data } = useQuery({ ...audioStatusQuery, enabled });
  return data?.open_agreements ?? 0;
}

export const audioDirectoryQuery = queryOptions({
  queryKey: [AUDIO_KEY, "directory"],
  queryFn: () => audioRpc<AudioDirectory>("audio_directory"),
  staleTime: 60_000,
  meta: { errorMessage: "Не удалось загрузить клубы и сотрудников" },
});

export type DaysFilter = {
  studio: string | null;
  trainer: string | null;
  status: string | null;
  page: number;
  pageSize: number;
};

export const audioDaysQuery = (f: DaysFilter) =>
  queryOptions({
    queryKey: [AUDIO_KEY, "days", f],
    queryFn: () =>
      audioRpc<DaysPage>("audio_days", {
        p_studios: f.studio ? [f.studio] : null,
        p_trainer: f.trainer,
        p_status: f.status,
        p_limit: f.pageSize,
        p_offset: (f.page - 1) * f.pageSize,
      }),
    placeholderData: (prev) => prev,
    refetchInterval: (q) => (q.state.data?.rows.some(inFlight) ? LIVE_MS : false),
    meta: { errorMessage: "Не удалось загрузить смены" },
  });

export const audioReportQuery = (id: string) =>
  queryOptions({
    queryKey: [AUDIO_KEY, "report", id],
    queryFn: () => audioRpc<Report>("audio_report", { p_id: id }),
    refetchInterval: (q) => (q.state.data && inFlight(q.state.data.recording) ? LIVE_MS : false),
    meta: { errorMessage: "Не удалось загрузить разбор смены" },
  });

export const audioTurnsQuery = (dialogId: string) =>
  queryOptions({
    queryKey: [AUDIO_KEY, "turns", dialogId],
    queryFn: () => audioRpc<Turn[]>("audio_turns_of", { p_dialog: dialogId }),
    staleTime: Infinity,
    meta: { errorMessage: "Не удалось загрузить расшифровку" },
  });

export type SummaryFilter = {
  from: string;
  to: string;
  studio: string | null;
  trainer: string | null;
};

export const audioSummaryQuery = (f: SummaryFilter) =>
  queryOptions({
    queryKey: [AUDIO_KEY, "summary", f],
    queryFn: () =>
      audioRpc<SummaryResult>("audio_summary", {
        p_from: f.from,
        p_to: f.to,
        p_trainer: f.trainer,
        p_studios: f.studio ? [f.studio] : null,
      }),
    meta: { errorMessage: "Не удалось загрузить показатели" },
  });

export const audioAgreementsQuery = (status: "open" | "closed", trainer: string | null) =>
  queryOptions({
    queryKey: [AUDIO_KEY, "agreements", status, trainer],
    queryFn: () =>
      audioRpc<Agreement[]>("audio_agreements_list", { p_status: status, p_trainer: trainer }),
    meta: { errorMessage: "Не удалось загрузить договорённости" },
  });

export const audioMetricsQuery = queryOptions({
  queryKey: [AUDIO_KEY, "metrics"],
  queryFn: () => audioRpc<Metric[]>("audio_metrics_list"),
  meta: { errorMessage: "Не удалось загрузить метрики" },
});

export const audioScriptQuery = queryOptions({
  queryKey: [AUDIO_KEY, "script"],
  queryFn: () => audioRpc<ScriptData>("audio_script_get"),
  meta: { errorMessage: "Не удалось загрузить скрипт" },
});

export const audioReleasesQuery = queryOptions({
  queryKey: [AUDIO_KEY, "releases"],
  queryFn: () => audioRpc<Release[]>("audio_releases_list"),
  meta: { errorMessage: "Не удалось загрузить сборки" },
});

export const audioPeopleQuery = queryOptions({
  queryKey: [AUDIO_KEY, "people"],
  queryFn: () => audioRpc<AudioPerson[]>("audio_people_list"),
  meta: { errorMessage: "Не удалось загрузить сотрудников" },
});

/** Записать и обновить раздел; undefined — ошибка (она уже показана). */
export function useAudioAction() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async <T = unknown>(
      fn: string,
      args: Record<string, unknown> = {},
      success?: string,
    ): Promise<{ data: T } | undefined> => {
      setBusy(true);
      try {
        const data = await audioRpc<T>(fn, args);
        await qc.invalidateQueries({ queryKey: [AUDIO_KEY] });
        if (success) toast.success(success);
        return { data };
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Не удалось сохранить");
        void qc.invalidateQueries({ queryKey: [AUDIO_KEY] });
        return undefined;
      } finally {
        setBusy(false);
      }
    },
    [qc],
  );
  return { run, busy };
}

const OFFLINE = "Сервис аудиоаналитики не отвечает — попробуйте позже";

async function serviceFetch<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error(OFFLINE);
  }
  const body = (await res.json().catch(() => null)) as (T & { detail?: unknown }) | null;
  if (!res.ok || !body) throw new Error(typeof body?.detail === "string" ? body.detail : OFFLINE);
  return body;
}

/** Временная ссылка на звук смены; пропуск одноразовый — на каждый вызов новый. */
export async function audioFileUrl(serviceUrl: string, recordingId: string): Promise<string> {
  const ticket = await audioRpc<string>("audio_ticket", {
    p_kind: "audio",
    p_recording: recordingId,
  });
  return (await serviceFetch<{ url: string }>(`${serviceUrl}/api/audio/${ticket}`)).url;
}

export async function uploadRelease(
  serviceUrl: string,
  r: {
    platform: Release["platform"];
    archive: File;
    signature: File;
    notes: string;
  },
): Promise<{ id: string; version: string }> {
  const ticket = await audioRpc<string>("audio_ticket", { p_kind: "release" });
  const form = new FormData();
  form.append("archive", r.archive);
  form.append("signature", r.signature);
  form.append("platform", r.platform);
  form.append("notes", r.notes);
  return serviceFetch(`${serviceUrl}/api/releases/${ticket}`, { method: "POST", body: form });
}

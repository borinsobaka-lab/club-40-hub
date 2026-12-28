import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { Loader2, Pause, Play } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DIALOG_TYPE, formatStamp, type Dialog, type DialogType } from "@/lib/audio/logic";

/** Перемотать к секунде и слушать. */
export type DeckHandle = { play: (seconds: number) => void };

const LEGEND: DialogType[] = ["sale", "consultation", "refusal", "service"];

/**
 * Плеер смены, закреплён внизу разбора. Лента — вся смена: разговоры на своих
 * местах, часовые засечки, головка. Любая метка времени в разборе управляет им,
 * поэтому звук на странице один.
 *
 * Ссылка на звук временная и берётся при первом нажатии; протухла (или сеть
 * моргнула) — берём новую и продолжаем с того же места, но не чаще раза в
 * 30 секунд, чтобы настоящая ошибка не стала циклом запросов.
 */
export const Deck = forwardRef<
  DeckHandle,
  { dialogs: Dialog[]; totalDuration: number | null; loadUrl: () => Promise<string> }
>(function Deck({ dialogs, totalDuration, loadUrl }, ref) {
  const audio = useRef<HTMLAudioElement>(null);
  /** Куда встать, когда звук загрузится. */
  const pending = useRef<number | null>(null);
  const refreshedAt = useRef(0);
  const opening = useRef(false);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState<number | null>(null);
  const duration = loaded ?? totalDuration ?? 0;

  /** Взять ссылку и начать с места `at`. */
  const open = useCallback(
    async (at: number, play: boolean) => {
      const el = audio.current;
      if (!el) return;
      pending.current = at;
      setTime(at);
      // Уже открывается: достаточно запомнить новое место.
      if (opening.current) return;
      opening.current = true;
      setLoading(true);
      try {
        const url = await loadUrl();
        refreshedAt.current = Date.now();
        el.src = url;
        el.load();
        opening.current = false;
        if (play) await el.play();
      } catch (e) {
        // Ошибки самого звука (DOMException) показывает onError; здесь — отказ
        // браузера включить без нажатия и ошибки получения ссылки.
        if (e instanceof DOMException) {
          if (e.name === "NotAllowedError") toast.info("Нажмите ▶ ещё раз");
        } else toast.error(e instanceof Error ? e.message : "Не удалось включить запись");
      } finally {
        opening.current = false;
        setLoading(false);
      }
    },
    [loadUrl],
  );

  const seek = useCallback(
    (at: number, play: boolean) => {
      const el = audio.current;
      if (!el) return;
      setTime(at);
      // Лента до первого запуска: место запомнили, звук пока не нужен.
      if (!el.src && !opening.current && !play) return;
      if (!el.src || opening.current || el.error) return void open(at, play);
      if (el.readyState === 0) pending.current = at;
      else el.currentTime = at;
      if (play) void el.play().catch(() => {});
    },
    [open],
  );

  useImperativeHandle(ref, () => ({ play: (s) => seek(s, true) }), [seek]);

  // Ушли со страницы — загрузка многочасовой записи не должна продолжаться.
  useEffect(() => {
    const el = audio.current;
    return () => {
      el?.pause();
      el?.removeAttribute("src");
      el?.load();
    };
  }, []);

  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (playing) el.pause();
    else seek(time, true);
  };

  const pct = (s: number) => (duration > 0 ? Math.min(100, (s / duration) * 100) : 0);
  const hours = Math.floor(duration / 3600);

  return (
    <div className="sticky bottom-0 z-20 lg:-bottom-4 rounded-lg border bg-background p-3 shadow-lg">
      <audio
        ref={audio}
        preload="none"
        onTimeUpdate={(e) => pending.current === null && setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          if (Number.isFinite(el.duration)) setLoaded(el.duration);
          if (pending.current !== null) {
            el.currentTime = pending.current;
            pending.current = null;
          }
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          setPlaying(false);
          if (!audio.current?.src || opening.current) return;
          if (Date.now() - refreshedAt.current < 30_000)
            return void toast.error("Не удалось загрузить запись");
          void open(pending.current ?? time, playing);
        }}
      />
      <div className="flex items-center gap-3">
        <Button size="icon" aria-label={playing ? "Пауза" : "Слушать"} onClick={toggle}>
          {loading ? <Loader2 className="animate-spin" /> : playing ? <Pause /> : <Play />}
        </Button>
        <span className="w-16 shrink-0 text-xs font-medium tabular-nums">{formatStamp(time)}</span>
        <div className="relative h-8 min-w-0 flex-1">
          <div className="absolute inset-x-0 top-1/2 h-4 -translate-y-1/2 overflow-hidden rounded bg-muted">
            {Array.from({ length: hours }, (_, i) => (
              <span
                key={i}
                className="absolute inset-y-0 w-px bg-border"
                style={{ left: `${pct((i + 1) * 3600)}%` }}
              />
            ))}
            {dialogs
              .filter((d) => d.type !== "irrelevant")
              .map((d) => (
                <span
                  key={d.id}
                  className="absolute inset-y-0.5 rounded-sm"
                  style={{
                    left: `${pct(d.start_s)}%`,
                    width: `${Math.max(0.35, pct(d.end_s) - pct(d.start_s))}%`,
                    backgroundColor: DIALOG_TYPE[d.type].color,
                  }}
                />
              ))}
          </div>
          <span
            aria-hidden
            className="absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-foreground"
            style={{ left: `${pct(time)}%` }}
          />
          {/* Настоящий range: стрелки и скринридер работают сами. */}
          <input
            type="range"
            min={0}
            max={Math.max(1, Math.floor(duration))}
            value={Math.floor(time)}
            aria-label="Место в записи смены"
            aria-valuetext={formatStamp(time)}
            className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0"
            onChange={(e) => seek(Number(e.target.value), playing)}
          />
          <span className="pointer-events-none absolute inset-0 rounded ring-ring peer-focus-visible:ring-2" />
        </div>
        <span className="hidden w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:block">
          {duration ? formatStamp(duration) : "—"}
        </span>
      </div>
      <ul className="mt-1 hidden flex-wrap gap-x-4 pl-[8.75rem] text-xs text-muted-foreground sm:flex">
        {LEGEND.map((t) => (
          <li key={t} className="flex items-center gap-1.5">
            <span
              className="size-2.5 rounded-sm"
              style={{ backgroundColor: DIALOG_TYPE[t].color }}
            />
            {DIALOG_TYPE[t].label}
          </li>
        ))}
      </ul>
    </div>
  );
});

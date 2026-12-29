import {
  CatchBoundary,
  Outlet,
  useRouter,
  useRouterState,
  type AnyRouter,
  type ErrorRouteComponent,
} from "@tanstack/react-router";
import {
  Activity,
  Suspense,
  memo,
  startTransition,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ComponentType,
  type CSSProperties,
} from "react";

import { SectionFallback } from "@/components/page-shell";
import { hasOverlay } from "@/lib/open-overlay";

/**
 * Разделы нижнего меню остаются собранными (решение владельца 2026-12-29:
 * «переходы должны быть моментальными»). Раньше каждый переход разбирал
 * прошлый экран и собирал новый с нуля — на телефоне экран замирал на
 * 0,1–0,5 секунды. Теперь раздел собирается один раз и дальше только
 * показывается и прячется (`Activity`):
 *
 * - пока раздел скрыт, его эффекты и подписки на данные остановлены — лишних
 *   запросов нет; при показе React Query сам обновит устаревшее;
 * - ещё не открытые разделы собираются фоном, когда первый экран готов
 *   (`warm`), — первое открытие тоже мгновенное;
 * - адрес меняется сразу по нажатию, роутер догружает своё следом. Поэтому
 *   адрес в разделе читают через `useSectionSearch`, а не `Route.useSearch()`
 *   (у скрытого раздела и до конца перехода она бросает ошибку);
 * - состояние раздела (вкладка, день, фильтр) живёт, пока открыто
 *   приложение. Начать заново нужно: наступил новый день, вошёл другой
 *   человек или из раздела ушли, пока шторка или меню на экране — открыты или
 *   ещё закрываются (остались бы поверх следующего раздела).
 *   Сбросить своё при уходе — очистка `useEffect` (как TrainerStack).
 *
 * Остальные страницы (уведомления, «Пригласи подругу», анкета…) — обычные.
 */
const SECTIONS = ["/", "/schedule", "/club", "/memberships", "/profile"] as const;
export type Section = (typeof SECTIONS)[number];

const isSection = (path: string): path is Section => (SECTIONS as readonly string[]).includes(path);

/** Компонент раздела — тот же, что у роута: код раздела один, догружается сам. */
function sectionComponent(router: AnyRouter, section: Section): ComponentType {
  return router.routesById[section].options.component;
}

const SectionScreen = memo(function SectionScreen({
  section,
  active,
  Screen,
  onError,
}: {
  section: Section;
  active: boolean;
  Screen: ComponentType;
  onError: ErrorRouteComponent;
}) {
  // Элемент один и тот же: показ и скрытие раздела его не перерисовывают —
  // изменившиеся за это время данные React Query дорисует сам.
  const screen = useMemo(() => <Screen />, [Screen]);
  return (
    <Activity mode={active ? "visible" : "hidden"} name={section}>
      <div className="absolute inset-0">
        <CatchBoundary getResetKey={() => section} errorComponent={onError}>
          <Suspense fallback={<SectionFallback />}>{screen}</Suspense>
        </CatchBoundary>
      </div>
    </Activity>
  );
});

/** Меняется, когда наступил новый день: расписание собрано от «сегодня». */
function useDayKey() {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  return new Date().toDateString();
}

export function SectionStack({
  userId,
  warm,
  errorComponent,
}: {
  userId: string | null;
  /** Первый экран готов — можно собирать остальные. */
  warm: boolean;
  errorComponent: ErrorRouteComponent;
}) {
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // Какая страница готова у роутера: до неё Outlet рисует прежнюю.
  const committed = useRouterState({ select: (s) => s.matches[s.matches.length - 1]?.pathname });
  const dayKey = useDayKey();

  const [opened, setOpened] = useState<readonly Section[]>([]);
  const current = useRef<Section | null>(null);
  const target = isSection(pathname) ? pathname : null;
  // Уходим на обычную страницу, а её код ещё грузится — раздел остаётся на экране.
  const pending = !target && committed !== undefined && isSection(committed);
  const active = target ?? (pending ? (current.current ?? committed) : null);

  // Раздел, из которого ушли с шторкой или меню на экране, собираем заново.
  const [resets, setResets] = useState<Partial<Record<Section, number>>>({});
  const overlayOnLeave = useRef(false);
  useLayoutEffect(() => {
    const left = current.current;
    current.current = active;
    if (!left || left === active) return;
    if (overlayOnLeave.current) setResets((r) => ({ ...r, [left]: (r[left] ?? 0) + 1 }));
    overlayOnLeave.current = false;
  }, [active]);
  // Смотрим при рендере перехода: в эффекте открытой шторки уже нет в DOM.
  if (current.current && current.current !== active) overlayOnLeave.current ||= hasOverlay();

  // Откуда въезжает экран: разделы — по порядку в меню, остальное — «глубже».
  const place = active ? SECTIONS.indexOf(active) : SECTIONS.length;
  const lastPlace = useRef(place);
  const direction = useRef(1);
  if (place !== lastPlace.current) {
    direction.current = place > lastPlace.current ? 1 : -1;
    lastPlace.current = place;
  }

  // По одному за раз, когда браузер свободен.
  const next = warm ? SECTIONS.find((s) => s !== active && !opened.includes(s)) : undefined;
  useEffect(() => {
    if (!next) return;
    let cancelled = false;
    const mount = () => {
      const Screen = sectionComponent(router, next) as ComponentType & {
        preload?: () => Promise<unknown>;
      };
      // Без кода раздела собирать нечего; не загрузился — откроется как обычно.
      Promise.resolve(Screen.preload?.()).then(
        () => {
          if (!cancelled) startTransition(() => setOpened((o) => [...o, next]));
        },
        () => {},
      );
    };
    const idle = "requestIdleCallback" in window;
    const id = idle
      ? window.requestIdleCallback(mount, { timeout: 1500 })
      : window.setTimeout(mount, 200);
    return () => {
      cancelled = true;
      if (idle) window.cancelIdleCallback(id);
      else window.clearTimeout(id);
    };
  }, [next, router]);
  if (active && !opened.includes(active)) setOpened([...opened, active]);

  return (
    <main
      className="flex-1 min-h-0 overflow-hidden relative"
      style={{ "--enter-x": `${direction.current * 20}px` } as CSSProperties}
    >
      {SECTIONS.map((section) =>
        opened.includes(section) || section === active ? (
          <SectionScreen
            key={`${section}:${userId}:${dayKey}:${resets[section] ?? 0}`}
            section={section}
            active={section === active}
            Screen={sectionComponent(router, section)}
            onError={errorComponent}
          />
        ) : null,
      )}
      {!active && (
        <div key={committed} className="absolute inset-0">
          <Outlet />
        </div>
      )}
    </main>
  );
}

/**
 * Параметры адреса для раздела меню. Меняются сразу по нажатию, не дожидаясь
 * роутера; пока открыт другой раздел — прежние.
 */
export function useSectionSearch(section: Section): Record<string, unknown> {
  // Строкой: объект параметров у роутера новый на каждое изменение адреса, и
  // раздел перерисовывался бы впустую.
  const key = useRouterState({
    select: (s) => (s.location.pathname === section ? JSON.stringify(s.location.search) : null),
  });
  const search = useMemo(
    () => (key === null ? null : (JSON.parse(key) as Record<string, unknown>)),
    [key],
  );
  const last = useRef<Record<string, unknown>>({});
  if (search) last.current = search;
  return last.current;
}

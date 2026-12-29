import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { stopInputZoom } from "@/hooks/use-keyboard-viewport";

import appCss from "../styles.css?url";
import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { KB_THEME_BOOT } from "@/lib/kb/theme";
import { supabase } from "@/integrations/supabase/client";
import { UpdateBanner } from "@/components/update-banner";
import { ADMIN_VERSION } from "@/lib/app-version";
import { setRunningVersion } from "@/lib/running-version";
import { installErrorSound } from "@/lib/sounds";
import { isStaleChunkError } from "@/lib/update-check";
import { toast } from "sonner";

// Номер версии — компонентам каркаса (lib/running-version.ts): до первой
// отрисовки, и на сервере, и в браузере.
setRunningVersion(ADMIN_VERSION);

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <p className="text-sm font-medium text-muted-foreground tabular-nums">Ошибка 404</p>
        <h1 className="mt-2 text-xl font-semibold text-foreground">Страница не найдена</h1>
        <p className="mt-2 text-sm text-muted-foreground">Такой страницы нет или она переехала.</p>
        <div className="mt-6">
          <Button asChild>
            <Link to="/">На главную</Link>
          </Button>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  const router = useRouter();
  useEffect(() => {
    console.error(error);
  }, [error]);

  // Кусок прежней сборки уже удалён с сервера — помогает только перезагрузка.
  if (isStaleChunkError(error)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-foreground">Вышла новая версия портала</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Обновите страницу — откроется новая версия.
          </p>
          <div className="mt-6">
            <Button onClick={() => window.location.reload()}>Обновить</Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold text-foreground">Страница не загрузилась</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Что-то пошло не так. Попробуйте ещё раз или вернитесь на главную.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button
            onClick={() => {
              router.invalidate();
              reset();
            }}
          >
            Повторить
          </Button>
          <Button variant="outline" asChild>
            <a href="/">На главную</a>
          </Button>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      // interactive-widget: Chrome на Android при открытой клавиатуре ужимает
      // страницу, и шторка диалога с кнопками встаёт над клавиатурой, а не под ней.
      // viewport-fit=cover: страница доходит до низа экрана под «полоской»
      // iPhone; всё прижатое к низу отступает на env(safe-area-inset-bottom) —
      // нижняя панель, окна-шторки, расписание на весь экран.
      {
        name: "viewport",
        content:
          "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content",
      },
      { title: "Base40 — Админ-панель" },
      { name: "description", content: "Админ-панель фитнес-клуба Base40." },
      { property: "og:title", content: "Base40 — Админ-панель" },
      { property: "og:description", content: "Админ-панель фитнес-клуба Base40." },
      { property: "og:type", content: "website" },
      // Цвет плашки иконки — им же браузеры красят интерфейс на мобильных.
      // На телефоне — цвет серой шапки (--mobile-header).
      { name: "theme-color", media: "(max-width: 767px)", content: "#E3E5E9" },
      { name: "theme-color", content: "#1A2027" },
      // Установка на телефон и ноутбук (PWA): манифест + public/sw.js. Для
      // iPhone — свои мета-теги: Safari берёт имя и иконку отсюда, а не из манифеста.
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Base40" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      // Фавикон — гимнастка в шпагате на круге-градиенте, один на всю админку
      // (решение владельца 2026-10-20; раньше — жёлтый / розовый круг по
      // формату клуба). png 32/180 — вкладка и HiDPI, ico — фолбэк (часть
      // браузеров дёргает /favicon.ico напрямую, минуя разметку). ?v= —
      // сбросить закэшированную браузерами прежнюю иконку. Иконка приложения
      // (PWA) — та же картинка, но во весь квадрат: углы скругляет система, а
      // прозрачные iOS залил бы чёрным (решение владельца 2026-12-29).
      { rel: "icon", type: "image/png", sizes: "32x32", href: "/favicon-32.png?v=5" },
      { rel: "icon", type: "image/png", sizes: "180x180", href: "/favicon-180.png?v=5" },
      { rel: "icon", href: "/favicon.ico?v=5", sizes: "any" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png?v=6" },
      { rel: "manifest", href: "/manifest.webmanifest" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    // Класс темы базы знаний ставит скрипт до гидратации (KB_THEME_BOOT).
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: KB_THEME_BOOT }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  // iPhone не приближает страницу при фокусе в поле мельче 16px.
  useEffect(stopInputZoom, []);

  // Звук ошибки — у каждого toast.error портала (lib/sounds.ts).
  useEffect(() => installErrorSound(toast), []);

  // Service worker — только в прод-сборке: в дев-режиме он перехватывал бы
  // переходы и мешал HMR. Сбой регистрации не ломает админку, лишь отключает
  // установку как приложения.
  useEffect(() => {
    if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.warn("[pwa] service worker не зарегистрирован", error);
    });
  }, []);

  // Сменился вошедший человек (выход, вход, другой сотрудник) — кэш запросов
  // целиком в мусор. Иначе «Выход» оставлял пустой список клубов: меню ещё
  // на экране перезапрашивает студии уже без сессии, получает [] и держит
  // его (staleTime: Infinity) — после входа клубов нет до перезагрузки.
  // Сверяем id, а не событие: SIGNED_IN приходит и при возврате во вкладку.
  useEffect(() => {
    let userId: string | null | undefined;
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user.id ?? null;
      if (userId !== undefined && next !== userId) queryClient.clear();
      userId = next;
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <UpdateBanner />
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}

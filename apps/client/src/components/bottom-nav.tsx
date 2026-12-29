import { Link, useRouterState } from "@tanstack/react-router";
import {
  Home,
  CalendarMinimalistic,
  DumbbellLargeMinimalistic,
  User,
  MenuDots,
  Card,
  UsersGroupRounded,
  MapPointFavourite,
} from "@solar-icons/react";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { packMyMembershipsQuery } from "@/formats/packages/queries";
import { renewalNotice } from "@/formats/packages/renewal";
import { useAuth } from "@/hooks/use-auth";
import { tbilisiDate } from "@/lib/iso-date";
import { scrollPageToTop } from "@/lib/page-scroll";
import { IS_PACKAGES } from "@/lib/terms";
import { msg, useT } from "@/i18n";

type NavItem = {
  to: "/" | "/schedule" | "/club" | "/memberships";
  label: string;
  Icon: typeof Home;
  exact: boolean;
};

const mainItems: NavItem[] = [
  { to: "/", label: msg("Главное"), Icon: Home, exact: true },
  { to: "/schedule", label: msg("Бронь"), Icon: DumbbellLargeMinimalistic, exact: false },
  { to: "/club", label: msg("Клуб"), Icon: UsersGroupRounded, exact: false },
];

const moreItems = [
  { to: "/profile" as const, label: msg("Профиль"), Icon: User },
  { to: "/memberships" as const, label: msg("Абонементы"), Icon: Card },
];

// Пакетное приложение (решение владельца 2026-10-11): «Запись» (до
// 2026-12-28 — «Расписание») вместо «Брони», «Студия» вместо «Клуба», «Абонементы» — на месте «Ещё», «Профиль»
// — правой плиткой вместо ассистента (W).
const packagesItems: NavItem[] = [
  { to: "/", label: msg("Главное"), Icon: Home, exact: true },
  { to: "/schedule", label: msg("Запись"), Icon: CalendarMinimalistic, exact: false },
  { to: "/club", label: msg("Студия"), Icon: MapPointFavourite, exact: false },
  { to: "/memberships", label: msg("Абонементы"), Icon: Card, exact: false },
];

export function BottomNav() {
  return IS_PACKAGES ? <PackagesBottomNav /> : <SubscriptionBottomNav />;
}

/**
 * Пора продлить абонемент — зелёный кружок на «Абонементах» (решение
 * владельца 2026-12-29; условия — formats/packages/renewal.ts). Своего запроса
 * меню не делает (enabled: false): абонементы подгружает usePrefetchScreens,
 * здесь — только подписка на кэш.
 */
function useRenewalDue() {
  const { user } = useAuth();
  const { data } = useQuery({ ...packMyMembershipsQuery(user?.id ?? null), enabled: false });
  return !!user && !!data && renewalNotice(data, tbilisiDate()) !== null;
}

function PackagesBottomNav() {
  const renewalDue = useRenewalDue();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const activeIndex = packagesItems.findIndex(({ to, exact }) =>
    exact ? pathname === to : pathname === to || pathname.startsWith(`${to}/`),
  );
  // Подложка остаётся под последним разделом, пока открыт экран вне меню
  // («Профиль», «Уведомления»): гаснет на месте и оттуда же поедет дальше.
  const lastIndex = useRef(Math.max(activeIndex, 0));
  if (activeIndex >= 0) lastIndex.current = activeIndex;
  const profileActive = pathname === "/profile";

  return (
    <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center">
      <div className="pointer-events-auto w-full max-w-md px-3 pb-3">
        {/* items-stretch: плитка «Профиль» той же высоты, что плашка разделов,
            и с тем же скруглением. */}
        <div className="relative flex items-stretch gap-2">
          <div className="glass-dark nav-squircle relative flex-1 rounded-[26px] px-1.5 py-1.5">
            <ul className="relative grid grid-cols-4">
              {/* Розовая подложка — одна на меню и переезжает на выбранный
                  раздел (решение владельца 2026-11-27). Двигается transform'ом
                  на ширину ячейки — без замеров и без перерисовки. */}
              <li
                aria-hidden="true"
                className="nav-pill pointer-events-none absolute left-0 top-[5px] flex h-7 w-1/4 justify-center transition-transform duration-[420ms] ease-[cubic-bezier(0.34,1.3,0.64,1)]"
                style={{ transform: `translateX(${lastIndex.current * 100}%)` }}
              >
                <NavPill shown={activeIndex >= 0} />
              </li>
              {packagesItems.map(({ to, label, Icon, exact }) => (
                <li key={to}>
                  <Link
                    to={to}
                    activeOptions={{ exact }}
                    onClick={() => {
                      if (pathname === to) scrollPageToTop();
                    }}
                    className="relative flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl"
                  >
                    {({ isActive }) => (
                      <NavItemBody
                        Icon={Icon}
                        label={label}
                        active={isActive}
                        dot={to === "/memberships" && renewalDue}
                      />
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <Link
            to="/profile"
            onClick={() => {
              if (pathname === "/profile") scrollPageToTop();
            }}
            className="glass-dark nav-squircle relative flex w-[72px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-[26px]"
          >
            {({ isActive }) => (
              <>
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-[11px] flex h-7 justify-center"
                >
                  <NavPill shown={profileActive} />
                </span>
                <NavItemBody Icon={User} label={msg("Профиль")} active={isActive} />
              </>
            )}
          </Link>
        </div>
        <div className="h-[env(safe-area-inset-bottom)]" />
      </div>
    </nav>
  );
}

/** Розовая «пилюля» под иконкой выбранного раздела: проявляется и гаснет. */
function NavPill({ shown }: { shown: boolean }) {
  return (
    <span
      className={`nav-pill h-7 w-12 rounded-full bg-primary transition-[opacity,scale] duration-300 ease-out ${
        shown ? "scale-100 opacity-100" : "scale-50 opacity-0"
      }`}
    />
  );
}

/**
 * Иконка и подпись раздела. Активный — белая иконка на «пилюле» основного
 * цвета и белая подпись: розовый текст на тёмном стекле читался плохо
 * (решение владельца 2026-10-11). Сама «пилюля» — отдельный слой под
 * иконкой (NavPill), здесь только цвета.
 */
function NavItemBody({
  Icon,
  label,
  active,
  dot = false,
}: {
  Icon: typeof Home;
  label: string;
  active: boolean;
  /** Зелёный кружок в правом нижнем углу иконки — «пора продлить». */
  dot?: boolean;
}) {
  const t = useT();
  return (
    <>
      <span
        className={`relative flex h-7 w-12 items-center justify-center transition-[color,scale] duration-300 ${
          active ? "scale-105 text-primary-foreground" : "text-white/70"
        }`}
      >
        <Icon className="h-[22px] w-[22px]" weight="BoldDuotone" />
        {dot && (
          <span className="pop-in absolute bottom-0 right-[9px] h-3 w-3 rounded-full border-2 border-[#2A2B2F] bg-emerald-400">
            <span className="sr-only">{t("Пора продлить абонемент")}</span>
          </span>
        )}
      </span>
      <span
        className={`relative text-[11px] leading-4 transition duration-200 ${
          active ? "font-semibold text-white" : "font-medium text-white/70"
        }`}
      >
        {t(label)}
      </span>
    </>
  );
}

function SubscriptionBottomNav() {
  const t = useT();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLLIElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const moreActive = moreItems.some((i) => pathname.startsWith(i.to));

  useEffect(() => {
    setMoreOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (
        moreRef.current &&
        !moreRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setMoreOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [moreOpen]);

  return (
    <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center">
      <div className="pointer-events-auto w-full max-w-md px-3 pb-3">
        <div className="relative flex items-end gap-2">
          {/* Main glass tile with 4 sections */}
          <div className="glass-dark nav-squircle relative flex-1 rounded-3xl px-1.5 py-1.5">
            <ul className="grid grid-cols-4">
              {mainItems.map(({ to, label, Icon, exact }) => (
                <li key={to}>
                  <Link
                    to={to}
                    activeOptions={{ exact }}
                    onClick={() => {
                      if (pathname === to) scrollPageToTop();
                    }}
                    activeProps={{ className: "text-primary" }}
                    inactiveProps={{ className: "text-white/70" }}
                    className="flex h-14 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition active:bg-white/5"
                  >
                    <Icon className="h-6 w-6" weight="BoldDuotone" />
                    <span>{t(label)}</span>
                  </Link>
                </li>
              ))}

              <li ref={moreRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMoreOpen((v) => !v)}
                  aria-expanded={moreOpen}
                  aria-haspopup="menu"
                  className={`flex h-14 w-full flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-medium transition active:bg-white/5 ${
                    moreActive || moreOpen ? "text-primary" : "text-white/70"
                  }`}
                >
                  <MenuDots className="h-6 w-6" weight="BoldDuotone" />
                  <span>{t("Ещё")}</span>
                </button>
              </li>
            </ul>
          </div>

          {moreOpen && (
            <div
              ref={menuRef}
              role="menu"
              className="glass-dark absolute bottom-full right-[calc(0.5rem+68px)] mb-2 w-52 origin-bottom-right rounded-3xl p-1.5 animate-in fade-in zoom-in-95"
            >
              {moreItems.map(({ to, label, Icon }) => {
                const active = pathname.startsWith(to);
                return (
                  <Link
                    key={to}
                    to={to}
                    role="menuitem"
                    onClick={() => {
                      if (pathname === to) scrollPageToTop();
                    }}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition active:bg-white/10 ${
                      active ? "text-primary" : "text-white/90"
                    }`}
                  >
                    <Icon className="h-6 w-6" weight="BoldDuotone" />
                    <span>{t(label)}</span>
                  </Link>
                );
              })}
            </div>
          )}

          {/* Assistant tile (disabled) */}
          <button
            type="button"
            disabled
            aria-label={t("Ассистент (скоро)")}
            title={t("Скоро")}
            className="assistant-glow glass-dark nav-squircle flex h-[68px] w-[68px] shrink-0 items-center justify-center rounded-3xl text-white/70 cursor-not-allowed"
          >
            <span className="glow-orb" />
            <span className="relative z-10 flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-[15px] font-black leading-none">
              W
            </span>
          </button>
        </div>
        <div className="h-[env(safe-area-inset-bottom)]" />
      </div>
    </nav>
  );
}

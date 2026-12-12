import { useSyncExternalStore } from "react";
import { IS_PACKAGES } from "@/lib/terms";

/**
 * Новогодняя акция Lady Stretch (решение владельца 2026-12-10): 10–12
 * декабря 2026 — скидки до 45% на все абонементы; 2026-12-12 продлена ещё
 * на воскресенье, до конца 13 декабря (не все успели купить). Только пакетное
 * приложение. При первом открытии главной в эти дни — окно со снегом
 * (components/new-year-promo.tsx), после закрытия — полоска над профилем в
 * шапке главной; нажатие на неё снова открывает окно. Сроки — по Тбилиси
 * (UTC+4): после конца 13 декабря окно и полоска пропадают сами, без новой
 * выкладки.
 */
export const PROMO_STARTS_AT = Date.parse("2026-12-10T00:00:00+04:00");
export const PROMO_ENDS_AT = Date.parse("2026-12-14T00:00:00+04:00");

/**
 * Окно уже показывали на этом телефоне — дальше только полоска. Ключ новый
 * после продления: окно с новостью «продлили до 13 декабря» видят ещё раз все.
 */
const SEEN_KEY = "ny-promo-2026-ext:seen";

export function isPromoActive(now: number = Date.now()): boolean {
  return IS_PACKAGES && now >= PROMO_STARTS_AT && now < PROMO_ENDS_AT;
}

/** Ссылка «Написать» студии — WhatsApp? (wa.me, api.whatsapp.com). */
export function isWhatsAppUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host === "wa.me" || host.endsWith("whatsapp.com");
  } catch {
    return false;
  }
}

/** Чат WhatsApp с готовым первым сообщением (прежний text в ссылке заменяется). */
export function whatsAppWithText(url: string, text: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set("text", text);
    return u.toString();
  } catch {
    return url;
  }
}

type PromoState = { active: boolean; seen: boolean; open: boolean };

const SERVER_STATE: PromoState = { active: false, seen: true, open: false };
let state: PromoState | null = null;
const listeners = new Set<() => void>();

function readSeen(): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    // Хранилище недоступно (приватный режим) — окно не навязываем каждый раз.
    return true;
  }
}

function current(): PromoState {
  if (!state) state = { active: isPromoActive(), seen: readSeen(), open: false };
  // Акция кончилась, пока приложение открыто, — окно и полоска уходят.
  if (state.active && !isPromoActive()) state = { ...state, active: false, open: false };
  return state;
}

function set(next: Partial<PromoState>) {
  state = { ...current(), ...next };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Состояние акции; на сервере — «нет акции» (иначе гидратация разойдётся). */
export function usePromoState(): PromoState {
  return useSyncExternalStore(subscribe, current, () => SERVER_STATE);
}

export function openPromo() {
  if (current().active) set({ open: true });
}

export function closePromo() {
  try {
    window.localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // не страшно: покажется ещё раз
  }
  set({ open: false, seen: true });
}

/** Окно акции открыто или вот-вот откроется — NPS-опрос ждёт. */
export function promoHoldsScreen(s: PromoState): boolean {
  return s.active && (s.open || !s.seen);
}

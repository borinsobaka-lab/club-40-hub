import { useEffect, useState } from "react";

import { msg } from "@/i18n";

/**
 * Приветствие на главной по времени суток (решение владельца 2026-12-29,
 * вместо аватарки). Ночью — нейтральное: «Доброй ночи» по-русски — прощание.
 * Время — телефона клиента.
 */
export function greetingFor(hour: number) {
  if (hour >= 5 && hour < 12) return msg("Доброе утро");
  if (hour >= 12 && hour < 18) return msg("Добрый день");
  if (hour >= 18 && hour < 23) return msg("Добрый вечер");
  return msg("Здравствуйте");
}

/** Приложение держат открытым часами — при возвращении в него сверяем время. */
export function useGreeting() {
  const [greeting, setGreeting] = useState(() => greetingFor(new Date().getHours()));
  useEffect(() => {
    const update = () => setGreeting(greetingFor(new Date().getHours()));
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  return greeting;
}

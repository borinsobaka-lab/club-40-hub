import { useEffect, useState } from "react";
import { isWinterSeason } from "@/lib/winter-season";

/**
 * Новогодний сезон (`isWinterSeason`) — только в браузере, после монтирования:
 * сервер новогодние слои не рисует, гидратация не расходится.
 */
export function useWinterSeason() {
  const [season, setSeason] = useState(false);
  useEffect(() => setSeason(isWinterSeason(new Date())), []);
  return season;
}

import { createHash } from "node:crypto";

/** Детерминированный генератор: каждый пересбор — те же люди и те же суммы. */
let state = 20260101;
export function rnd() {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const chance = (p: number) => rnd() < p;
export const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
export const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
export function weighted<T>(items: readonly (readonly [T, number])[]): T {
  let r = rnd() * items.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of items) if ((r -= w) <= 0) return v;
  return items[items.length - 1][0];
}
export function shuffle<T>(a: readonly T[]): T[] {
  const x = [...a];
  for (let i = x.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [x[i], x[j]] = [x[j], x[i]];
  }
  return x;
}
export function uuid() {
  const h = Array.from({ length: 32 }, () => Math.floor(rnd() * 16).toString(16));
  h[12] = "4";
  h[16] = "89ab"[Math.floor(rnd() * 4)];
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
/** Постоянный id по имени — на него ссылается шлюз и ссылки. */
export function fixedId(name: string) {
  const h = createHash("md5").update(`demo:${name}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`;
}

/** Дни — от сегодня (по Тбилиси, как функции базы): 0 — сегодня, −1 — вчера. */
const OFFSET = 4 * 3600_000;
export const NOW = Date.now();
const TODAY = Math.floor((NOW + OFFSET) / 86400_000);
export const day = (d: number) => new Date((TODAY + d) * 86400_000).toISOString().slice(0, 10);
export const weekday = (d: number) => new Date((TODAY + d) * 86400_000).getUTCDay();
export const month = (d: number) => new Date((TODAY + d) * 86400_000).getUTCMonth() + 1;
export const dayMs = (d: number, minutes: number) => (TODAY + d) * 86400_000 - OFFSET + minutes * 60_000;
export const at = (d: number, minutes: number) => new Date(dayMs(d, minutes)).toISOString();
/** Момент в прошлом: сегодняшние события не позже «сейчас». */
export const past = (d: number, minutes: number) =>
  new Date(Math.min(dayMs(d, minutes), NOW - int(3, 50) * 60_000)).toISOString();
export const offsetOf = (iso: string) => Math.round(Date.parse(iso) / 86400_000) - TODAY;

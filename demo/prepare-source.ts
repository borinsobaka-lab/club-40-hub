/**
 * Готовит КОПИЮ приложения к демо-сборке: рубли вместо лари, вымышленный бренд,
 * российские телефоны, русский язык, адрес Supabase — тот же хост, что открыт.
 * Исходники в apps/ не меняются — боевые сборки о демо ничего не знают.
 *
 *   bun demo/prepare-source.ts <папка копии> <admin|client>
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync, rmSync, copyFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { BRAND, demoText } from "./text";

const [dir, app] = process.argv.slice(2);
if (!dir || (app !== "admin" && app !== "client")) throw new Error("папка и admin|client");
if (resolve(dir) === resolve(import.meta.dir, "..", "apps", app)) throw new Error("нужна копия, не apps/");

function walk(d: string): string[] {
  return readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Общие замены — по всем файлам кода. */
for (const file of walk(join(dir, "src"))) {
  if (!/\.(ts|tsx|css|json)$/.test(file) || file.includes(".test.")) continue;
  const src = readFileSync(file, "utf8");
  const out = demoText(src).replaceAll('currency: "GEL"', 'currency: "RUB"');
  if (out !== src) writeFileSync(file, out);
}

/** Точечная правка: текст обязан найтись, иначе сборка падает — а не выходит с лари. */
function patch(file: string, pairs: [string | RegExp, string][]) {
  const path = join(dir, file);
  let src = readFileSync(path, "utf8");
  for (const [from, to] of pairs) {
    const next = src.replace(from as string, to);
    if (next === src) throw new Error(`${file}: не нашлось «${from}»`);
    src = next;
  }
  writeFileSync(path, src);
}

// Один контейнер и на приложение, и на «Supabase» — адрес берём у открытой
// страницы; на сервере (SSR) — шлюз внутри контейнера.
const ORIGIN = `(typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1:3000")`;

if (app === "admin") {
  patch("src/integrations/supabase/env.ts", [
    [`import.meta.env.VITE_SUPABASE_URL ?? ""`, ORIGIN],
  ]);
  // Скриншоты нужны круглый год — без новогодней полосы.
  patch("src/lib/winter-season.ts", [[/return month === 11 [^;]+;/, "return month > 99;"]]);
  // Языки: русский и английский, без грузинского; банки — российские.
  patch("src/lib/content-i18n.ts", [
    [`TranslatedLang[] = ["en", "ka"]`, `TranslatedLang[] = ["en"]`],
    [/\n\s*\{ value: "ka"[^\n]*/, ""],
  ]);
  patch("src/lib/scripts/logic.ts", [[/\n\s*\{ key: "ka"[^\n]*/, ""]]);
  patch("src/components/scripts/call-editor.tsx", [[`"Скрыть EN и GE" : "Текст на EN и GE"`, `"Скрыть EN" : "Текст на EN"`]]);
  patch("src/routes/_authenticated/push-triggers.tsx", [[`(["en", "ka"] as const)`, `(["en"] as const)`]]);
  patch("src/lib/staff-directory.ts", [
    [`label: "Bank of Georgia", short: "BOG"`, `label: "Сбер", short: "Сбер"`],
    [`label: "TBC", short: "TBC"`, `label: "Т-Банк", short: "Т-Банк"`],
    [`label: "Credo", short: "Credo"`, `label: "Альфа-Банк", short: "Альфа"`],
  ]);
  patch("src/lib/contacts.ts", [
    [`DEFAULT_PHONE_COUNTRY: CountryCode = "GE"`, `DEFAULT_PHONE_COUNTRY: CountryCode = "RU"`],
    [`["GE", "RU",`, `["RU",`],
  ]);
} else {
  patch("src/integrations/supabase/client.ts", [
    [`import.meta.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL`, ORIGIN],
  ]);
  // Демо открывается прямо в браузере, без инструкции по установке.
  patch("src/routes/__root.tsx", [[/const INSTALL_GATE =[\s\S]*?;/, "const INSTALL_GATE = false as boolean;"]]);
  patch("src/components/snowfall.tsx", [["return m === 11 || m === 0 || m === 1;", "return m > 99;"]]);
  // Плашка про ограничения Instagram — новость настоящей студии, не демо.
  patch("src/routes/index.tsx", [["<InstagramNoticePlate />", "{null}"]]);
  patch("src/components/instagram-notice.tsx", [
    [/const TELEGRAM_URL = "[^"]*"/, 'const TELEGRAM_URL = "https://example.com/"'],
  ]);
  patch("src/i18n/locales.ts", [
    [`DEFAULT_LOCALE: Locale = "en"`, `DEFAULT_LOCALE: Locale = "ru"`],
    [/\n\s*\{ code: "ka", name[^\n]*/, ""],
  ]);
  patch("src/lib/phone.ts", [
    [`DEFAULT_DIAL_CODE = "995"`, `DEFAULT_DIAL_CODE = "7"`],
    [`"995": "XXX XX XX XX",`, `"7": "XXX XXX XX XX",`],
  ]);
  // Настоящие ИП, телефоны и почта из политики в демо не попадают.
  patch("src/lib/legal.ts", [[/= IS_PACKAGES\s*\? \{[\s\S]*?\}\s*: null;/, "= null;"]]);
  copyFileSync(join(import.meta.dir, "assets/logo.svg"), join(dir, "src/assets/packages-logo.svg"));
}
for (const icon of ["favicon-32.png", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]) {
  copyFileSync(join(import.meta.dir, "assets/icons", icon), join(dir, "public", icon));
}
for (const f of ["manifest.webmanifest", "offline.html"]) {
  const p = join(dir, "public", f);
  if (existsSync(p)) writeFileSync(p, demoText(readFileSync(p, "utf8")));
}
rmSync(join(dir, "public/favicon.ico"), { force: true });
rmSync(join(dir, ".env"), { force: true });
console.log(`${app}: копия готова к демо-сборке (${BRAND})`);

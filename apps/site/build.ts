/**
 * Сборка сайта: `bun build.ts` → dist/ (готовый сайт, адреса как на Тильде:
 * английский в корне, русский в /ru) и preview/ (всё одним файлом для
 * временной ссылки, закрыто от поисковиков).
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { LINKS, PHONE, STUDIOS } from "./src/content";
import { BODY, KEYS, META, footer, header, type Ctx, type Key, type Lang } from "./src/pages";

const ROOT = import.meta.dir;
const SITE = "https://lady-stretch.one";
const src = (f: string) => readFileSync(join(ROOT, "src", f), "utf8");
const css = src("styles.css");
const path = (k: Key, l: Lang) => "/" + [l === "ru" ? "ru" : "", k].filter(Boolean).join("/");
const i = (l: Lang) => (l === "ru" ? 0 : 1);
const save = (f: string, s: string) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, s); };
for (const out of ["dist", "preview"]) {
  rmSync(join(ROOT, out), { recursive: true, force: true });
  for (const d of ["img", "fonts"]) cpSync(join(ROOT, "src", d), join(ROOT, out, d), { recursive: true });
}

// --- Готовый сайт ---
const business = (l: Lang) => JSON.stringify({ "@context": "https://schema.org", "@graph": STUDIOS.map((x) => ({
  "@type": "ExerciseGym", name: `Lady Stretch, ${x.street[i(l)]}`, url: SITE + path("studios", l) + "#" + x.id, image: `${SITE}/img/og.jpg`,
  telephone: PHONE, hasMap: x.map, sameAs: [LINKS.instagram, LINKS.facebook], openingHours: "Mo-Su 09:00-21:00",
  address: { "@type": "PostalAddress", streetAddress: x.full[i(l)], addressLocality: l === "ru" ? "Тбилиси" : "Tbilisi", addressCountry: "GE" } })) });
save(join(ROOT, "dist/styles.css"), css.replace(/url\((fonts|img)\//g, "url(/$1/"));
save(join(ROOT, "dist/script.js"), src("script.js"));
for (const lang of ["ru", "en"] as Lang[]) for (const key of KEYS) {
  const c: Ctx = { lang, asset: "/", id: (a) => a, url: (k, a, l = lang) => path(k, l) + (a ? "#" + a : "") };
  const m = META[key];
  save(join(ROOT, "dist", path(key, lang), "index.html"), `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${m.title[i(lang)]}</title>
<meta name="description" content="${m.desc[i(lang)]}"><meta name="theme-color" content="#1d1120"><link rel="canonical" href="${SITE + path(key, lang)}">
<link rel="alternate" hreflang="ru" href="${SITE + path(key, "ru")}"><link rel="alternate" hreflang="en" href="${SITE + path(key, "en")}"><link rel="alternate" hreflang="x-default" href="${SITE + path(key, "en")}">
<meta property="og:type" content="website"><meta property="og:title" content="${m.title[i(lang)]}"><meta property="og:description" content="${m.desc[i(lang)]}"><meta property="og:image" content="${SITE}/img/og.jpg">
<link rel="stylesheet" href="/styles.css">${key === "" || key === "studios" ? `<script type="application/ld+json">${business(lang)}</script>` : ""}</head>
<body>${header(c, key)}<main>${BODY[key](c)}</main>${footer(c)}<script src="/script.js"></script></body></html>`);
}
save(join(ROOT, "dist/robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
save(join(ROOT, "dist/sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${(["en", "ru"] as Lang[]).flatMap((l) => KEYS.map((k) => `<url><loc>${SITE + path(k, l)}</loc></url>`)).join("")}</urlset>`);

// --- Предпросмотр ---
const vid = (k: Key, l: Lang) => `${l}-${k || "home"}`;
const views = (["ru", "en"] as Lang[]).flatMap((lang) => KEYS.map((key) => {
  const c: Ctx = { lang, asset: "", id: (a) => `${vid(key, lang)}-${a}`, url: (k, a, l = lang) => "#" + vid(k, l) + (a ? "-" + a : "") };
  return `<div class="view" id="${vid(key, lang)}" lang="${lang}"${lang === "ru" && key === "" ? "" : " hidden"}>\n${header(c, key)}<main>${BODY[key](c)}</main>${footer(c)}</div>`;
}));
// Шрифты и логотип вшиваются: из закрытого кадра предпросмотра файлами они могут не загрузиться.
const inline = css.replace(/url\(((?:fonts|img)\/[^)]+)\)/g, (_, f: string) =>
  `url(data:${f.endsWith("svg") ? "image/svg+xml" : "font/woff2"};base64,${readFileSync(join(ROOT, "src", f)).toString("base64")})`);
save(join(ROOT, "preview/styles.css"), inline);
rmSync(join(ROOT, "preview/fonts"), { recursive: true });
save(join(ROOT, "preview/index.html"), `<!DOCTYPE html>
<html lang="ru"><head><meta charset="utf-8"><title>Сайт Lady Stretch</title>
<meta name="claude:search" content="Предпросмотр нового сайта студий растяжки Lady Stretch в Тбилиси: главная, о нас, тренировки, студии и контакты на русском и английском. Крупные фотографии, матовое стекло поверх них, закреплённая полупрозрачная шапка, заголовки с буквами, которые растягиваются до края. Фиолетовый гамаков и розовый неон. Website preview for a stretching studio.">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><link rel="stylesheet" href="styles.css"></head>
<body>${views.join("\n")}<script>${src("script.js")}${src("preview.js")}</script></body></html>`);
console.log("dist/ и preview/ готовы");

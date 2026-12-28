import { ICONS } from "./icons";
import { AMENITIES, CORPORATE, DIRS, FAQ, JOBS, LINKS, MAIL, MORE_DIRS, PHONE, STORY, STUDIOS, TRIAL, WA, type T } from "./content";

export type Lang = "ru" | "en";
export type Key = "" | "about" | "training" | "studios" | "contacts";
export type Ctx = {
  lang: Lang;
  /** Адрес страницы (и места на ней). */
  url: (key: Key, anchor?: string, lang?: Lang) => string;
  /** id элемента: в предпросмотре все страницы в одном файле, id различаются. */
  id: (anchor: string) => string;
  asset: string;
};
export const KEYS: Key[] = ["", "about", "training", "studios", "contacts"];

export const META: Record<Key, { title: T; desc: T; nav: T }> = {
  "": { nav: ["Главная", "Home"], title: ["Lady Stretch: студии растяжки и аэростретчинга в Тбилиси", "Lady Stretch: stretching and aero stretching studios in Tbilisi"], desc: ["Три студии растяжки для девушек в Тбилиси: стретчинг, аэростретчинг в гамаках, пилатес, здоровая спина. Небольшие группы, любой уровень. Пробное занятие 14 ₾.", "Three stretching studios for women in Tbilisi: stretching, aero stretching in hammocks, Pilates, healthy back. Small groups, all levels. Trial class 14 ₾."] },
  about: { nav: ["О нас", "About"], title: ["О студиях Lady Stretch в Тбилиси", "About Lady Stretch in Tbilisi"], desc: ["Как Lady Stretch выросла от одной студии в Ваке до трёх студий и сообщества девушек, которых объединяет движение.", "How Lady Stretch grew from one studio in Vake to three studios and a community of women who love to move."] },
  training: { nav: ["Тренировки", "Classes"], title: ["Тренировки: стретчинг, аэростретчинг, пилатес в Тбилиси | Lady Stretch", "Classes: stretching, aero stretching, Pilates in Tbilisi | Lady Stretch"], desc: ["Двенадцать направлений Lady Stretch: классическая растяжка, аэростретчинг в гамаках, растяжка с подкачкой, здоровая спина, пилатес, йога, барре и TRX.", "Twelve kinds of class at Lady Stretch: classic stretching, aero stretching in hammocks, toning, healthy back, Pilates, yoga, barre and TRX."] },
  studios: { nav: ["Студии", "Studios"], title: ["Адреса студий Lady Stretch в Тбилиси: Ваке и Сабуртало", "Lady Stretch studios in Tbilisi: Vake and Saburtalo"], desc: ["Три студии: проспект Чавчавадзе, 51 и улица Палиашвили, 11а в Ваке, улица Нуцубидзе, 125а в Сабуртало.", "Three studios: 51 Chavchavadze Avenue and 11a Paliashvili Street in Vake, 125a Nutsubidze Street in Saburtalo."] },
  contacts: { nav: ["Контакты", "Contacts"], title: ["Контакты Lady Stretch в Тбилиси", "Contact Lady Stretch in Tbilisi"], desc: ["Телефон, WhatsApp, Messenger и адреса студий Lady Stretch. Занятия для компаний и работа в студии.", "Phone, WhatsApp, Messenger and addresses of the Lady Stretch studios. Corporate classes and jobs."] },
};


const ext = `target="_blank" rel="noopener"`;
const wa = (text: string) => `https://wa.me/${WA}?text=${encodeURIComponent(text)}`;
const icon = (n: keyof typeof ICONS, cls = "") => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke-width="1.5" aria-hidden="true">${ICONS[n]}</svg>`;
/** Плавающие розовые огоньки на графите, как в шапке приложения. */
const LIGHTS = `<div class="lights" aria-hidden="true">${"<i></i>".repeat(8)}</div>`;

function kit(c: Ctx) {
  const t = (v: T) => v[c.lang === "ru" ? 0 : 1];
  const s = (ru: string, en: string) => (c.lang === "ru" ? ru : en);
  const img = (n: string, alt = "", o: { pos?: string; eager?: boolean } = {}) =>
    `<img src="${c.asset}img/${n}.webp" alt="${alt}"${o.eager ? ' fetchpriority="high"' : ' loading="lazy"'}${o.pos ? ` style="object-position:${o.pos}"` : ""}>`;
  return { t, s, img };
}

/**
 * Страница устроена как экран приложения: графитовый верх с огоньками стоит на
 * месте, белый лист со скруглённым краем наезжает на него при прокрутке.
 */
const page = (image: string, title: string, under: string, sheet: string, home = false) =>
  `<section class="top${home ? " home" : ""}"><div class="pic">${image}</div>${LIGHTS}<div class="in"><h1>${title}</h1>${under}</div></section><div class="sheet">${sheet}</div>`;

const field = (id: string, label: string, options: string[], line: string) =>
  `<label class="field" for="${id}"><span>${label}</span><select id="${id}" name="${id}" data-line="${line}">${options.map((o) => `<option>${o}</option>`).join("")}</select>${icon("down")}</label>`;

/** Пробное: выбор превращается в готовое сообщение WhatsApp (script.js). */
function trial(c: Ctx, p: string) {
  const { t, s, img } = kit(c);
  const hi = s("Здравствуйте! Хочу записаться на пробное занятие.", "Hello! I'd like to book a trial class.");
  return `<section class="block dark trial" id="${c.id("trial")}"><div class="pic">${img("t-aero", "", { pos: "70% 50%" })}</div>${LIGHTS}<div class="in duo"><div><h2>${s("Пробное занятие за", "Trial class for")} ${TRIAL}</h2>
<p class="lead">${s("Выберите, что хочется попробовать. Администратор подберёт время и ответит на вопросы.", "Choose what you'd like to try. The administrator will find you a time and answer your questions.")}</p></div>
<form class="panel" data-hi="${hi}">${field(p + "-dir", s("Направление", "Class"), [s("помогите выбрать", "help me choose"), ...[...DIRS, ...MORE_DIRS].map((d) => t(d.name))], s("Направление:", "Class:"))}${field(p + "-studio", s("Студия", "Studio"), STUDIOS.map((x) => t(x.street)), s("Студия:", "Studio:"))}
<a class="btn" data-send href="${wa(hi)}" ${ext}>${s("Записаться в WhatsApp", "Book on WhatsApp")}</a><a class="btn line" href="${LINKS.messenger}" ${ext}>${s("Написать в Messenger", "Write on Messenger")}</a><p class="hint">${s("Откроется чат с готовым сообщением, останется отправить.", "A chat opens with the message ready to send.")}</p></form></div></section>`;
}

/** Экран «Запись» приложения, нарисован разметкой. */
function phone(c: Ctx) {
  const { s } = kit(c);
  const rows: [string, string, string, string, boolean][] = [
    ["10:00", s("Классическая растяжка", "Classic stretching"), s("Чавчавадзе, 51", "51 Chavchavadze"), "#f2a65a", false],
    ["12:00", s("Аэростретчинг", "Aero stretching"), s("Нуцубидзе, 125а", "125a Nutsubidze"), "#9b6dd6", true],
    ["18:00", s("Пилатес", "Pilates"), s("Палиашвили, 11а", "11a Paliashvili"), "#5bb8a6", false],
  ];
  const tabs: [keyof typeof ICONS, string][] = [["home", s("Главное", "Home")], ["cal", s("Запись", "Book")], ["pin", s("Студия", "Studio")], ["card", s("Абонементы", "Plans")]];
  return `<div class="phone" role="img" aria-label="${s("Экран записи в приложении", "Booking screen in the app")}">${LIGHTS}<div class="p-top"><b>${s("Запись", "Booking")}</b><span>${s("Тренировки, массаж и диагностика", "Classes, massage and check-ups")}</span></div>
<div class="p-sheet"><div class="days">${s("пн вт ср чт пт", "Mon Tue Wed Thu Fri").split(" ").map((d, i) => `<i${i === 1 ? ' class="on"' : ""}>${d}<b>${12 + i}</b></i>`).join("")}</div>
${rows.map(([h, n, a, color, on]) => `<div class="slot" style="--c:${color}"><time>${h}<small>${s("50 мин", "50 min")}</small></time><div>${n}<small>${a}</small><em${on ? ' class="on"' : ""}>${icon(on ? "check" : "group")}${on ? s("Вы записаны", "You're booked") : s("Есть места", "Places left")}</em></div></div>`).join("")}</div>
<div class="p-nav">${tabs.map(([i, l], n) => `<span${n === 1 ? ' class="on"' : ""}><i>${icon(i)}</i>${l}</span>`).join("")}</div></div>`;
}

function app(c: Ctx) {
  const { s } = kit(c);
  const list = [
    s("Расписание всех трёх студий и свободные места", "The timetable for all three studios, with free places"),
    s("Запись и отмена в любой момент", "Book and cancel at any moment"),
    s("Остаток занятий в абонементе", "Classes left on your membership"),
    s("Запись на массаж", "Massage booking"),
  ];
  return `<section class="block app"><div class="in duo"><div><h2>${s("Дальше всё в приложении", "Everything else is in the app")}</h2>
<ul class="ticks">${list.map((x) => `<li>${icon("check")}${x}</li>`).join("")}</ul><div class="cta"><a class="btn" href="${LINKS.app}" ${ext}>${s("Открыть приложение", "Open the app")}</a></div></div>${phone(c)}</div></section>`;
}

/** Карточки как в расписании приложения; рядом открывается фото выбранного направления. */
function dirList(c: Ctx) {
  const { t, s, img } = kit(c);
  return `<ul class="dirs">${DIRS.map((d, i) => `<li${i ? "" : ' class="on"'}><a href="${c.url("training", d.id)}"><span class="row"><b>${t(d.name)}</b><small>${t(d.short)}</small></span><figure>${img(d.img!, "", { pos: d.pos })}<figcaption>${t(d.focus)}</figcaption></figure></a></li>`).join("")}</ul>
<div class="chips"><span>${s("И ещё:", "Also:")}</span>${MORE_DIRS.map((d) => `<a href="${c.url("training", "more")}">${t(d.name)}</a>`).join("")}</div>`;
}

const split = (c: Ctx) => {
  const { t, img } = kit(c);
  return `<div class="split">${STUDIOS.map((x) => `<a href="${c.url("studios", x.id)}">${img(x.photos[0], t(x.full))}<div><b>${t(x.street)}</b><p>${t(x.area)}. ${t(x.near)}</p></div></a>`).join("")}</div>`;
};

const tiles = (c: Ctx) => {
  const { s } = kit(c);
  return `<dl class="tiles"><div><dt>3&nbsp;500+</dt><dd>${s("девушек пришли к нам", "women have come to us")}</dd></div><div><dt>45&nbsp;000</dt><dd>${s("раз они были на тренировках", "class visits together")}</dd></div><div class="wide"><dt>${s("Октябрь 2023", "October 2023")}</dt><dd>${s("открыли первую студию", "our first studio opened")}</dd></div></dl>`;
};

const home = (c: Ctx) => {
  const { t, s, img } = kit(c);
  const facts: [keyof typeof ICONS, T, T][] = [
    ["group", ["Небольшие группы", "Small groups"], ["От 6 человек в гамаках до 12 в большом зале. Тренер видит каждую.", "From 6 people in hammocks to 12 in the large hall. The trainer sees everyone."]],
    ["medal", ["Свои тренеры", "Our own trainers"], ["Прошли обучение в учебном центре Lady Stretch: анатомия, техника, мотивация.", "Trained at the Lady Stretch training centre in anatomy, technique and motivation."]],
    ["heart", ["Без оценок", "No judgment"], ["Здесь радуются вашему прогрессу, каким бы он ни был.", "We are happy about your progress, whatever it looks like."]],
    ["clock", ["Строго 50 минут", "Exactly 50 minutes"], ["Начинаем и заканчиваем по расписанию, чтобы вы успели всё остальное.", "We start and finish on time, so the rest of your day fits in."]],
  ];
  return page(img("hero", s("Тренировка в студии с розовым неоном", "Class in a studio with pink neon light"), { eager: true, pos: "50% 22%" }), s("Место, где можно побыть собой", "A place to be yourself"),
    `<p class="lead">${s("Студии растяжки для девушек в Тбилиси. Двенадцать направлений, от классической растяжки до гамаков.", "Stretching studios for women in Tbilisi. Twelve kinds of class, from classic stretching to hammocks.")}</p>
<div class="cta"><a class="btn" href="${c.url("", "trial")}">${s("Пробное занятие", "Trial class")} ${TRIAL}</a><a class="btn clear" href="${LINKS.app}" ${ext}>${s("Открыть приложение", "Open the app")}</a></div>
<nav class="quick" aria-label="${s("Студии", "Studios")}">${STUDIOS.map((x) => `<a href="${c.url("studios", x.id)}">${icon("pin")}<span>${t(x.street)}<small>${t(x.area)}</small></span></a>`).join("")}</nav>`,
    `<section class="block" id="${c.id("directions")}"><div class="in"><h2>${s("Чем у нас занимаются", "What we do here")}</h2>${dirList(c)}</div></section>
<section class="block"><div class="in duo"><div class="ph wide">${img("neon", s("Тренировка в зале с неоновой подсветкой", "Class in a neon-lit studio"), { pos: "30% 40%" })}</div><div><h2>${s("Забудьте о скучных тренировках", "Forget boring workouts")}</h2><ul class="facts">${facts.map(([i, h, p]) => `<li><i class="tile">${icon(i)}</i><div><h3>${t(h)}</h3><p>${t(p)}</p></div></li>`).join("")}</ul></div></div></section>
${trial(c, c.lang + "h")}
<section class="block"><div class="in"><h2>${s("Три студии, один абонемент", "Three studios, one membership")}</h2>${split(c)}</div></section>
${app(c)}
<section class="block"><div class="in duo flip"><div class="ph tall">${img("floor", s("Девушки на тренировке", "Women in class"), { pos: "50% 62%" })}</div><div><h2>${s("Как мы росли", "How we grew")}</h2>
<p class="lead">${s("Всё началось с одной небольшой студии в Ваке. Сегодня это три студии, массажный кабинет и сообщество девушек, которых объединяет движение.", "It all started with one small studio in Vake. Today it is three studios, a massage room and a community of women who love to move.")}</p>${tiles(c)}
<div class="cta"><a class="btn line" href="${c.url("about")}">${s("Наша история", "Our story")}</a></div></div></div></section>
<section class="block"><div class="in duo"><div class="pair"><div class="ph">${img("massage", s("Массажный кабинет", "Massage room"))}</div><div class="ph">${img("massage2", s("Массажный кабинет", "Massage room"))}</div></div><div><h2>${s("Массажный кабинет NEBA", "NEBA massage room")}</h2><p class="lead">${s("Место, где можно замедлиться и восстановить силы после тренировки или просто долгого дня.", "A place to slow down and recover after a class, or simply after a long day.")}</p><div class="cta"><a class="btn" href="${LINKS.massage}" ${ext}>${s("Записаться на массаж", "Book a massage")}</a></div></div></div></section>
<section class="block"><div class="in faq"><h2>${s("Частые вопросы", "Common questions")}</h2><div>${FAQ.map((f, i) => `<details${i ? "" : " open"}><summary>${t(f.q)}${icon("down")}</summary><p>${t(f.a)}</p></details>`).join("")}</div></div></section>`, true);
};

const about = (c: Ctx) => {
  const { t, s, img } = kit(c);
  const why: [keyof typeof ICONS, T, T][] = [
    ["gym", ["Нагрузка под вас", "A load that fits you"], ["Тренер учитывает ваши цели, подготовку и особенности. Новичкам не страшно, опытным не скучно.", "The trainer considers your goals, level and body. Beginners feel safe, and experienced athletes stay challenged."]],
    ["heart", ["Никакого осуждения", "No judgment"], ["Каждая клиентка важна. Мы создаём атмосферу, где можно быть собой.", "Every client matters. We keep an atmosphere where you can be yourself."]],
    ["group", ["Поддержка группы", "A supportive group"], ["Участницы мотивируют друг друга, делятся успехами и вместе радуются каждому шагу.", "Members motivate each other, share their wins and celebrate every step together."]],
    ["cal", ["Разные тренировки", "Variety"], ["Мы сочетаем разные методики, поэтому занятия не повторяются, а тело развивается равномерно.", "We combine different methods, so classes don't repeat and the body develops evenly."]],
  ];
  return page(img("team", s("Девушки Lady Stretch в зале с гамаками", "Lady Stretch women in the hammock hall"), { eager: true, pos: "50% 47%" }), s("Всё началось с одной студии в Ваке", "It all began with one studio in Vake"),
    `<p class="lead">${s("Сегодня у Lady Stretch три студии в Тбилиси и сообщество девушек, которых объединяет любовь к движению и заботе о себе.", "Today Lady Stretch has three studios in Tbilisi and a community of women who love to move and take care of themselves.")}</p>`,
    `<section class="block"><div class="in story-in"><div class="side"><h2>${s("Как мы росли", "How we grew")}</h2>${tiles(c)}</div><ol class="story">${STORY.map((x) => `<li><span class="when">${t(x.when)}</span><h3>${t(x.title)}</h3>${x.text.map((p) => `<p>${t(p)}</p>`).join("")}<div class="ph">${img(x.img, t(x.title), { pos: "50% 60%" })}</div></li>`).join("")}</ol></div></section>
<section class="block"><div class="in duo"><div class="ph tall">${img("trainer", s("Тренер помогает на занятии", "Trainer helping in class"))}</div><div><h2>${s("Тренер занимается с каждой", "The trainer works with everyone")}</h2><ul class="facts">${why.map(([i, h, p]) => `<li><i class="tile">${icon(i)}</i><div><h3>${t(h)}</h3><p>${t(p)}</p></div></li>`).join("")}</ul></div></div></section>
<section class="block"><div class="in duo flip"><div class="ph wide">${img("community", s("Групповая тренировка", "Group class"))}</div><div><h2>${s("Жизнь студий в Instagram", "Studio life on Instagram")}</h2><p class="lead">${s("Растяжка, забота о теле и то, что обычно остаётся за кадром.", "Stretching, body care and what usually stays behind the scenes.")}</p><div class="cta"><a class="btn" href="${LINKS.instagram}" ${ext}>@ladystretch_tbilisi</a></div></div></div></section>
${trial(c, c.lang + "a")}`);
};

const training = (c: Ctx) => {
  const { t, s, img } = kit(c);
  return page(img("t-aero", s("Аэростретчинг", "Aero stretching"), { eager: true, pos: "70% 30%" }), s("Двенадцать направлений для любого уровня", "Twelve classes for every level"),
    `<p class="lead">${s("Вы не привязаны к группе и времени: приходите на то занятие, которое подходит сегодня.", "You aren't tied to one group or time: come to whichever class suits you today.")}</p><div class="cta"><a class="btn" href="${c.url("training", "trial")}">${s("Пробное занятие", "Trial class")} ${TRIAL}</a></div>`,
    `<nav class="tabs" aria-label="${s("Направления", "Classes")}"><div>${[...DIRS.map((d) => [d.id, t(d.name)]), ["more", s("Ещё шесть", "Six more")]].map(([id, n]) => `<a href="${c.url("training", id)}" data-to="${c.id(id)}">${n}</a>`).join("")}<i class="bar"></i></div></nav>
${DIRS.map((d, i) => `<section class="block trs" id="${c.id(d.id)}"><div class="in duo${i % 2 ? " flip" : ""}"><div class="ph wide">${img(d.big!, t(d.name), { pos: d.pos })}</div><div><h2>${t(d.name)}</h2><p class="focus">${t(d.focus)}</p><p>${t(d.text)}</p><div class="cta"><a class="btn line" href="${wa(s("Здравствуйте! Хочу записаться на пробное занятие. Направление: ", "Hello! I'd like to book a trial class: ") + t(d.name))}" ${ext}>${s("Попробовать", "Try it")}</a></div></div></div></section>`).join("")}
<section class="block trs" id="${c.id("more")}"><div class="in"><h2>${s("Ещё шесть направлений", "Six more classes")}</h2><ul class="cards">${MORE_DIRS.map((d) => `<li><h3>${t(d.name)}</h3><p>${t(d.text)}</p></li>`).join("")}</ul><p class="after">${s("Набор тренировок в студиях разный: например, TRX проходит на Палиашвили.", "Classes differ between studios: TRX, for example, runs at Paliashvili.")}</p><div class="cta"><a class="btn line" href="${LINKS.app}" ${ext}>${s("Расписание в приложении", "Timetable in the app")}</a></div></div></section>
${trial(c, c.lang + "t")}`);
};

const studios = (c: Ctx) => {
  const { t, s, img } = kit(c);
  return page(img("vake", s("Студия на Чавчавадзе", "Chavchavadze studio"), { eager: true, pos: "50% 45%" }), s("Три студии в Тбилиси", "Three studios in Tbilisi"),
    `<p class="lead">${s("Один абонемент действует во всех трёх. Занимайтесь там, где удобно сегодня. Мы открыты каждый день с 9:00 до 21:00.", "One membership works in all three, so train wherever suits you today. We are open every day from 9:00 to 21:00.")}</p>`,
    `${STUDIOS.map((x) => `<section class="block studio" id="${c.id(x.id)}"><div class="in"><div class="s-head"><div><h2>${t(x.street)}</h2><p class="focus">${t(x.area)}. ${t(x.since)}</p></div><p>${t(x.about)}<br>${t(x.near)}</p>
<div class="cta"><a class="btn" href="${wa(s("Здравствуйте! Хочу записаться на пробное занятие. Студия: ", "Hello! I'd like to book a trial class. Studio: ") + t(x.street))}" ${ext}>${s("Записаться на пробное", "Book a trial")}</a><a class="btn line" href="${x.map}" ${ext}>${s("Маршрут", "Directions")}</a></div></div>
<div class="gal n${x.photos.length}">${x.photos.map((p) => `<div class="ph">${img(p, `${s("Студия", "Studio")}: ${t(x.full)}`)}</div>`).join("")}</div></div></section>`).join("")}
<section class="block"><div class="in duo top-al"><h2>${s("Всё нужное уже в студии", "Everything you need is here")}</h2><ul class="ticks two">${AMENITIES.map((a) => `<li>${icon("check")}${t(a)}</li>`).join("")}</ul></div></section>
${trial(c, c.lang + "s")}`);
};

const contacts = (c: Ctx) => {
  const { t, s, img } = kit(c);
  const job = s("Здравствуйте! Хочу работать в Lady Stretch.", "Hello! I'd like to work at Lady Stretch.");
  return page(img("sab", s("Тренировка в студии", "Class in the studio"), { eager: true, pos: "50% 62%" }), s("Напишите нам или позвоните", "Write to us or call"),
    `<p class="tel"><a href="tel:+${WA}">${PHONE}</a><br><a class="mail" href="mailto:${MAIL}">${MAIL}</a></p><div class="cta"><a class="btn" href="https://wa.me/${WA}" ${ext}>WhatsApp</a><a class="btn clear" href="${LINKS.messenger}" ${ext}>Messenger</a><a class="btn clear" href="${LINKS.instagram}" ${ext}>Instagram</a></div>`,
    `<section class="block"><div class="in"><h2>${s("Где нас найти", "Where to find us")}</h2><ul class="cards addr">${STUDIOS.map((x) => `<li><i class="tile">${icon("pin")}</i><h3>${t(x.street)}</h3><p>${t(x.area)}. ${t(x.near)}.<br>${s("Каждый день с 9:00 до 21:00", "Every day, 9:00 to 21:00")}</p><a class="btn line" href="${x.map}" ${ext}>${s("Открыть на карте", "Open in Maps")}</a></li>`).join("")}</ul></div></section>
<section class="block dark" id="${c.id("corporate")}">${LIGHTS}<div class="in duo top-al"><div><h2>${s("Тренировки для вашей команды", "Classes for your team")}</h2><p class="lead">${s("Программы для компаний: здоровье сотрудников, сплочение команды и меньше выгорания.", "Programmes for companies: healthier people, a closer team and less burnout.")}</p><div class="cta"><a class="btn" href="${wa(s("Здравствуйте! Интересуют занятия для нашей компании.", "Hello! We are interested in classes for our company."))}" ${ext}>${s("Обсудить условия", "Discuss terms")}</a></div></div><ul class="ticks">${CORPORATE.map((x) => `<li>${icon("check")}${t(x)}</li>`).join("")}</ul></div></section>
<section class="block" id="${c.id("job")}"><div class="in duo top-al"><div><h2>${s("Работа в Lady Stretch", "Work at Lady Stretch")}</h2><p class="lead">${s("Выберите вакансию и напишите нам в WhatsApp.", "Choose a role and write to us on WhatsApp.")}</p></div>
<form class="panel flat" data-hi="${job}">${field(c.lang + "-job", s("Вакансия", "Role"), JOBS.map((j) => t(j)), s("Вакансия:", "Role:"))}<a class="btn" data-send href="${wa(job)}" ${ext}>${s("Отправить в WhatsApp", "Send on WhatsApp")}</a></form></div></section>`);
};

export const BODY: Record<Key, (c: Ctx) => string> = { "": home, about, training, studios, contacts };

/** Сверху стеклянная шапка; на телефоне разделы внизу, как в приложении. */
export function header(c: Ctx, key: Key) {
  const { t, s } = kit(c);
  const other: Lang = c.lang === "ru" ? "en" : "ru";
  const here = (k: Key) => (k === key ? ' aria-current="page"' : "");
  const items = KEYS.slice(1).map((k) => `<a href="${c.url(k)}"${here(k)}>${t(META[k].nav)}</a>`).join("");
  const tabs: [Key, keyof typeof ICONS][] = [["", "home"], ["training", "gym"], ["studios", "pin"], ["about", "group"], ["contacts", "chat"]];
  return `<header class="hd glass"><a class="logo" href="${c.url("")}" aria-label="Lady Stretch"></a>
<nav class="menu" aria-label="${s("Разделы", "Sections")}"><i class="pill"></i>${items}<a href="${LINKS.app}" ${ext}>${s("Приложение", "App")}</a></nav>
<a class="lng" href="${c.url(key, undefined, other)}" lang="${other}" aria-label="${other === "en" ? "English" : "Русский"}">${other === "en" ? "EN" : "RU"}</a><a class="btn" href="${c.url(key === "contacts" ? "" : key, "trial")}">${s("Пробное", "Trial")}</a></header>
<nav class="nav" aria-label="${s("Разделы", "Sections")}">${tabs.map(([k, i]) => `<a class="${k === "contacts" ? "glass own" : ""}" href="${c.url(k)}"${here(k)}><i>${icon(i)}</i>${t(META[k].nav)}</a>`).join("")}</nav>`;
}

export function footer(c: Ctx) {
  const { t, s } = kit(c);
  return `<footer class="ft">${LIGHTS}<div class="in"><div class="ft-g"><div><a class="logo" href="${c.url("")}" aria-label="Lady Stretch"></a><p>${s("Студии растяжки для девушек в Тбилиси.", "Stretching studios for women in Tbilisi.")}</p></div>
<ul>${KEYS.slice(1).map((k) => `<li><a href="${c.url(k)}">${t(META[k].nav)}</a></li>`).join("")}<li><a href="${c.url("contacts", "corporate")}">${s("Компаниям", "For companies")}</a></li><li><a href="${c.url("contacts", "job")}">${s("Работа у нас", "Jobs")}</a></li></ul>
<ul>${STUDIOS.map((x) => `<li><a href="${c.url("studios", x.id)}">${t(x.street)}</a></li>`).join("")}<li><a href="${LINKS.app}" ${ext}>${s("Приложение", "App")}</a></li><li><a href="${LINKS.massage}" ${ext}>${s("Массаж NEBA", "NEBA massage")}</a></li></ul>
<ul><li><a href="tel:+${WA}">${PHONE}</a></li><li><a href="mailto:${MAIL}">${MAIL}</a></li><li><a href="${LINKS.instagram}" ${ext}>Instagram</a></li><li><a href="${LINKS.facebook}" ${ext}>Facebook</a></li></ul></div>
<div class="ft-b"><span>© 2026 Lady Stretch</span><a href="${LINKS.privacy}" ${ext}>${s("Политика конфиденциальности", "Privacy policy")}</a><a href="${LINKS.contractVake}" ${ext}>${s("Публичный договор, Ваке", "Public agreement, Vake")}</a><a href="${LINKS.contractSaburtalo}" ${ext}>${s("Публичный договор, Сабуртало", "Public agreement, Saburtalo")}</a></div></div></footer>`;
}

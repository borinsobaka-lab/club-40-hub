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

function kit(c: Ctx) {
  const t = (v: T) => v[c.lang === "ru" ? 0 : 1];
  const s = (ru: string, en: string) => (c.lang === "ru" ? ru : en);
  const img = (n: string, alt = "", o: { pos?: string; eager?: boolean } = {}) =>
    `<img src="${c.asset}img/${n}.webp" alt="${alt}"${o.eager ? ' fetchpriority="high"' : ' loading="lazy"'}${o.pos ? ` style="object-position:${o.pos}"` : ""}>`;
  return { t, s, img };
}

/** Заголовок, строки которого тянутся до края. Строки в тексте разделены знаком «/». */
const fit = (tag: "h1" | "h2", text: string) => {
  const lines = text.split("/");
  return `<${tag} class="fit" style="--n:${Math.max(...lines.map((x) => x.length))}">${lines.map((x) => `<span>${x} </span>`).join("")}</${tag}>`;
};
/** Первый экран внутренней страницы. */
const top = (image: string, title: string, under: string) =>
  `<section class="full inner dk">${image}<div class="in">${fit("h1", title)}<div class="under">${under}</div></div></section>`;

const select = (id: string, label: string, options: string[]) =>
  `<span class="nb"><select id="${id}" name="${id}" aria-label="${label}">${options.map((o) => `<option>${o}</option>`).join("")}</select>.</span>`;

/** Пробное: посетительница собирает сообщение прямо в тексте, оно же уходит в WhatsApp. */
function trial(c: Ctx, p: string) {
  const { t, s, img } = kit(c);
  const hi = s("Здравствуйте! Хочу записаться на пробное занятие.", "Hello! I'd like to book a trial class.");
  return `<section class="full trial" id="${c.id("trial")}">${img("aero")}<div class="in"><form class="note glass milk"><h2>${s("Пробное занятие за", "Trial class for")} ${TRIAL}</h2>
<p>${s("Допишите сообщение и отправьте. Администратор подберёт время.", "Finish the message and send it. The administrator will find you a time.")}</p>
<p class="msg">${hi} ${s("Направление:", "Class:")} ${select(p + "-dir", s("Направление", "Class"), [s("помогите выбрать", "help me choose"), ...[...DIRS, ...MORE_DIRS].map((d) => t(d.name))])} ${s("Студия:", "Studio:")} ${select(p + "-studio", s("Студия", "Studio"), STUDIOS.map((x) => t(x.street)))}</p>
<div class="cta"><a class="btn ink" data-send href="${wa(hi)}" ${ext}>${s("Отправить в WhatsApp", "Send on WhatsApp")}</a><a class="a" href="${LINKS.messenger}" ${ext}>${s("Написать в Messenger", "Write on Messenger")}</a></div></form></div></section>`;
}

function app(c: Ctx) {
  const { s } = kit(c);
  const rows: [string, string, string, boolean][] = [
    ["10:00", s("Растяжка", "Stretching"), s("Чавчавадзе, 51", "51 Chavchavadze"), false],
    ["12:00", s("Аэростретчинг", "Aero stretching"), s("Нуцубидзе, 125а", "125a Nutsubidze"), true],
    ["18:00", s("Пилатес", "Pilates"), s("Палиашвили, 11а", "11a Paliashvili"), false],
  ];
  return `<section class="band tone cloth dk app"><div class="in duo"><div><h2>${s("Расписание и запись в телефоне", "Timetable and booking on your phone")}</h2>
<p class="lead">${s("В приложении Lady Stretch видно расписание всех трёх студий, свободные места и остаток занятий в абонементе. Записаться и отменить запись можно в любой момент.", "The Lady Stretch app shows the timetable for all three studios, free places and the classes left on your membership. Book or cancel whenever you like.")}</p>
<div class="cta"><a class="btn" href="${LINKS.app}" ${ext}>${s("Открыть приложение", "Open the app")}</a></div></div>
<div class="phone" role="img" aria-label="${s("Пример экрана расписания в приложении", "Example of the timetable screen")}"><b>${s("Расписание", "Timetable")}</b>
<div class="days">${s("пн вт ср чт пт сб", "Mon Tue Wed Thu Fri Sat").split(" ").map((d, i) => `<i${i === 3 ? ' class="on"' : ""}>${d}</i>`).join("")}</div>
${rows.map(([h, n, a, on]) => `<div class="slot"><time>${h}</time><span>${n}<small>${a}</small></span><em${on ? ' class="on"' : ""}>${on ? s("Вы записаны", "Booked") : s("Есть места", "Places left")}</em></div>`).join("")}
</div></div></section>`;
}

/** Имя слева тянется под курсором, справа открывается его фото. На телефоне список с фото. */
function dirList(c: Ctx) {
  const { t, s, img } = kit(c);
  return `<ul class="dirs">${DIRS.map((d, i) => `<li${i ? "" : ' class="on"'}><a href="${c.url("training", d.id)}"><span class="nm">${t(d.name)}</span><figure>${img(d.img!, "", { pos: d.pos })}<figcaption class="glass">${t(d.short)}</figcaption></figure></a></li>`).join("")}</ul>
<p class="also txt">${s("И ещё:", "Also:")} ${MORE_DIRS.map((d) => `<a href="${c.url("training", "more")}">${t(d.name)}</a>`).join(" ")}</p>`;
}

function split(c: Ctx) {
  const { t, img } = kit(c);
  return `<div class="split dk">${STUDIOS.map((x) => `<a href="${c.url("studios", x.id)}">${img(x.photos[0], t(x.full))}<div class="glass"><span class="nm">${t(x.street)}</span><p>${t(x.area)}. ${t(x.near)}</p></div></a>`).join("")}</div>`;
}

const say = (c: Ctx) => `<p class="say">${kit(c).s("С октября 2023 года к нам пришли больше 3&nbsp;500 девушек. Вместе они были на наших тренировках 45&nbsp;000 раз.", "Since October 2023, more than 3,500 women have come to us. Together they have joined our classes 45,000 times.")}</p>`;

const home = (c: Ctx) => {
  const { t, s, img } = kit(c);
  const facts: [T, T][] = [
    [["Небольшие группы", "Small groups"], ["От 6 человек в гамаках до 12 в большом зале. Тренер видит каждую.", "From 6 people in hammocks to 12 in the large hall. The trainer sees everyone."]],
    [["Свои тренеры", "Our own trainers"], ["Прошли обучение в учебном центре Lady Stretch: анатомия, техника, мотивация.", "Trained at the Lady Stretch training centre in anatomy, technique and motivation."]],
    [["Без оценок", "No judgment"], ["Здесь радуются вашему прогрессу, каким бы он ни был.", "We are happy about your progress, whatever it looks like."]],
    [["Строго 50 минут", "Exactly 50 minutes"], ["Начинаем и заканчиваем по расписанию, чтобы вы успели всё остальное.", "We start and finish on time, so the rest of your day fits in."]],
  ];
  return `<section class="full hero dk">${img("hero", s("Тренировка в студии с розовым неоном", "Class in a studio with pink neon light"), { eager: true, pos: "50% 22%" })}<div class="in">${fit("h1", s("Место, где можно/побыть собой", "A place to be/yourself"))}
<div class="under"><p class="lead">${s("Студии растяжки для девушек в Тбилиси. Двенадцать направлений, от классической растяжки до гамаков.", "Stretching studios for women in Tbilisi. Twelve kinds of class, from classic stretching to hammocks.")}</p>
<div class="cta"><a class="btn" href="${c.url("", "trial")}">${s("Пробное занятие", "Trial class")} ${TRIAL}</a><a class="btn clear" href="${c.url("training")}">${s("Все тренировки", "All classes")}</a></div></div></div></section>
<section class="band" id="${c.id("directions")}"><div class="in"><h2>${s("Чем у нас занимаются", "What we do here")}</h2>${dirList(c)}</div></section>
<section class="full hero dk">${img("neon", s("Тренировка в зале с неоновой подсветкой", "Class in a neon-lit studio"), { pos: "30% 40%" })}<div class="in">${fit("h2", s("Забудьте о скучных/тренировках", "Forget boring/workouts"))}<div class="facts glass">${facts.map(([h, p]) => `<div><h3>${t(h)}</h3><p>${t(p)}</p></div>`).join("")}</div></div></section>
<section class="band tone"><div class="in duo"><div class="ph tall">${img("floor", s("Девушки на тренировке", "Women in class"), { pos: "50% 62%" })}</div><div>${say(c)}
<p>${s("Всё началось с одной небольшой студии в Ваке. Сегодня это три студии, массажный кабинет и сообщество девушек, которых объединяет движение.", "It all started with one small studio in Vake. Today it is three studios, a massage room and a community of women who love to move.")}</p>
<p><a class="a" href="${c.url("about")}">${s("Как мы росли", "How we grew")}</a></p></div></div></section>
${trial(c, c.lang + "h")}
<section class="band tone" style="padding-bottom:clamp(28px,4vw,56px)"><div class="in">${fit("h2", s("Три студии,/один абонемент", "Three studios,/one membership"))}</div></section>
${split(c)}
${app(c)}
<section class="band tone"><div class="in duo"><div class="pair"><div class="ph">${img("massage", s("Массажный кабинет", "Massage room"))}</div><div class="ph">${img("massage2", s("Массажный кабинет", "Massage room"))}</div></div><div><h2>${s("Массажный кабинет NEBA", "NEBA massage room")}</h2><p class="lead">${s("Место, где можно замедлиться и восстановить силы после тренировки или просто долгого дня.", "A place to slow down and recover after a class, or simply after a long day.")}</p><div class="cta"><a class="btn ink" href="${LINKS.massage}" ${ext}>${s("Записаться на массаж", "Book a massage")}</a></div></div></div></section>
<section class="band tone floor"><div class="in faq"><h2>${s("Частые вопросы", "Common questions")}</h2><div>${FAQ.map((f, i) => `<details${i ? "" : " open"}><summary>${t(f.q)}</summary><p>${t(f.a)}</p></details>`).join("")}</div></div></section>`;
};

const about = (c: Ctx) => {
  const { t, s, img } = kit(c);
  const why: [T, T][] = [
    [["Нагрузка под вас", "A load that fits you"], ["Тренер учитывает ваши цели, подготовку и особенности. Новичкам не страшно, опытным не скучно.", "The trainer considers your goals, level and body. Beginners feel safe, and experienced athletes stay challenged."]],
    [["Никакого осуждения", "No judgment"], ["Каждая клиентка важна. Мы создаём атмосферу, где можно быть собой.", "Every client matters. We keep an atmosphere where you can be yourself."]],
    [["Поддержка группы", "A supportive group"], ["Участницы мотивируют друг друга, делятся успехами и вместе радуются каждому шагу.", "Members motivate each other, share their wins and celebrate every step together."]],
    [["Разные тренировки", "Variety"], ["Мы сочетаем разные методики, поэтому занятия не повторяются, а тело развивается равномерно.", "We combine different methods, so classes don't repeat and the body develops evenly."]],
  ];
  return `${top(img("team", s("Девушки Lady Stretch в зале с гамаками", "Lady Stretch women in the hammock hall"), { eager: true, pos: "50% 47%" }), s("Всё началось с одной/студии в Ваке", "It all began with/one studio in Vake"), `<p class="lead">${s("Сегодня у Lady Stretch три студии в Тбилиси и сообщество девушек, которых объединяет любовь к движению и заботе о себе.", "Today Lady Stretch has three studios in Tbilisi and a community of women who love to move and take care of themselves.")}</p>`)}
<section class="band"><div class="in">${say(c)}</div></section>
<section class="band"><div class="in"><h2>${s("Как мы росли", "How we grew")}</h2><div class="story">${STORY.map((x) => { const [m, y] = t(x.when).split(" "); return `<article><div class="year"><b>${y}</b>${m}</div><div class="ph">${img(x.img, t(x.title))}</div><div><h3>${t(x.title)}</h3>${x.text.map((p) => `<p>${t(p)}</p>`).join("")}</div></article>`; }).join("")}</div></div></section>
<section class="band tone floor"><div class="in duo"><div class="ph tall">${img("trainer", s("Тренер помогает на занятии", "Trainer helping in class"))}</div><div><h2>${s("Тренер занимается с каждой", "The trainer works with everyone")}</h2><div class="why">${why.map(([h, p]) => `<div><h3>${t(h)}</h3><p>${t(p)}</p></div>`).join("")}</div></div></div></section>
<section class="full inner dk">${img("community", s("Групповая тренировка", "Group class"))}<div class="in">${fit("h2", s("Жизнь студий/в Instagram", "Studio life/on Instagram"))}<div class="under"><p class="lead">${s("Растяжка, забота о теле и то, что обычно остаётся за кадром.", "Stretching, body care and what usually stays behind the scenes.")}</p><div class="cta"><a class="btn" href="${LINKS.instagram}" ${ext}>@ladystretch_tbilisi</a></div></div></div></section>
${trial(c, c.lang + "a")}`;
};

const training = (c: Ctx) => {
  const { t, s, img } = kit(c);
  return `${top(img("t-aero", s("Аэростретчинг", "Aero stretching"), { eager: true, pos: "60% 30%" }), s("Двенадцать направлений/для любого уровня", "Twelve classes/for every level"), `<p class="lead">${s("Вы не привязаны к группе и времени: приходите на то занятие, которое подходит сегодня.", "You aren't tied to one group or time: come to whichever class suits you today.")}</p><div class="cta"><a class="btn" href="${c.url("training", "trial")}">${s("Пробное занятие", "Trial class")} ${TRIAL}</a></div>`)}
<div><nav class="jump" aria-label="${s("Направления", "Classes")}"><div class="in glass milk txt">${DIRS.map((d) => `<a href="${c.url("training", d.id)}">${t(d.name)}</a>`).join("")}<a href="${c.url("training", "more")}">${s("Ещё шесть", "Six more")}</a></div></nav>
<section class="band trs"><div class="in">${DIRS.map((d) => `<article id="${c.id(d.id)}">${fit("h2", t(d.name))}<div class="duo"><div class="ph">${img(d.big!, t(d.name), { pos: d.pos })}</div><div><p class="when">${t(d.focus)}</p><p>${t(d.text)}</p><p><a class="a" href="${wa(s("Здравствуйте! Хочу записаться на пробное занятие. Направление: ", "Hello! I'd like to book a trial class: ") + t(d.name))}" ${ext}>${s("Записаться на пробное в WhatsApp", "Book a trial on WhatsApp")}</a></p></div></div></article>`).join("")}</div></section></div>
<section class="band tone floor" id="${c.id("more")}"><div class="in"><h2>${s("Ещё шесть направлений", "Six more classes")}</h2><div class="six">${MORE_DIRS.map((d) => `<div><h3>${t(d.name)}</h3><p>${t(d.text)}</p></div>`).join("")}</div><p>${s("Набор тренировок в студиях разный: например, TRX проходит на Палиашвили.", "Classes differ between studios: TRX, for example, runs at Paliashvili.")}</p><p><a class="a" href="${LINKS.app}" ${ext}>${s("Расписание в приложении", "Timetable in the app")}</a></p></div></section>
${trial(c, c.lang + "t")}`;
};

const studios = (c: Ctx) => {
  const { t, s, img } = kit(c);
  return `${top(img("vake", s("Студия на Чавчавадзе", "Chavchavadze studio"), { eager: true, pos: "50% 45%" }), s("Три студии/в Тбилиси", "Three studios/in Tbilisi"), `<p class="lead">${s("Один абонемент действует во всех трёх. Занимайтесь там, где удобно сегодня. Мы открыты каждый день с 9:00 до 21:00.", "One membership works in all three, so train wherever suits you today. We are open every day from 9:00 to 21:00.")}</p>`)}
${STUDIOS.map((x) => `<section class="band studio" id="${c.id(x.id)}"><div class="in">${fit("h2", t(x.street))}<div class="gal n${x.photos.length}">${x.photos.map((p) => `<div class="ph">${img(p, `${s("Студия", "Studio")}: ${t(x.full)}`)}</div>`).join("")}</div>
<div class="sinfo"><p class="lead">${t(x.about)}</p><p>${t(x.full)}. ${t(x.area)}<br>${t(x.near)}<br>${t(x.since)}</p>
<div class="cta"><a class="btn ink" href="${wa(s("Здравствуйте! Хочу записаться на пробное занятие. Студия: ", "Hello! I'd like to book a trial class. Studio: ") + t(x.street))}" ${ext}>${s("Записаться на пробное", "Book a trial")}</a><a class="a" href="${x.map}" ${ext}>${s("Построить маршрут", "Get directions")}</a></div></div></div></section>`).join("")}
<section class="band tone cloth dk"><div class="in"><h2>${s("Всё нужное уже в студии", "Everything you need is here")}</h2><p class="say" style="margin-top:24px">${AMENITIES.map((a, i) => (i ? t(a).toLowerCase() : t(a))).join(", ")}.</p></div></section>
${trial(c, c.lang + "s")}`;
};

const contacts = (c: Ctx) => {
  const { t, s, img } = kit(c);
  const job = s("Здравствуйте! Хочу работать в Lady Stretch.", "Hello! I'd like to work at Lady Stretch.");
  return `${top(img("sab2", s("Зона отдыха в студии", "Studio lounge"), { eager: true, pos: "50% 62%" }), s("Напишите нам/или позвоните", "Write to us/or call"), `<div><p class="tel"><a href="tel:+${WA}">${PHONE}</a></p><p><a class="a" href="mailto:${MAIL}">${MAIL}</a></p></div><div class="cta"><a class="btn" href="https://wa.me/${WA}" ${ext}>WhatsApp</a><a class="btn clear" href="${LINKS.messenger}" ${ext}>Messenger</a><a class="btn clear" href="${LINKS.instagram}" ${ext}>Instagram</a></div>`)}
<section class="band"><div class="in"><h2>${s("Где нас найти", "Where to find us")}</h2><div class="addr">${STUDIOS.map((x) => `<div><h3>${t(x.street)}</h3><p>${t(x.area)}. ${t(x.near)}.<br>${s("Каждый день с 9:00 до 21:00", "Every day, 9:00 to 21:00")}</p><p><a class="a" href="${x.map}" ${ext}>${s("Открыть на карте", "Open in Maps")}</a></p></div>`).join("")}</div></div></section>
<section class="band tone cloth dk" id="${c.id("corporate")}"><div class="in duo top-al"><div><h2>${s("Тренировки для вашей команды", "Classes for your team")}</h2><p class="lead">${s("Программы для компаний: здоровье сотрудников, сплочение команды и меньше выгорания.", "Programmes for companies: healthier people, a closer team and less burnout.")}</p><div class="cta"><a class="btn" href="${wa(s("Здравствуйте! Интересуют занятия для нашей компании.", "Hello! We are interested in classes for our company."))}" ${ext}>${s("Обсудить условия", "Discuss terms")}</a></div></div><ul class="ticks">${CORPORATE.map((x) => `<li>${t(x)}</li>`).join("")}</ul></div></section>
<section class="band tone floor" id="${c.id("job")}"><div class="in"><h2>${s("Работа в Lady Stretch", "Work at Lady Stretch")}</h2>
<form class="note" style="padding-inline:0;padding-bottom:0;padding-top:0"><p class="msg">${job} ${s("Вакансия:", "Role:")} ${select(c.lang + "-job", s("Вакансия", "Role"), JOBS.map((j) => t(j)))}</p><div class="cta"><a class="btn ink" data-send href="${wa(job)}" ${ext}>${s("Отправить в WhatsApp", "Send on WhatsApp")}</a></div></form></div></section>`;
};

export const BODY: Record<Key, (c: Ctx) => string> = { "": home, about, training, studios, contacts };

export function header(c: Ctx, key: Key) {
  const { t, s } = kit(c);
  const other: Lang = c.lang === "ru" ? "en" : "ru";
  const items = KEYS.slice(1).map((k) => `<a href="${c.url(k)}"${k === key ? ' aria-current="page"' : ""}>${t(META[k].nav)}</a>`).join("");
  return `<header class="hd"><div class="hd-in"><a class="logo" href="${c.url("")}" aria-label="Lady Stretch"></a>
<nav aria-label="${s("Разделы", "Sections")}">${items}<a href="${LINKS.app}" ${ext}>${s("Приложение", "App")}</a><a href="${c.url(key, undefined, other)}" lang="${other}">${other === "en" ? "English" : "Русский"}</a></nav>
<a class="btn" href="${c.url(key === "contacts" ? "" : key, "trial")}">${s("Пробное", "Trial")}</a>
<button class="burger" type="button" aria-expanded="false" aria-label="${s("Меню", "Menu")}"><i></i></button></div></header>`;
}

export function footer(c: Ctx) {
  const { t, s } = kit(c);
  return `<footer class="ft dk"><div class="in"><div class="ft-g"><div><a class="logo" href="${c.url("")}" aria-label="Lady Stretch"></a><p>${s("Студии растяжки для девушек в Тбилиси.", "Stretching studios for women in Tbilisi.")}</p></div>
<ul>${KEYS.slice(1).map((k) => `<li><a href="${c.url(k)}">${t(META[k].nav)}</a></li>`).join("")}<li><a href="${c.url("contacts", "corporate")}">${s("Компаниям", "For companies")}</a></li><li><a href="${c.url("contacts", "job")}">${s("Работа у нас", "Jobs")}</a></li></ul>
<ul>${STUDIOS.map((x) => `<li><a href="${c.url("studios", x.id)}">${t(x.street)}</a></li>`).join("")}<li><a href="${LINKS.app}" ${ext}>${s("Приложение", "App")}</a></li><li><a href="${LINKS.massage}" ${ext}>${s("Массаж NEBA", "NEBA massage")}</a></li></ul>
<ul><li><a href="tel:+${WA}">${PHONE}</a></li><li><a href="mailto:${MAIL}">${MAIL}</a></li><li><a href="${LINKS.instagram}" ${ext}>Instagram</a></li><li><a href="${LINKS.facebook}" ${ext}>Facebook</a></li></ul></div>
<div class="ft-b"><span>© 2026 Lady Stretch</span><a href="${LINKS.privacy}" ${ext}>${s("Политика конфиденциальности", "Privacy policy")}</a><a href="${LINKS.contractVake}" ${ext}>${s("Публичный договор, Ваке", "Public agreement, Vake")}</a><a href="${LINKS.contractSaburtalo}" ${ext}>${s("Публичный договор, Сабуртало", "Public agreement, Saburtalo")}</a></div></div></footer>`;
}

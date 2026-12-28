import { AMENITIES, CORPORATE, DIRS, FAQ, JOBS, LINKS, MAIL, MORE_DIRS, PHONE, STATS, STORY, STUDIOS, TRIAL, WA, type T } from "./content";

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
const AR = `<span class="ar" aria-hidden="true"><svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h12M10 4l5 5-5 5"/></svg></span>`;
const wa = (text: string) => `https://wa.me/${WA}?text=${encodeURIComponent(text)}`;

function kit(c: Ctx) {
  const t = (v: T) => v[c.lang === "ru" ? 0 : 1];
  const s = (ru: string, en: string) => (c.lang === "ru" ? ru : en);
  const img = (n: string, alt = "", o: { pos?: string; eager?: boolean } = {}) =>
    `<img src="${c.asset}img/${n}.webp" alt="${alt}"${o.eager ? ' fetchpriority="high"' : ' loading="lazy"'}${o.pos ? ` style="object-position:${o.pos}"` : ""}>`;
  return { t, s, img };
}

/** Блок «Пробное»: выбор студии и направления собирает сообщение в WhatsApp. */
function trial(c: Ctx, p: string) {
  const { t, s, img } = kit(c);
  const hi = s("Здравствуйте! Хочу записаться на пробное занятие.", "Hello! I'd like to book a trial class.");
  return `<section class="trial band dk" id="${c.id("trial")}">${img("vake")}<div class="in trial-in">
<div><h2>${s("Пробное занятие", "Trial class")}</h2><p class="price">${TRIAL}</p>
<p class="lead">${s("Любое направление, любая из трёх студий. Выберите, что вам ближе, и напишите нам: администратор подберёт время и ответит на вопросы.", "Any class, any of the three studios. Pick what suits you and write to us: the administrator will find a time and answer your questions.")}</p></div>
<form class="pick glass" data-wa="${hi}">
<fieldset><legend>${s("Студия", "Studio")}</legend><div class="opts">${STUDIOS.map((x, i) => `<label><input type="radio" name="${p}-studio" id="${p}-s${i}" value="${s("Студия", "Studio")}: ${t(x.street)}"${i ? "" : " checked"}><span>${t(x.street)}<small>${t(x.area)}</small></span></label>`).join("")}</div></fieldset>
<fieldset><legend>${s("Направление", "Class")}</legend><div class="opts small">${[["Помогите выбрать", "Help me choose"] as T, ...DIRS.map((d) => d.name)].map((n, i) => `<label><input type="radio" name="${p}-dir" id="${p}-d${i}" value="${s("Направление", "Class")}: ${t(n)}"${i ? "" : " checked"}><span>${t(n)}</span></label>`).join("")}</div></fieldset>
<div class="cta"><a class="btn" data-send href="${wa(hi)}" ${ext}>${s("Написать в WhatsApp", "Message on WhatsApp")}</a><a class="btn line" href="${LINKS.messenger}" ${ext}>Messenger</a></div>
</form></div></section>`;
}

function app(c: Ctx) {
  const { s } = kit(c);
  const rows: [string, string, string, boolean][] = [
    ["10:00", s("Растяжка", "Stretching"), s("Чавчавадзе, 51", "51 Chavchavadze"), false],
    ["12:00", s("Аэростретчинг", "Aero stretching"), s("Нуцубидзе, 125а", "125a Nutsubidze"), true],
    ["18:00", s("Пилатес", "Pilates"), s("Палиашвили, 11а", "11a Paliashvili"), false],
  ];
  return `<section class="band flush lt"><div class="stage app dk"><div><h2>${s("Расписание и запись в телефоне", "Timetable and booking on your phone")}</h2>
<p class="lead">${s("В приложении Lady Stretch видно расписание всех трёх студий, свободные места и остаток занятий в абонементе. Записаться и отменить запись можно в любой момент.", "The Lady Stretch app shows the timetable for all three studios, free places and the classes left on your membership. Book or cancel whenever you like.")}</p>
<div class="cta"><a class="btn" href="${LINKS.app}" ${ext}>${s("Открыть приложение", "Open the app")}</a></div></div>
<div class="phone glass" role="img" aria-label="${s("Пример экрана расписания в приложении", "Example of the timetable screen")}"><b>${s("Расписание", "Timetable")}</b>
<div class="days">${s("пн вт ср чт пт сб", "Mon Tue Wed Thu Fri Sat").split(" ").map((d, i) => `<i${i === 3 ? ' class="on"' : ""}>${d}</i>`).join("")}</div>
${rows.map(([h, n, a, on]) => `<div class="slot"><time>${h}</time><span>${n}<small>${a}</small></span><em${on ? ' class="on"' : ""}>${on ? s("Вы записаны", "Booked") : s("Записаться", "Book")}</em></div>`).join("")}
</div></div></section>`;
}

/** Фото, на нём подпись на матовом стекле. */
const card = (href: string, image: string, title: string, text: string) =>
  `<a class="card" href="${href}">${image}<span class="cap glass on-ph"><span><h3>${title}</h3><p>${text}</p></span>${AR}</span></a>`;

function dirCards(c: Ctx) {
  const { t, s, img } = kit(c);
  return `<div class="bento">${DIRS.map((d) => card(c.url("training", d.id), img(d.img!, "", { pos: d.pos }), t(d.name), t(d.short))).join("")}<a class="rest glass" href="${c.url("training", "more")}"><ul>${MORE_DIRS.map((d) => `<li>${t(d.name)}</li>`).join("")}</ul><span><h3>${s("И ещё шесть направлений", "And six more classes")}</h3>${AR}</span></a></div>`;
}

function studioCards(c: Ctx) {
  const { t, img } = kit(c);
  return `<div class="st3">${STUDIOS.map((x) => card(c.url("studios", x.id), img(x.photos[0], t(x.full)), t(x.street), `${t(x.area)}. ${t(x.near)}`)).join("")}</div>`;
}

const stats = (c: Ctx, cls = "") => `<dl class="in stats glass${cls}">${STATS.map((x) => `<div><dt>${kit(c).t(x.t)}</dt><dd>${x.n}</dd></div>`).join("")}</dl>`;

/** Первый экран страницы: фото справа растворяется в темноте. */
const top = (image: string, body: string) => `<section class="hero inner dk"><div class="hero-p">${image}</div><div class="in hero-t">${body}</div></section>`;

const home = (c: Ctx) => {
  const { t, s, img } = kit(c);
  return `<section class="hero dk"><div class="hero-p">${img("hero", s("Тренировка в студии с розовым неоном", "Class in a studio with pink neon light"), { eager: true, pos: "60% 40%" })}</div>
<div class="in hero-t"><h1>${s("Место, где можно побыть собой", "A place to be yourself")}</h1>
<p class="lead">${s("Студии растяжки для девушек в Тбилиси. Небольшие группы, внимательные тренеры и двенадцать направлений, от классической растяжки до гамаков.", "Stretching studios for women in Tbilisi. Small groups, attentive trainers and twelve kinds of class, from classic stretching to hammocks.")}</p>
<div class="cta"><a class="btn" href="${c.url("", "trial")}">${s("Пробное занятие", "Trial class")} ${TRIAL}</a><a class="btn line" href="${c.url("training")}">${s("Все тренировки", "All classes")}</a></div></div>
<nav class="in dock glass" aria-label="${s("Студии", "Studios")}">${STUDIOS.map((x) => `<a href="${c.url("studios", x.id)}"><span>${t(x.street)}<small>${t(x.area)}</small></span>${AR}</a>`).join("")}</nav></section>
<section class="band lt" id="${c.id("directions")}"><div class="in"><div class="head"><h2>${s("Чем у нас занимаются", "What we do here")}</h2><a class="more" href="${c.url("training")}">${s("Все двенадцать направлений", "All twelve classes")}${AR}</a></div>${dirCards(c)}</div></section>
<section class="flush"><div class="stage dk">${img("neon", s("Тренировка в зале с неоновой подсветкой", "Class in a neon-lit studio"))}<h2>${s("Забудьте о скучных тренировках", "Forget boring workouts")}</h2><div class="four">
<div class="glass"><h3>${s("Небольшие группы", "Small groups")}</h3><p>${s("От 6 человек в гамаках до 12 в большом зале. Тренер видит каждую.", "From 6 people in hammocks to 12 in the large hall. The trainer sees everyone.")}</p></div>
<div class="glass"><h3>${s("Свои тренеры", "Our own trainers")}</h3><p>${s("Прошли обучение в учебном центре Lady Stretch: анатомия, техника, мотивация.", "Trained at the Lady Stretch training centre in anatomy, technique and motivation.")}</p></div>
<div class="glass"><h3>${s("Без оценок", "No judgment")}</h3><p>${s("Здесь радуются вашему прогрессу, каким бы он ни был.", "We are happy about your progress, whatever it looks like.")}</p></div>
<div class="glass"><h3>${s("Строго 50 минут", "Exactly 50 minutes")}</h3><p>${s("Начинаем и заканчиваем по расписанию, чтобы вы успели всё остальное.", "We start and finish on time, so the rest of your day fits in.")}</p></div></div></div></section>
<section class="band lt"><div class="in duo"><div><h2>${s("Больше, чем тренировки", "More than a workout")}</h2>
<p class="lead">${s("Мы создаём пространства, в которых хочется двигаться, отдыхать от повседневных забот и находить время для себя.", "We create spaces where you want to move, take a break from daily worries and find time for yourself.")}</p>
<p>${s("Всё началось с одной небольшой студии в Ваке. Сегодня это три студии, массажный кабинет и сообщество девушек, которых объединяет движение.", "It all started with one small studio in Vake. Today it is three studios, a massage room and a community of women who love to move.")}</p>
<p><a class="more" href="${c.url("about")}">${s("Наша история", "Our story")}${AR}</a></p></div><div class="ph tall">${img("floor", s("Девушки на тренировке", "Women in class"), { pos: "50% 62%" })}</div></div>${stats(c)}</section>
${trial(c, c.lang + "h")}
<section class="band lt"><div class="in"><div class="head"><h2>${s("Три студии, один абонемент", "Three studios, one membership")}</h2><a class="more" href="${c.url("studios")}">${s("Подробнее о студиях", "More about the studios")}${AR}</a></div>${studioCards(c)}</div></section>
${app(c)}
<section class="flush lt" style="padding-top:0"><div class="stage neba dk">${img("massage")}<div class="glass"><h2>${s("Массажный кабинет NEBA", "NEBA massage room")}</h2><p class="lead">${s("Место, где можно замедлиться и восстановить силы после тренировки или просто долгого дня.", "A place to slow down and recover after a class, or simply after a long day.")}</p><div class="cta"><a class="btn" href="${LINKS.massage}" ${ext}>${s("Записаться на массаж", "Book a massage")}</a></div></div><div class="pair"><div class="ph">${img("massage", s("Массажный кабинет", "Massage room"))}</div><div class="ph">${img("massage2", s("Массажный кабинет", "Massage room"))}</div></div></div></section>
<section class="band lt"><div class="in faq"><h2>${s("Частые вопросы", "Common questions")}</h2><div>${FAQ.map((f, i) => `<details class="glass"${i ? "" : " open"}><summary>${t(f.q)}</summary><p>${t(f.a)}</p></details>`).join("")}</div></div></section>`;
};

const about = (c: Ctx) => {
  const { t, s, img } = kit(c);
  const why: [T, T][] = [
    [["Нагрузка под вас", "A load that fits you"], ["Тренер учитывает ваши цели, подготовку и особенности. Новичкам не страшно, опытным не скучно.", "The trainer considers your goals, level and body. Beginners feel safe, and experienced athletes stay challenged."]],
    [["Никакого осуждения", "No judgment"], ["Каждая клиентка важна. Мы создаём атмосферу, где можно быть собой.", "Every client matters. We keep an atmosphere where you can be yourself."]],
    [["Поддержка группы", "A supportive group"], ["Участницы мотивируют друг друга, делятся успехами и вместе радуются каждому шагу.", "Members motivate each other, share their wins and celebrate every step together."]],
    [["Разные тренировки", "Variety"], ["Мы сочетаем разные методики, поэтому занятия не повторяются, а тело развивается равномерно.", "We combine different methods, so classes don't repeat and the body develops evenly."]],
  ];
  return `${top(`${img("team", s("Девушки Lady Stretch в зале с гамаками", "Lady Stretch women in the hammock hall"), { eager: true, pos: "50% 58%" })}`, `<h1>${s("Всё началось с одной студии в Ваке", "It all began with one studio in Vake")}</h1><p class="lead">${s("Сегодня у Lady Stretch три студии в Тбилиси и сообщество девушек, которых объединяет любовь к движению и заботе о себе.", "Today Lady Stretch has three studios in Tbilisi and a community of women who love to move and take care of themselves.")}</p>`)}
<section class="band lt">${stats(c, " first")}
<div class="in" style="margin-top:clamp(64px,8vw,120px)"><h2 style="margin-bottom:clamp(28px,4vw,56px)">${s("Как мы росли", "How we grew")}</h2><div class="story">${STORY.map((x) => `<article class="glass"><div class="ph">${img(x.img, t(x.title))}</div><div><p class="when">${t(x.when)}</p><h3>${t(x.title)}</h3>${x.text.map((p) => `<p>${t(p)}</p>`).join("")}</div></article>`).join("")}</div></div></section>
<section class="band lt"><div class="in duo"><div class="ph tall">${img("trainer", s("Тренер помогает на занятии", "Trainer helping in class"))}</div><div><h2>${s("Тренер занимается с каждой", "The trainer works with everyone")}</h2><div class="list">${why.map(([h, p]) => `<div class="glass"><h3>${t(h)}</h3><p>${t(p)}</p></div>`).join("")}</div></div></div></section>
<section class="flush lt"><div class="stage insta dk">${img("community", s("Групповая тренировка", "Group class"))}<div class="glass"><h2>${s("Жизнь студий в Instagram", "Studio life on Instagram")}</h2><p class="lead">${s("Растяжка, забота о теле и то, что обычно остаётся за кадром.", "Stretching, body care and what usually stays behind the scenes.")}</p><div class="cta"><a class="btn" href="${LINKS.instagram}" ${ext}>@ladystretch_tbilisi</a></div></div></div></section>
${trial(c, c.lang + "a")}`;
};

const training = (c: Ctx) => {
  const { t, s, img } = kit(c);
  return `${top(`${img("t-aero", s("Аэростретчинг", "Aero stretching"), { eager: true, pos: "70% 50%" })}`, `<h1>${s("Двенадцать направлений для любого уровня", "Twelve classes for every level")}</h1><p class="lead">${s("Вы не привязаны к группе и времени: приходите на то занятие, которое подходит сегодня. Не знаете, с чего начать? Попробуйте одно за ", "You aren't tied to one group or time: come to whichever class suits you today. Not sure where to start? Try one for ")}${TRIAL}.</p><div class="cta"><a class="btn" href="${c.url("training", "trial")}">${s("Записаться на пробное", "Book a trial")}</a></div>`)}
<div><nav class="jump" aria-label="${s("Направления", "Classes")}"><div class="in glass">${DIRS.map((d) => `<a href="${c.url("training", d.id)}">${t(d.name)}</a>`).join("")}<a href="${c.url("training", "more")}">${s("Другие", "More")}</a></div></nav>
<section class="band lt"><div class="in trs">${DIRS.map((d) => `<article id="${c.id(d.id)}"><div class="ph">${img(d.big!, t(d.name), { pos: d.pos })}</div><div class="glass"><h2>${t(d.name)}</h2><p class="focus">${t(d.focus)}</p><p>${t(d.text)}</p><p><a class="more" href="${wa(s("Здравствуйте! Хочу записаться на пробное занятие. Направление: ", "Hello! I'd like to book a trial class: ") + t(d.name))}" ${ext}>${s("Попробовать", "Try it")}${AR}</a></p></div></article>`).join("")}</div></section></div>
<section class="band lt" id="${c.id("more")}"><div class="in"><h2>${s("Ещё шесть направлений", "Six more classes")}</h2><div class="six">${MORE_DIRS.map((d) => `<div class="glass"><h3>${t(d.name)}</h3><p>${t(d.text)}</p></div>`).join("")}</div><p class="note">${s("Набор тренировок в студиях разный: например, TRX проходит на Палиашвили. Актуальное расписание в ", "Classes differ between studios: TRX, for example, runs at Paliashvili. See the current timetable in the ")}<a href="${LINKS.app}" ${ext}>${s("приложении", "app")}</a>.</p></div></section>
${trial(c, c.lang + "t")}`;
};

const studios = (c: Ctx) => {
  const { t, s, img } = kit(c);
  return `${top(`${img("vake", "", { eager: true, pos: "50% 45%" })}`, `<h1>${s("Три студии в Тбилиси", "Three studios in Tbilisi")}</h1><p class="lead">${s("Один абонемент действует во всех трёх. Занимайтесь там, где удобно сегодня. Мы открыты каждый день с 9:00 до 21:00.", "One membership works in all three, so train wherever suits you today. We are open every day from 9:00 to 21:00.")}</p>`)}
${STUDIOS.map((x) => `<section class="band studio lt" id="${c.id(x.id)}"><div class="in"><div class="gal n${x.photos.length}">${x.photos.map((p) => `<div class="ph">${img(p, `${s("Студия", "Studio")}: ${t(x.full)}`)}</div>`).join("")}</div>
<div class="sinfo glass"><div><h2>${t(x.street)}</h2><p class="when">${t(x.area)}. ${t(x.since)}</p></div><div><p class="lead">${t(x.about)}</p><p>${t(x.full)}<br>${t(x.near)}</p>
<div class="cta"><a class="btn dark" href="${wa(s("Здравствуйте! Хочу записаться на пробное занятие. Студия: ", "Hello! I'd like to book a trial class. Studio: ") + t(x.street))}" ${ext}>${s("Пробное занятие", "Trial class")}</a><a class="btn line" href="${x.map}" ${ext}>${s("Маршрут", "Directions")}</a></div></div></div></div></section>`).join("")}
<section class="band dk"><div class="in"><h2>${s("Всё нужное уже в студии", "Everything you need is here")}</h2><ul class="am">${AMENITIES.map((a) => `<li class="glass">${t(a)}</li>`).join("")}</ul></div></section>
${trial(c, c.lang + "s")}`;
};

const contacts = (c: Ctx) => {
  const { t, s, img } = kit(c);
  const job = s("Здравствуйте! Хочу работать в Lady Stretch.", "Hello! I'd like to work at Lady Stretch.");
  return `${top(`${img("sab2", s("Зона отдыха в студии", "Studio lounge"), { eager: true, pos: "50% 75%" })}`, `<h1>${s("Напишите нам или позвоните", "Write to us or call")}</h1><p class="lead">${s("Запишем на пробное, подскажем направление и ответим на вопросы.", "We will book your trial, suggest a class and answer your questions.")}</p><p class="tel"><a href="tel:+${WA}">${PHONE}</a></p>
<div class="cta"><a class="btn" href="https://wa.me/${WA}" ${ext}>WhatsApp</a><a class="btn line" href="${LINKS.messenger}" ${ext}>Messenger</a><a class="btn line" href="${LINKS.instagram}" ${ext}>Instagram</a></div><p><a href="mailto:${MAIL}">${MAIL}</a></p>`)}
<section class="band lt"><div class="in"><h2>${s("Где нас найти", "Where to find us")}</h2><div class="addr">${STUDIOS.map((x) => `<div class="glass"><h3>${t(x.street)}</h3><p>${t(x.area)}. ${t(x.near)}.<br>${s("Каждый день с 9:00 до 21:00", "Every day, 9:00 to 21:00")}</p><a class="more" href="${x.map}" ${ext}>${s("Открыть на карте", "Open in Maps")}${AR}</a></div>`).join("")}</div></div></section>
<section class="band dk" id="${c.id("corporate")}"><div class="in duo top-al"><div><h2>${s("Тренировки для вашей команды", "Classes for your team")}</h2><p class="lead">${s("Программы для компаний: здоровье сотрудников, сплочение команды и меньше выгорания.", "Programmes for companies: healthier people, a closer team and less burnout.")}</p><div class="cta"><a class="btn" href="${wa(s("Здравствуйте! Интересуют занятия для нашей компании.", "Hello! We are interested in classes for our company."))}" ${ext}>${s("Обсудить условия", "Discuss terms")}</a></div></div><ul class="ticks">${CORPORATE.map((x) => `<li class="glass">${t(x)}</li>`).join("")}</ul></div></section>
<section class="band lt" id="${c.id("job")}"><div class="in duo top-al"><div><h2>${s("Работа в Lady Stretch", "Work at Lady Stretch")}</h2><p class="lead">${s("Выберите вакансию, и мы продолжим в WhatsApp.", "Choose a role and we will continue on WhatsApp.")}</p></div>
<form class="pick glass" data-wa="${job}"><fieldset><legend>${s("Вакансия", "Role")}</legend><div class="opts small">${JOBS.map((j, i) => `<label><input type="radio" name="${c.lang}-job" id="${c.lang}-j${i}" value="${s("Вакансия", "Role")}: ${t(j)}"${i ? "" : " checked"}><span>${t(j)}</span></label>`).join("")}</div></fieldset><div class="cta"><a class="btn dark" data-send href="${wa(job)}" ${ext}>${s("Откликнуться", "Apply")}</a></div></form></div></section>`;
};

export const BODY: Record<Key, (c: Ctx) => string> = { "": home, about, training, studios, contacts };

export function header(c: Ctx, key: Key) {
  const { t, s } = kit(c);
  const other: Lang = c.lang === "ru" ? "en" : "ru";
  const items = KEYS.slice(1).map((k) => `<a href="${c.url(k)}"${k === key ? ' aria-current="page"' : ""}>${t(META[k].nav)}</a>`).join("");
  return `<header class="hd"><div class="hd-in"><a class="logo" href="${c.url("")}" aria-label="Lady Stretch"></a>
<nav aria-label="${s("Разделы", "Sections")}">${items}<a class="only" href="${LINKS.app}" ${ext}>${s("Войти в приложение", "Log in to the app")}</a></nav>
<a class="lng" href="${c.url(key, undefined, other)}" lang="${other}" aria-label="${other === "en" ? "English" : "Русский"}">${other === "en" ? "EN" : "RU"}</a>
<a class="lng enter" href="${LINKS.app}" ${ext}>${s("Войти", "Log in")}</a>
<a class="btn sm" href="${c.url(key === "contacts" ? "" : key, "trial")}">${s("Пробное", "Trial")}</a>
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

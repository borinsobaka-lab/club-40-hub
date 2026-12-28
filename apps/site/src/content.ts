/**
 * Тексты и данные сайта. Каждый текст: [русский, английский].
 * Правила текстов (решение владельца 2026-11-17): без длинных тире и
 * оборотов «не только…, но и».
 */
export type T = readonly [ru: string, en: string];

export const PHONE = "+995 591 288 682";
export const WA = "995591288682";
export const MAIL = "ladystretch.georgia@gmail.com";
export const LINKS = {
  app: "https://app.lady-stretch.one",
  privacy: "https://app.lady-stretch.one/privacy",
  instagram: "https://www.instagram.com/ladystretch_tbilisi/",
  facebook: "https://www.facebook.com/p/Lady-Stretch-Tbilisi-61550881054749/",
  messenger: "https://m.me/61550881054749",
  massage: "https://booking.neba.space",
  contractVake: "https://docs.google.com/document/d/1jmdvxatoH1IIRylP67bG9B4LjdW2Jtrs/edit",
  contractSaburtalo: "https://docs.google.com/document/d/1DtRb6He3lZy5oaFZ1XtY5twoidW6i751/edit",
};
/** Цена пробного: «Номенклатуры» портала. */
export const TRIAL = "14 ₾";

export type Studio = {
  id: string; area: T; street: T; full: T; since: T; near: T; about: T;
  map: string; photos: string[];
};
export const STUDIOS: Studio[] = [
  {
    id: "vake", area: ["Ваке", "Vake"], street: ["Чавчавадзе, 51", "51 Chavchavadze"],
    full: ["Проспект Ильи Чавчавадзе, 51", "51 Ilia Chavchavadze Avenue"],
    since: ["Открыта в 2023 году", "Opened in 2023"],
    near: ["3 минуты пешком от парка Ваке", "3 minutes on foot from Vake Park"],
    about: ["Наша первая студия в Тбилиси. Самая первая и самая душевная.", "Our first studio in Tbilisi, and the one with the most soul."], map: "https://maps.app.goo.gl/vmuNjcVWe16AUwVN9", photos: ["vake", "vake2", "vake3"],
  },
  {
    id: "saburtalo", area: ["Сабуртало", "Saburtalo"], street: ["Нуцубидзе, 125а", "125a Nutsubidze"],
    full: ["Улица Шалвы Нуцубидзе, 125а", "125a Shalva Nutsubidze Street"],
    since: ["Открыта в 2024 году", "Opened in 2024"],
    near: ["5 минут от метро «Важа-Пшавела» и ТЦ City Mall", "5 minutes from Vazha-Pshavela metro and City Mall"],
    about: ["Просторная и светлая, с зоной отдыха, станками для барре и отдельным залом для персональных занятий.", "Bright and spacious, with a lounge, barre stations and a separate room for personal training."],
    map: "https://maps.app.goo.gl/wiH3PYwHQFHEV5BT8", photos: ["sab2", "sab", "sab3"],
  },
  {
    id: "paliashvili", area: ["Ваке", "Vake"], street: ["Палиашвили, 11а", "11a Paliashvili"],
    full: ["Улица Захария Палиашвили, 11а", "11a Zakaria Paliashvili Street"],
    since: ["С нами с ноября 2026", "With us since November 2026"],
    near: ["Тренировки в петлях TRX", "TRX strap classes"],
    about: ["Бывшая студия Elastic и самый большой зал: группы до 12 человек.", "Formerly the Elastic studio, with our largest groups: up to 12 people."],
    map: "https://maps.app.goo.gl/X3VjRG3c4AeZef8V9", photos: ["group"],
  },
];
export const AMENITIES: T[] = [
  ["Весь нужный инвентарь", "All the equipment you need"], ["Шкафчики с замками", "Lockers"],
  ["Кулер с водой", "Drinking water"], ["Гамаки для аэростретчинга", "Aero stretching hammocks"],
  ["Весы", "Scales"], ["Уходовые средства", "Care products"], ["Парковка", "Parking"],
];

export type Dir = { id: string; name: T; focus: T; short: T; text: T; img?: string; big?: string; pos?: string };
/** Главные шесть (с фото и якорями старого сайта). */
export const DIRS: Dir[] = [
  { id: "stretching", img: "classic", big: "t-classic", name: ["Классическая растяжка", "Classic stretching"],
    focus: ["Гибкость, координация, осанка", "Flexibility, coordination, posture"],
    short: ["Гибкость всего тела и путь к шпагату в вашем темпе.", "Whole-body flexibility, and the splits at your own pace."],
    text: ["Авторская программа, которая развивает гибкость. Упражнения помогают хорошо растянуться, снять напряжение и улучшить самочувствие. Заниматься можно в любом возрасте и с любым уровнем подготовки.", "Our own programme for building flexibility. The exercises help you stretch well, release tension and feel better. You can start at any age and any fitness level."] },
  { id: "aero", img: "aero", big: "t-aero", pos: "70% 50%", name: ["Аэростретчинг", "Aero stretching"],
    focus: ["Мягкое вытяжение, снятие стресса", "Gentle traction, stress relief"],
    short: ["Растяжка в гамаках: гамак держит часть веса, мышцы тянутся мягче.", "Stretching in hammocks that carry part of your weight."],
    text: ["Тренировка в гамаках на растяжку мышц всего тела. Гамак берёт на себя часть веса, поэтому мышцы тянутся мягче и глубже, чем на коврике, а позвоночник получает естественное вытяжение. Опыт не нужен.", "A hammock class that stretches the whole body. The hammock carries part of your weight, so muscles stretch more gently and deeply than on a mat, and the spine gets natural traction. No experience needed."] },
  { id: "pump", img: "pump", big: "pump", pos: "60% 30%", name: ["Растяжка с подкачкой", "Stretching with toning"],
    focus: ["Сила, выносливость, тонус", "Strength, stamina, tone"],
    short: ["Упражнения с резинками и весом, затем глубокая растяжка.", "Bands and weights first, then a deep stretch."],
    text: ["Растяжка и активная работа с отягощениями на одном занятии. Прорабатываем ноги, ягодицы, спину, руки и пресс. Разогретые мышцы лучше тянутся, поэтому и шпагат становится ближе.", "Stretching and active work with weights in one class. We train legs, glutes, back, arms and abs. Warm muscles stretch better, so the splits get closer too."] },
  { id: "back", img: "back", big: "t-back", name: ["Здоровая спина", "Healthy back"],
    focus: ["Восстановление, осанка, контроль", "Recovery, posture, control"],
    short: ["Для тех, кто много сидит: укрепляем спину и снимаем зажимы.", "For people who sit a lot: a stronger back, less tightness."],
    text: ["Программа для мышечного корсета спины. Помогает справиться с последствиями сидячей работы и малоподвижного образа жизни, вернуть осанку и снять напряжение в шее и пояснице.", "A programme for the muscles that support your spine. It helps with the effects of desk work and a sedentary lifestyle, restores posture and eases tension in the neck and lower back."] },
  { id: "pilates", img: "pilates", big: "t-pilates", name: ["Пилатес", "Pilates"],
    focus: ["Кор, баланс, координация", "Core, balance, coordination"],
    short: ["Плавные упражнения на глубокие мышцы и осанку.", "Smooth, controlled work for deep muscles and posture."],
    text: ["Осознанные плавные движения в ритме дыхания. Главный акцент на глубокие мышцы живота и спины, которые отвечают за осанку. Без прыжков и ударов, поэтому тренировка бережна к суставам.", "Mindful, smooth movement in rhythm with your breath. The focus is on the deep abdominal and back muscles that hold your posture. No jumps or impact, so it is kind to your joints."] },
  { id: "strength", img: "core", big: "core", pos: "65% 50%", name: ["Силовая тренировка", "Strength training"],
    focus: ["Сила, рельеф, выносливость", "Strength, definition, stamina"],
    short: ["Всё тело за одно занятие: собственный вес и гантели.", "The whole body in one class, with bodyweight and dumbbells."],
    text: ["Комплексное занятие на основные группы мышц: ноги, ягодицы, спину, грудь, плечи, руки и пресс. Работаем с собственным весом и отягощениями, нагрузку тренер подбирает под вас.", "A full session for the main muscle groups: legs, glutes, back, chest, shoulders, arms and abs. We use bodyweight and weights, and the trainer adjusts the load to you."] },
];
/** Остальные направления из расписания портала (декабрь 2026). */
export const MORE_DIRS: { name: T; text: T }[] = [
  { name: ["Ягодицы и пресс", "Glutes and abs"], text: ["Укрепление и растяжка нижней части тела.", "Strengthening and stretching for the lower body."] },
  { name: ["Барре", "Barre"], text: ["Элементы балета и пилатеса у станка.", "Ballet and Pilates moves at the barre."] },
  { name: ["Йога", "Yoga"], text: ["Осознанное движение, дыхание и спокойствие.", "Mindful movement, breath and calm."] },
  { name: ["Функциональный тренинг", "Functional training"], text: ["Сила, баланс и подвижность для обычной жизни.", "Strength, balance and mobility for daily life."] },
  { name: ["Пилатес в TRX", "TRX Pilates"], text: ["Принципы пилатеса и подвесные петли.", "Pilates principles with suspension straps."] },
  { name: ["Sculpt TRX", "Sculpt TRX"], text: ["Силовая работа с петлями на всё тело.", "Whole-body strength work with straps."] },
];

export const STATS: { n: string; t: T }[] = [
  { n: "3 500+", t: ["девушек уже занимались у нас", "women have trained with us"] },
  { n: "10 000+", t: ["групповых тренировок проведено", "group classes held"] },
  { n: "45 000+", t: ["посещений за всё время", "visits so far"] },
  { n: "2023", t: ["год, когда всё началось", "the year it all began"] },
];

export const STORY: { when: T; title: T; text: T[]; img: string }[] = [
  { when: ["Октябрь 2023", "October 2023"], title: ["С этого всё началось", "How it all began"], img: "vake2", text: [
    ["Мы открыли первую студию Lady Stretch в районе Ваке. Хотелось создать место, куда приятно приходить ради тренировок и ради самой атмосферы.", "We opened the first Lady Stretch studio in Vake. We wanted a place you would enjoy coming to for the training and for the atmosphere itself."],
    ["Уютное пространство, небольшие группы, внимательные тренеры и ощущение, что здесь тебе всегда рады.", "A cosy space, small groups, attentive trainers and the feeling that you are always welcome."]] },
  { when: ["Август 2024", "August 2024"], title: ["Нас стало больше", "We grew"], img: "sab2", text: [
    ["Открылась вторая студия, в Сабуртало. Она просторнее, но мы сохранили самое важное: домашнюю атмосферу, небольшие группы и внимание к каждой девушке.", "The second studio opened in Saburtalo. It is more spacious, but we kept what matters most: a homely atmosphere, small groups and attention to every woman."]] },
  { when: ["Июнь 2026", "June 2026"], title: ["Время для отдыха", "Time to rest"], img: "massage2", text: [
    ["Мы открыли массажный кабинет NEBA. Это ещё одно уютное пространство, где можно замедлиться, отвлечься от забот и восстановить силы.", "We opened the NEBA massage room: one more cosy space to slow down, step away from daily worries and recover."]] },
  { when: ["Ноябрь 2026", "November 2026"], title: ["Три студии", "Three studios"], img: "group", text: [
    ["К нам присоединилась студия Elastic в Ваке. Стало ещё больше тренировок, тренеров и удобных адресов, а один абонемент действует во всех трёх студиях.", "The Elastic studio in Vake joined us. There are now more classes, more trainers and more convenient addresses, and one membership works in all three studios."]] },
];

export const FAQ: { q: T; a: T }[] = [
  { q: ["Я никогда не занималась растяжкой. Мне подойдёт?", "I have never done stretching. Is it for me?"], a: ["Да. Тренер подбирает упражнения под ваши возможности и следит за техникой. Начать можно в любом возрасте и с любой подготовкой.", "Yes. The trainer adjusts the exercises to you and watches your technique. You can start at any age and any fitness level."] },
  { q: ["Сколько человек в группе?", "How many people are in a group?"], a: ["На Чавчавадзе до 8, на Нуцубидзе до 10, на Палиашвили до 12. На занятиях в гамаках до 6.", "Up to 8 at Chavchavadze, up to 10 at Nutsubidze and up to 12 at Paliashvili. Hammock classes take up to 6."] },
  { q: ["Что взять с собой?", "What should I bring?"], a: ["Удобную форму и носки. Для занятия Sculpt TRX нужны кроссовки. Коврики, гамаки, роллы и вода есть в студии.", "Comfortable clothes and socks. For Sculpt TRX, bring trainers. Mats, hammocks, rollers and water are at the studio."] },
  { q: ["Абонемент действует во всех студиях?", "Does a membership work in every studio?"], a: ["Да, с одним абонементом можно заниматься в любой из трёх студий.", "Yes, one membership covers all three studios."] },
  { q: ["Как записываться после пробного?", "How do I book after the trial?"], a: ["В приложении Lady Stretch: там расписание всех студий, запись, отмена и остаток занятий.", "In the Lady Stretch app: it has the timetable for all studios, booking, cancelling and your remaining classes."] },
];

export const JOBS: T[] = [["Тренер по стретчингу", "Stretching trainer"], ["Администратор студии", "Studio administrator"], ["Управляющий студии", "Studio manager"], ["Менеджер по работе с клиентами", "Client manager"], ["Другое", "Other"]];

export const CORPORATE: T[] = [
  ["Бесплатная пробная неделя для сотрудников по промокоду", "A free trial week for employees with a promo code"],
  ["Корпоративные тарифы на абонементы", "Corporate membership rates"],
  ["Закрытые тренировки в удобное для вас время", "Private classes at a time that suits you"],
  ["Выездные демонстрационные тренировки у вас в офисе", "Demo classes at your office"],
  ["Спортивные мероприятия для команды", "Sports events for the team"],
];

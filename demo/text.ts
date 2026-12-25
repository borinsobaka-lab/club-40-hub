/** Вымышленный бренд демо и замены в текстах — общие для кода и для базы. */
export const BRAND = "Nova Studio";

const PAIRS: [RegExp, string][] = [
  [/₾/g, "₽"],
  [/\bв лари\b/g, "в рублях"],
  [/для лари/g, "для рублей"],
  [/В лари/g, "В рублях"],
  [/лари(?=[\s,.)«»]|$)/g, "рублей"],
  [/\bLady Stretch\b/g, BRAND],
  [/Скрипты LS/g, "Скрипты"],
  [/«Скриптах LS»/g, "«Скриптах»"],
  [/@ladystretch_tbilisi/g, "@nova.studio.demo"],
  [/ladystretch_tbilisi/g, "nova.studio.demo"],
  [/https:\/\/t\.me\/ls_saburtalo/g, "https://t.me/nova_studio_demo"],
  [/в Тбилиси/g, "в Москве"],
  [/Тбилиси/g, "Москва"],
  [/в районе Ваке/g, "на Арбате"],
  [/в Ваке и Сабуртало/g, "на Арбате, Соколе и в Хамовниках"],
  [/— в Сабуртало/g, "— на Соколе"],
  [/в Сабуртало/g, "на Соколе"],
  [/студия Elastic в Ваке/g, "студия в Хамовниках"],
  [/в Ваке/g, "на Арбате"],
  [/Сабуртало/g, "Сокол"],
  [/Ваке/g, "Арбат"],
  [/массажный кабинет NEBA/g, "массажный кабинет"],
  [/в Грузии/g, "в России"],
  [/Грузия, \+995/g, "Россия, +7"],
  [/\+995 555 12 34 56/g, "+7 900 000-00-00"],
  [/@base40_bot/g, "@nova_studio_demo_bot"],
  [/https:\/\/booking\.neba\.space\/?/g, "https://example.com/"],
  [/https:\/\/wa\.me\/995591288682/g, "https://example.com/"],
  [/https:\/\/m\.me\/61550881054749/g, "https://example.com/"],
  [/https:\/\/app\.(base40\.fit|lady-stretch\.one)/g, "https://app.nova.example"],
  [/https:\/\/admin\.base40\.fit/g, "https://nova.example"],
  [/app\.(base40\.fit|lady-stretch\.one)/g, "app.nova.example"],
  [/\bBase40\b/g, BRAND],
  [/ ?\(?NEBA\)?/g, ""],
];

export function demoText(s: string): string {
  return PAIRS.reduce((acc, [from, to]) => acc.replace(from, to), s);
}

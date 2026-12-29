/**
 * Иконки бокового меню — Solar, вынутые из @solar-icons/react: Outline для
 * обычного пункта, BoldDuotone для активного.
 *
 * Пакет кладёт в каждую иконку все шесть начертаний: двадцать иконок меню
 * прибавляли к бандлу ~226 kB (51 kB gzip), из которых нужно два. Скрипт
 * рендерит нужные начертания в статичную разметку и пишет готовые
 * компоненты в src/components/nav-icons.tsx; сам пакет — только devDependency.
 *
 * Запуск: bun run scripts/gen-nav-icons.ts. Добавляя пункт меню — допиши
 * иконку в ICONS (имя как на solar-icons.vercel.app, путь — категория в пакете).
 */
import { writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const ICONS: Record<string, string> = {
  Alarm: "time",
  Bag3: "shopping",
  Bell: "notifications",
  BellBing: "notifications",
  BillList: "money",
  Bolt: "ui",
  Buildings2: "building",
  Book: "school",
  Book2: "school",
  BookBookmark: "school",
  CalendarAdd: "time",
  CalendarMinimalistic: "time",
  Card: "money",
  Case: "school",
  City: "building",
  Chart2: "business",
  ChartSquare: "business",
  ChatRoundDots: "messages",
  ChatRoundLine: "messages",
  ClipboardCheck: "notes",
  ClipboardList: "notes",
  ClipboardRemove: "notes",
  Crown: "ui",
  CupStar: "ui",
  Diploma: "school",
  DocumentText: "notes",
  Documents: "notes",
  Dumbbell: "sports",
  DumbbellSmall: "sports",
  Fire: "nature",
  Flag: "ui",
  Folder: "folders",
  FolderOpen: "folders",
  Gift: "ui",
  GraphNewUp: "business",
  GraphUp: "business",
  HandHeart: "hands",
  HandShake: "hands",
  HashtagCircle: "it",
  Heart: "like",
  History: "time",
  HomeSmile: "ui",
  Letter: "messages",
  Lightbulb: "devices",
  MapPoint: "map",
  Microphone: "video",
  MoneyBag: "money",
  Notebook: "notes",
  PhoneCallingRounded: "call",
  PieChart2: "business",
  QuestionCircle: "ui",
  Rocket: "astronomy",
  Settings: "settings",
  ShieldCheck: "security",
  ShieldUser: "security",
  Smartphone: "devices",
  SquareAcademicCap: "school",
  Soundwave: "video",
  StarShine: "like",
  Structure: "it",
  StarsMinimalistic: "astronomy",
  TagPrice: "money",
  Target: "ui",
  TicketSale: "money",
  DownloadMinimalistic: "arrows-action",
  UploadMinimalistic: "arrows-action",
  UserId: "users",
  UsersGroupRounded: "users",
  WalletMoney: "money",
  Widget3: "settings",
  Widget5: "settings",
};

// HTML-атрибуты → JSX-пропсы (stroke-width → strokeWidth), пустые теги — самозакрывающиеся.
const toJsx = (markup: string) =>
  markup
    .replace(
      / ([a-z]+)-([a-z]+)=/g,
      (_, a: string, b: string) => ` ${a}${b[0].toUpperCase()}${b.slice(1)}=`,
    )
    .replace(/<(path|circle|rect|ellipse|line)([^>]*)><\/\1>/g, "<$1$2 />");

// Координаты в d="…" у Solar — до 5 знаков после запятой; в сетке 24×24
// сотые доли — это сотые доли пикселя, глазом не отличить, а файл (и чанк
// меню, который грузит каждая страница) худеет на треть.
const roundPaths = (markup: string) =>
  markup.replace(/ d="([^"]*)"/g, (_, d: string) => {
    const short = d.replace(/-?\d*\.\d+/g, (n) => {
      const r = Number(Number(n).toFixed(2)).toString();
      return r === "-0" ? "0" : r.replace(/^(-?)0\./, "$1.");
    });
    return ` d="${short}"`;
  });

const WEIGHTS = { outline: "Outline", active: "BoldDuotone" } as const;

const jsxOf = (inner: string) =>
  `<>\n      ${toJsx(roundPaths(inner)).replace(/></g, ">\n      <")}\n    </>`;

const render = (Icon: Parameters<typeof createElement>[0], weight: string) => {
  const svg = renderToStaticMarkup(createElement(Icon, { weight }));
  const inner = svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
  return jsxOf(inner);
};

const block = async (name: string, category: string) => {
  const mod = await import(`@solar-icons/react/ssr/${category}/${name}`);
  const variants = Object.entries(WEIGHTS)
    .map(([key, weight]) => `    ${key}: ${render(mod.default, weight)},`)
    .join("\n");
  return `export const ${name} = navIcon("${name}", {\n${variants}\n});`;
};

// Иконки Solar новее пакета 1.1.1: в 2.x другие пути и имена, а нужна одна —
// разметка взята из набора как есть (icon-sets.iconify.design/solar/flower-outline).
const EXTRA: Record<string, Record<keyof typeof WEIGHTS, string>> = {
  Flower: {
    outline: `<g fill="currentColor" fill-rule="evenodd" clip-rule="evenodd"><path d="M12.0003 9.34198C13.7951 9.34198 15.2503 10.797 15.2503 12.592C15.25 14.3866 13.795 15.842 12.0003 15.842C10.2056 15.842 8.75059 14.3866 8.75027 12.592C8.75027 10.797 10.2054 9.34198 12.0003 9.34198ZM12.0003 10.842C11.0337 10.842 10.2503 11.6255 10.2503 12.592C10.2506 13.5582 11.034 14.342 12.0003 14.342C12.9666 14.342 13.75 13.5582 13.7503 12.592C13.7503 11.6255 12.9668 10.842 12.0003 10.842Z"/><path d="M9.29226 2.73553C10.9007 1.54474 13.0989 1.54474 14.7073 2.73553C15.8738 3.59924 16.5281 4.94198 16.5462 6.33416C17.8758 5.921 19.3555 6.12845 20.5374 6.97088C22.1669 8.13267 22.8466 10.2236 22.2112 12.1213C21.7501 13.4974 20.6742 14.5344 19.3557 14.9816C20.1598 16.1187 20.4198 17.5902 19.9837 18.9748C19.3821 20.8832 17.6046 22.175 15.6038 22.1574C14.1526 22.1441 12.8321 21.4429 11.9993 20.3273C11.1664 21.4425 9.84769 22.1443 8.39675 22.1574C6.39587 22.1751 4.61739 20.8833 4.01589 18.9748C3.57986 17.5905 3.83924 16.1185 4.64285 14.9816C3.3248 14.5342 2.24929 13.4971 1.78835 12.1213C1.15297 10.2237 1.83302 8.13274 3.46218 6.97088C4.64402 6.12847 6.12378 5.9211 7.45339 6.33416C7.47142 4.94217 8.12609 3.59926 9.29226 2.73553ZM13.8147 3.94061C12.7366 3.1424 11.263 3.1424 10.1848 3.94061C9.107 4.7389 8.67667 6.14818 9.12527 7.41229C9.23617 7.72536 9.12832 8.07442 8.85964 8.26971C8.59079 8.46473 8.2246 8.4604 7.96121 8.25799C6.89759 7.44068 5.42457 7.41387 4.3323 8.19256C3.24051 8.97147 2.78535 10.3729 3.21121 11.6447C3.63723 12.9162 4.84426 13.7605 6.18484 13.7248C6.51708 13.7159 6.81553 13.9272 6.91824 14.2433C7.02057 14.5592 6.90382 14.905 6.63015 15.093C5.52436 15.8521 5.04353 17.2453 5.44656 18.5246C5.84989 19.8037 7.04199 20.6692 8.38308 20.6574C9.72425 20.6453 10.9003 19.7581 11.2805 18.4719C11.3747 18.1533 11.6681 17.9349 12.0003 17.9347C12.3324 17.9349 12.6248 18.1534 12.719 18.4719C13.0992 19.758 14.2754 20.6451 15.6165 20.6574C16.9576 20.6694 18.1496 19.8037 18.553 18.5246C18.9561 17.2451 18.4755 15.852 17.3694 15.093C17.0959 14.905 16.9791 14.5591 17.0813 14.2433C17.184 13.9273 17.4826 13.716 17.8147 13.7248C19.1554 13.7607 20.3622 12.9162 20.7884 11.6447C21.2143 10.3727 20.7594 8.9714 19.6673 8.19256C18.575 7.41386 17.102 7.44063 16.0384 8.25799C15.7749 8.46019 15.4087 8.46495 15.1399 8.26971C14.8713 8.07446 14.7635 7.72527 14.8743 7.41229C15.323 6.14799 14.8929 4.73884 13.8147 3.94061Z"/></g>`,
    active: `<g fill="currentColor" fill-rule="evenodd" clip-rule="evenodd"><path d="M8.41836 7.66302C7.85936 6.08782 8.39516 4.33242 9.73856 3.33792C11.0819 2.34342 12.9173 2.34342 14.2606 3.33792C15.604 4.33242 16.1398 6.08782 15.5808 7.66302C16.906 6.64462 18.7412 6.61172 20.1021 7.58192C21.463 8.55222 22.0302 10.2978 21.4995 11.8827C20.9688 13.4676 19.4648 14.5196 17.794 14.4747C19.1721 15.4204 19.7705 17.1556 19.2683 18.7497C18.766 20.3439 17.2811 21.4227 15.6098 21.4078C13.9385 21.3928 12.4732 20.2875 11.9996 18.6846C11.526 20.2875 10.0607 21.3928 8.38936 21.4078C6.71806 21.4227 5.23316 20.3439 4.73086 18.7497C4.22866 17.1556 4.82706 15.4204 6.20516 14.4747C4.53436 14.5196 3.03036 13.4676 2.49966 11.8827C1.96896 10.2978 2.53616 8.55222 3.89706 7.58192C5.25796 6.61172 7.09316 6.64462 8.41836 7.66302Z" opacity=".5"/><path d="M14.5 12.5919C14.5 13.9726 13.3807 15.0919 12 15.0919C10.6193 15.0919 9.5 13.9726 9.5 12.5919C9.5 11.2112 10.6193 10.092 12 10.092C13.3807 10.092 14.5 11.2112 14.5 12.5919Z"/></g>`,
  },
};

const extraBlock = (name: string) => {
  const variants = Object.keys(WEIGHTS)
    .map((key) => `    ${key}: ${jsxOf(EXTRA[name][key as keyof typeof WEIGHTS])},`)
    .join("\n");
  return `export const ${name} = navIcon("${name}", {\n${variants}\n});`;
};

const blocks: string[] = [];
for (const [name, category] of Object.entries(ICONS)) blocks.push(await block(name, category));
for (const name of Object.keys(EXTRA)) blocks.push(extraBlock(name));

writeFileSync(
  "src/components/nav-icons.tsx",
  `/**
 * Иконки бокового меню: Solar, Outline у обычного пункта и BoldDuotone
 * у активного (проп \`active\`).
 * Файл сгенерирован scripts/gen-nav-icons.ts — руками не править.
 */
import { forwardRef, type ReactNode, type SVGProps } from "react";

export type NavIcon = ReturnType<typeof navIcon>;

type NavIconProps = SVGProps<SVGSVGElement> & { active?: boolean };

export function navIcon(displayName: string, paths: { outline: ReactNode; active: ReactNode }) {
  const Comp = forwardRef<SVGSVGElement, NavIconProps>(function Comp({ active, ...props }, ref) {
    return (
      <svg ref={ref} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" {...props}>
        {active ? paths.active : paths.outline}
      </svg>
    );
  });
  Comp.displayName = displayName;
  return Comp;
}

${blocks.join("\n\n")}
`,
);

// Иконки, которые есть только в общем выборе иконки (lib/mark-icons.ts:
// разделы базы знаний и «Скриптов LS», базы) — отдельным чанком: грузится,
// когда такую иконку показывают или открыли выбор.
const PICK: Record<string, string> = {
  Basketball: "sports",
  Bookmark: "school",
  Box: "ui",
  Broom: "ui",
  Calculator: "school",
  Camera: "video",
  CartLarge: "shopping",
  Clapperboard: "video",
  CodeSquare: "it",
  Compass: "map",
  Confetti: "ui",
  CupHot: "food",
  Delivery: "ui",
  Gallery: "video",
  Global: "map",
  HeartPulse: "medicine",
  Hourglass: "time",
  Inbox: "messages",
  Key: "security",
  Laptop: "devices",
  Layers: "tools",
  Leaf: "nature",
  Like: "like",
  LockKeyhole: "security",
  MagicStick: "ui",
  MedalRibbonStar: "like",
  MedicalKit: "medicine",
  Meditation: "sports",
  MusicNote: "video",
  PaintRoller: "tools",
  Palette: "tools",
  Plain: "messages",
  Printer: "devices",
  Ranking: "sports",
  Routing2: "map",
  Running2: "sports",
  Safe2: "money",
  Shop: "shopping",
  SmileCircle: "faces",
  Stopwatch: "time",
  Stretching: "sports",
  Suitcase: "nature",
  Swimming: "sports",
  TShirt: "ui",
  User: "users",
  UserSpeakRounded: "users",
  Videocamera: "video",
};
const pick: string[] = [];
for (const [name, category] of Object.entries(PICK)) {
  if (name in ICONS) throw new Error(`${name} уже есть в ICONS — убрать из PICK`);
  pick.push(await block(name, category));
}
writeFileSync(
  "src/components/nav-icons-pick.tsx",
  `/**
 * Иконки Solar, которые есть только в выборе иконки (lib/mark-icons.ts).
 * Файл сгенерирован scripts/gen-nav-icons.ts — руками не править.
 */
import { navIcon } from "@/components/nav-icons";

${pick.join("\n\n")}
`,
);

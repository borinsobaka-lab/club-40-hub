import { invoke } from "@tauri-apps/api/core";
import { describe, type Problem } from "./problems";

export const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;

/* --- Значки ---------------------------------------------------------------- */
const PATHS = {
  gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0013 0M12 18v3"/>',
  cloud: '<path d="M7 18.5a4.5 4.5 0 01-.6-8.96A6 6 0 0118 10.6a4 4 0 01-.5 7.9"/><path d="M12 19v-6.5M9.4 15l2.6-2.6 2.6 2.6"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.2M12 16.2v.1"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.4l2.7 2.7L16 9.6"/>',
  update: '<circle cx="12" cy="12" r="9"/><path d="M12 8v7.5M8.8 12.4l3.2 3.2 3.2-3.2"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5.5 15A1.5 1.5 0 014 13.5V6a2 2 0 012-2h7.5A1.5 1.5 0 0115 5.5"/>',
  pause: '<path d="M9 6v12M15 6v12"/>',
  play: '<path d="M8 5.500v13l10.500-6.500z"/>',
  stop: '<rect x="6.500" y="6.500" width="11" height="11" rx="2.500"/>',
  down: '<path d="M7 10l5 5 5-5"/>',
  right: '<path d="M10 7l5 5-5 5"/>',
};
export type Icon = keyof typeof PATHS;

export function icon(name: Icon, size = 20): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const attrs = { viewBox: "0 0 24 24", width: size, height: size, fill: "none", stroke: "currentColor", "stroke-width": 1.9, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" };
  for (const [k, v] of Object.entries(attrs)) svg.setAttribute(k, String(v));
  svg.innerHTML = PATHS[name];
  return svg;
}

export function el(tag: string, className = "", text = ""): HTMLElement {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** Подпись кнопки меняется, только когда она другая: опрос идёт раз в секунду. */
export function setButton(button: HTMLButtonElement, label: string, mark: Icon | "spin" | "" = "") {
  const key = `${mark}|${label}`;
  if (button.dataset.key === key) return;
  button.dataset.key = key;
  button.classList.toggle("busy", mark === "spin");
  button.replaceChildren(
    ...(mark === "spin" ? [el("i", "spin")] : mark ? [icon(mark)] : []),
    el("span", "", label),
  );
}

/* --- Отклик ----------------------------------------------------------------- */
/** Щелчок трекпада на Mac. Звуков нет намеренно: они попали бы в запись. */
export function haptic(kind: "tap" | "done" = "tap") {
  invoke("haptic", { kind }).catch(() => {});
}

document.addEventListener("pointerdown", (e) => {
  const button = (e.target as Element).closest<HTMLButtonElement>("button");
  if (button && !button.disabled) haptic();
});
// Кольцо фокуса — только при работе с клавиатуры. Своя отметка, а не
// :focus-visible: его нет во встроенном браузере macOS 11.
document.addEventListener("keydown", () => document.body.classList.add("keys"), true);
document.addEventListener("pointerdown", () => document.body.classList.remove("keys"), true);
export const keyboard = () => document.body.classList.contains("keys");

// Нажатие с клавиатуры выглядит так же, как мышью.
document.addEventListener("keydown", (e) => {
  if (e.key === " " || e.key === "Enter")
    (e.target as Element).closest?.(".btn")?.classList.add("pressed");
});
for (const type of ["keyup", "focusout"])
  document.addEventListener(type, () =>
    document.querySelectorAll(".pressed").forEach((b) => b.classList.remove("pressed")),
  );

/* --- Копирование ------------------------------------------------------------ */
let context: () => string = () => "";
/** Что добавить к скопированной ошибке: версия, клуб, микрофон, состояние. */
export const setCopyContext = (fn: () => string) => (context = fn);

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Встроенный браузер старых macOS не даёт новый способ — остаётся прежний.
    const area = document.createElement("textarea");
    area.value = text;
    area.style.cssText = "position:fixed;top:0;opacity:0;user-select:text;-webkit-user-select:text";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }
}

function copyButton(problem: () => Problem): HTMLButtonElement {
  const button = el("button", "btn small") as HTMLButtonElement;
  setButton(button, "Скопировать", "copy");
  button.addEventListener("click", async () => {
    const p = problem();
    const ok = await copyText([context(), "", p.title, p.text, p.raw].filter((s, i) => s || i === 1).join("\n"));
    setButton(button, ok ? "Скопировано" : "Не удалось", ok ? "check" : "alert");
    if (ok) haptic("done");
    setTimeout(() => setButton(button, "Скопировать", "copy"), 1800);
  });
  return button;
}

/* --- Выпадающие сообщения ---------------------------------------------------- */
const MAX_TOASTS = 3;

function leave(toast: HTMLElement) {
  if (toast.classList.contains("leaving")) return;
  toast.classList.add("leaving");
  setTimeout(() => toast.remove(), 200);
}

type Kind = "bad" | "warn" | "ok";
function toast(problem: Problem, kind: Kind) {
  const box = $("toasts");
  const key = problem.title + problem.raw;
  // Та же ошибка ещё раз — счётчик, а не стопка одинаковых карточек.
  const same = [...box.children].find(
    (t) => (t as HTMLElement).dataset.key === key && !t.classList.contains("leaving"),
  ) as HTMLElement | undefined;
  if (same) {
    const count = Number(same.dataset.count ?? 1) + 1;
    same.dataset.count = String(count);
    same.querySelector(".count")?.remove();
    same.querySelector(".msg-title")!.append(el("span", "count", `×${count}`));
    return;
  }
  const ok = kind !== "bad";
  const node = el("div", `toast ${kind}`);
  node.dataset.key = key;
  const mark = el("span", "msg-icon");
  mark.append(icon(kind === "ok" ? "check" : "alert", 22));
  const main = el("div", "msg-main");
  main.append(el("div", "msg-title", problem.title));
  if (problem.text) main.append(el("div", "msg-text", problem.text));
  const close = el("button", "msg-close");
  close.setAttribute("aria-label", "Закрыть");
  close.append(icon("close", 15));
  close.addEventListener("click", () => leave(node));
  if (!ok) {
    const actions = el("div", "msg-actions");
    actions.append(copyButton(() => problem));
    if (problem.raw) {
      const raw = el("pre", "msg-raw", problem.raw);
      raw.hidden = true;
      const more = el("button", "btn small") as HTMLButtonElement;
      setButton(more, "Подробнее");
      more.addEventListener("click", () => {
        raw.hidden = !raw.hidden;
        setButton(more, raw.hidden ? "Подробнее" : "Свернуть");
      });
      actions.append(more);
      main.append(actions, raw);
    } else main.append(actions);
  }
  node.append(mark, main, close);
  box.prepend(node);
  [...box.children].slice(MAX_TOASTS).forEach((t) => leave(t as HTMLElement));
  // Ошибка ждёт, пока её закроют: у стойки в этот момент может никого не быть.
  if (ok) setTimeout(() => leave(node), 4500);
}

export const showError = (e: unknown) => toast(describe(String(e)), "bad");
/** Подсказка «сделайте вот это»: копировать нечего, уходит сама. */
export const showHint = (title: string) => toast({ title, text: "", raw: "" }, "warn");
export const showDone = (title: string, text = "") => toast({ title, text, raw: "" }, "ok");
/** Новая попытка — прежние ошибки уже неактуальны. */
export const clearErrors = () =>
  document.querySelectorAll<HTMLElement>(".toast.bad, .toast.warn").forEach(leave);
export const closeTopToast = () => {
  const top = document.querySelector<HTMLElement>(".toast:not(.leaving)");
  if (top) leave(top);
  return !!top;
};

/* --- Длящиеся условия --------------------------------------------------------- */
export interface Notice {
  key: string;
  tone: "bad" | "warn" | "ok" | "info";
  title: string;
  text: string;
  raw?: string;
  copy?: boolean;
  actions?: { label: string; run: () => void; disabled?: boolean }[];
  onClose?: () => void;
}

export function renderNotices(list: Notice[]) {
  const box = $("notices");
  const wanted = new Set(list.map((n) => n.key));
  for (const node of [...box.children] as HTMLElement[])
    if (!wanted.has(node.dataset.key!)) node.remove();
  list.forEach((n, i) => {
    const signature = JSON.stringify([n.tone, n.title, n.text, n.raw, n.actions?.map((a) => [a.label, a.disabled])]);
    const old = [...box.children].find((c) => (c as HTMLElement).dataset.key === n.key) as HTMLElement | undefined;
    if (old?.dataset.signature === signature) return;
    const node = el("div", `notice ${n.tone}`);
    node.dataset.key = n.key;
    node.dataset.signature = signature;
    if (old) node.style.animation = "none";
    const mark = el("span", "msg-icon");
    mark.append(icon(n.tone === "ok" ? "check" : n.tone === "info" ? "update" : "alert", 20));
    const main = el("div", "msg-main");
    main.append(el("div", "msg-title", n.title), el("div", "msg-text", n.text));
    const actions = el("div", "msg-actions");
    for (const a of n.actions ?? []) {
      const button = el("button", "btn small") as HTMLButtonElement;
      setButton(button, a.label);
      button.disabled = !!a.disabled;
      button.addEventListener("click", a.run);
      actions.append(button);
    }
    if (n.copy) actions.append(copyButton(() => ({ title: n.title, text: n.text, raw: n.raw ?? "" })));
    if (actions.childElementCount) main.append(actions);
    node.append(mark, main);
    if (n.onClose) {
      const close = el("button", "msg-close");
      close.setAttribute("aria-label", "Закрыть");
      close.append(icon("close", 15));
      close.addEventListener("click", n.onClose);
      node.append(close);
    }
    if (old) old.replaceWith(node);
    else box.insertBefore(node, box.children[i] ?? null);
  });
}

/* --- Вопрос --------------------------------------------------------------------- */
let onGo: (() => void) | null = null;
let returnFocus: HTMLElement | null = null;

export function ask(q: { title: string; text: string; stay: string; go: string; danger?: boolean; onGo: () => void }) {
  if ($("sheet").hidden) returnFocus = document.activeElement as HTMLElement | null;
  $("sheet-title").textContent = q.title;
  $("sheet-text").textContent = q.text;
  setButton($<HTMLButtonElement>("sheet-stay"), q.stay);
  setButton($<HTMLButtonElement>("sheet-go"), q.go);
  $("sheet-go").classList.toggle("danger", !!q.danger);
  onGo = q.onGo;
  $("sheet").hidden = false;
  $("sheet-stay").focus();
}
export const sheetOpen = () => !$("sheet").hidden;
export function closeSheet() {
  if (!sheetOpen()) return;
  $("sheet").hidden = true;
  onGo = null;
  returnFocus?.focus?.();
}
$("sheet-stay").addEventListener("click", closeSheet);
$("sheet-go").addEventListener("click", () => {
  const go = onGo;
  closeSheet();
  go?.();
});
// Фокус не уходит из вопроса на кнопки под ним.
$("sheet").addEventListener("keydown", (e) => {
  if (e.key !== "Tab") return;
  e.preventDefault();
  (document.activeElement === $("sheet-stay") ? $("sheet-go") : $("sheet-stay")).focus();
});

/* --- Выбор из списка -------------------------------------------------------------
 * Свой список, а не системный <select>: тот открывался только нажатием точно
 * на имя, а нажатие на стрелку, кружок или подпись не делало ничего.
 */
export type Option = [id: string, name: string, photo?: string];

/** Кружок сотрудника: инициалы, поверх них — фото с портала, когда загрузилось.
 *  Нет связи или фото — остаются инициалы. */
export function drawFace(box: HTMLElement, name: string, photo = "") {
  const key = `${name}|${photo}`;
  // Список перечитывается при открытии: то же фото не моргает.
  if (box.dataset.face === key) return;
  box.dataset.face = key;
  box.textContent = name ? name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() : "?";
  box.classList.toggle("on", !!name);
  if (!name || !photo) return;
  const img = new Image();
  img.alt = "";
  img.draggable = false;
  img.onload = () => box.dataset.face === key && box.append(img);
  // Не загрузилось — в следующий раз попробуем снова.
  img.onerror = () => { if (box.dataset.face === key) delete box.dataset.face; };
  img.src = photo;
}

export class Choice {
  value = "";
  private options: Option[] = [];
  private placeholder = "";
  private locked = false;
  onChange = () => {};
  /** Список открыли: можно тихо обновить его с портала. */
  onOpen = () => {};

  constructor(private id: string, private title: string, private lockedHint: string) {
    $(`${id}-row`).addEventListener("click", () => this.openOrHint());
  }

  openOrHint() {
    if (this.locked) showHint(this.lockedHint);
    // Открывать нечего: показываем, почему список пуст.
    else if (!this.options.length) showHint(this.placeholder);
    else this.open();
  }

  get name() {
    return this.options.find(([id]) => id === this.value)?.[1] ?? "";
  }

  get photo() {
    return this.options.find(([id]) => id === this.value)?.[2] ?? "";
  }

  fill(placeholder: string, options: Option[] = [], wanted = "") {
    this.placeholder = placeholder;
    this.options = options;
    this.value = options.some(([id]) => id === wanted) ? wanted : "";
    $(`${this.id}-name`).textContent = this.name || placeholder;
    if (openChoice === this) {
      if (options.length) this.render();
      else closePicker();
    }
  }

  lock(locked: boolean) {
    this.locked = locked;
    $(`${this.id}-row`).classList.toggle("locked", locked);
  }

  focus() {
    $(`${this.id}-row`).focus();
  }

  private open() {
    openChoice = this;
    $("picker-title").textContent = this.title;
    this.render();
    $("picker").hidden = false;
    ($("picker-options").querySelector<HTMLElement>("[aria-checked=true]") ??
      $("picker-options").querySelector<HTMLElement>("button"))?.focus();
    this.onOpen();
  }

  private render() {
    const box = $("picker-options");
    const focused = (document.activeElement as HTMLElement | null)?.dataset.id;
    box.setAttribute("role", "radiogroup");
    box.setAttribute("aria-labelledby", "picker-title");
    box.replaceChildren(...this.options.map(([id, name, photo]) => {
      const row = el("button", "option");
      row.dataset.id = id;
      row.setAttribute("role", "radio");
      row.setAttribute("aria-checked", String(id === this.value));
      // У клубов фото нет вовсе — кружок только у сотрудников.
      if (photo !== undefined) {
        const face = el("span", "avatar");
        face.setAttribute("aria-hidden", "true");
        drawFace(face, name, photo);
        row.append(face);
      }
      row.append(el("span", "option-name", name));
      if (id === this.value) row.append(icon("check"));
      row.addEventListener("click", () => {
        const changed = id !== this.value;
        this.value = id;
        $(`${this.id}-name`).textContent = name;
        closePicker();
        if (changed) this.onChange();
      });
      return row;
    }));
    if (focused) [...box.children].forEach((c) => (c as HTMLElement).dataset.id === focused && (c as HTMLElement).focus());
  }
}

let openChoice: Choice | null = null;
export function closePicker(): boolean {
  if (!openChoice) return false;
  const choice = openChoice;
  openChoice = null;
  $("picker").hidden = true;
  choice.focus();
  return true;
}
$("picker-close").addEventListener("click", closePicker);
// Нажатие мимо списка закрывает его.
$("picker").addEventListener("click", (e) => e.target === $("picker") && closePicker());
$("picker").addEventListener("keydown", (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1, Tab: e.shiftKey ? -1 : 1 }[e.key];
  if (!step) return;
  e.preventDefault();
  const items = [...$("picker").querySelectorAll<HTMLElement>("button")];
  const at = items.indexOf(document.activeElement as HTMLElement);
  items[(at + step + items.length) % items.length].focus();
});

/* --- Волна ------------------------------------------------------------------------ */
const BARS = 49;
const levels = new Array<number>(BARS).fill(0);

/** Живая волна: справа — сейчас, влево уходит прошедшее. */
export function pushLevel(level: number, color: string) {
  levels.push(Math.min(1, Math.sqrt(level)));
  levels.shift();
  const canvas = $<HTMLCanvasElement>("wave");
  const ratio = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * ratio);
  const h = Math.round(canvas.clientHeight * ratio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas.getContext("2d")!;
  g.clearRect(0, 0, w, h);
  g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue(color).trim();
  g.lineCap = "round";
  const step = w / BARS;
  g.lineWidth = step * 0.46;
  levels.forEach((v, i) => {
    // Края гаснут, чтобы волна не обрывалась о границу окна.
    g.globalAlpha = Math.min(1, (i + 1) / 14, (BARS - i) / 4) * (v > 0.02 ? 1 : 0.35);
    const half = Math.max(0.5, (v * (h - g.lineWidth)) / 2);
    const x = step * (i + 0.5);
    g.beginPath();
    g.moveTo(x, h / 2 - half);
    g.lineTo(x, h / 2 + half);
    g.stroke();
  });
}

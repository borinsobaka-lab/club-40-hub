/**
 * Обязательное не заполнено (решение владельца 2026-12-24): кнопка «Сохранить»
 * или «Поставить» не молчит — всплывающее «Заполните обязательные поля: …», а
 * форма прокручивается к первому красному полю и ставит в него курсор.
 *
 * Проверяет `DialogForm` сам (`checkRequired`): пустые поля со звёздочкой
 * (`required` у `FormField`) помечаются `data-missing` — красная подпись и
 * рамка в styles.css — до первой правки поля. Формам страниц (свой `<form>`) —
 * `if (!checkRequired(e.currentTarget)) return;` в начале onSubmit. Поля из
 * нескольких контролов (`htmlFor={null}`) и границы чисел проверяет обработчик.
 */
import { toast } from "sonner";

const INVALID = '[data-missing], [aria-invalid="true"]';
/** Куда ставить курсор: само поле, иначе кнопка выбора («Выбрать», «Добавить вложения»). */
const FIELDS = [
  '[aria-invalid="true"]',
  '[contenteditable="true"], textarea, input:not([type="hidden"]):not([type="file"])',
  "button",
];

/** «Заполните обязательные поля: Название, Срок»; одно поле — в единственном числе. */
export function requiredText(labels: string[]): string {
  return `Заполните ${labels.length === 1 ? "обязательное поле" : "обязательные поля"}: ${labels.join(", ")}`;
}

export function remindRequired(form: HTMLElement | null | undefined, labels: string[]) {
  // Один id: повторные нажатия не копят уведомления.
  toast.error(requiredText(labels), { id: "required-fields" });
  // Красные подписи появятся со следующей отрисовкой.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const el = form?.querySelector<HTMLElement>(INVALID);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      const target = FIELDS.map((q) =>
        el.matches(q) ? el : el.querySelector<HTMLElement>(q),
      ).find(Boolean);
      target?.focus({ preventScroll: true });
    }),
  );
}

/** Пусто ли поле: текст, выбор из списка (Radix Select, SearchableCombobox). */
function isEmptyField(el: Element): boolean {
  if (el instanceof HTMLInputElement) {
    // Число или дата, введённые наполовину: value пуст, но поле не пустое.
    if (el.type === "file" || el.validity.badInput) return false;
    return !el.value.trim();
  }
  if (el instanceof HTMLTextAreaElement) return !el.value.trim();
  return el.hasAttribute("data-placeholder");
}

/** Подпись поля без звёздочки, «(необязательно)» и значка подсказки. */
function labelOf(form: HTMLElement, el: Element): string {
  const label = el.id ? form.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
  const text = (label?.textContent ?? el.getAttribute("aria-label") ?? "").replace(/\*$/, "");
  return text.trim();
}

/** Пометить поле до первой правки: ввод в него или нажатие (открыть список). */
function markMissing(field: HTMLElement) {
  if (field.hasAttribute("data-missing")) return;
  field.setAttribute("data-missing", "");
  const clear = () => {
    field.removeAttribute("data-missing");
    field.removeEventListener("input", clear);
    field.removeEventListener("click", clear);
  };
  field.addEventListener("input", clear);
  field.addEventListener("click", clear);
}

/**
 * Все ли обязательные поля формы заполнены. Нет — помечает пустые красным,
 * называет их и ведёт к первому; отправлять форму тогда не нужно.
 */
export function checkRequired(form: HTMLElement): boolean {
  const labels: string[] = [];
  for (const el of form.querySelectorAll<HTMLElement>('[aria-required="true"]')) {
    // Скрытые и недоступные не спрашиваем; поля вложенного окна — у него.
    if (el.matches(":disabled") || !el.getClientRects().length || !isEmptyField(el)) continue;
    labels.push(labelOf(form, el));
    const field = el.closest<HTMLElement>("[data-form-field]");
    if (field) markMissing(field);
  }
  if (!labels.length) return true;
  const named = [...new Set(labels.filter(Boolean))];
  remindRequired(form, named.length ? named : ["отмечены красным"]);
  return false;
}

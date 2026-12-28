import { describe, expect, test } from "bun:test";
import { bottomNavKeys, bottomNavTapAction, isTextEntry, moreNavKeys } from "./mobile-nav";

describe("нижняя панель", () => {
  test("открыто всё — дашборд, клуб, CRM, приложение; остальное в меню", () => {
    const all = ["dashboard", "club", "crm", "app", "audio", "manage"] as const;
    const bar = bottomNavKeys(all);
    expect(bar).toEqual(["dashboard", "club", "crm", "app"]);
    expect(moreNavKeys([...all], bar)).toEqual(["audio", "manage"]);
  });

  test("разделов мало — кнопок меньше, «Управление» — только в меню", () => {
    expect(bottomNavKeys(["manage", "crm", "club"])).toEqual(["club", "crm"]);
  });

  test("повторное нажатие — меню раздела", () => {
    expect(bottomNavTapAction("club", "club")).toBe("section-menu");
    expect(bottomNavTapAction("crm", "club")).toBe("navigate");
  });

  test("поле ввода текста", () => {
    expect(isTextEntry({ tagName: "INPUT", type: "search" })).toBe(true);
    expect(isTextEntry({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(isTextEntry({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTextEntry({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTextEntry({ tagName: "BUTTON" })).toBe(false);
    expect(isTextEntry(null)).toBe(false);
  });
});

import { describe, expect, test } from "bun:test";

import {
  groupContacts,
  mergeSameContent,
  parseStoredStudios,
  partialStudios,
  resolveStudios,
  shortStudioNames,
  toggleStudio,
} from "./studio-selection";

describe("сохранённый выбор", () => {
  test("прежний выбор одной студии подхватывается, новый — важнее", () => {
    expect(parseStoredStudios(null, "a")).toEqual(["a"]);
    expect(parseStoredStudios('["b","c","b"]', "a")).toEqual(["b", "c"]);
    expect(parseStoredStudios(null, null)).toEqual([]);
  });
  test("испорченное значение — выбора нет", () => {
    expect(parseStoredStudios("{oops", null)).toEqual([]);
    expect(parseStoredStudios('{"a":1}', null)).toEqual([]);
    expect(parseStoredStudios('[1,null,"a"]', null)).toEqual(["a"]);
  });
});

describe("действующий выбор", () => {
  test("порядок нажатий не важен", () => {
    expect(resolveStudios(["b", "a"], ["a", "b"], "a")).toEqual(["a", "b"]);
  });
  test("удалённая студия отбрасывается; ничего не осталось — своя", () => {
    expect(resolveStudios(["x", "b"], ["a", "b"], "a")).toEqual(["b"]);
    expect(resolveStudios(["x"], ["a", "b"], "a")).toEqual(["a"]);
    expect(resolveStudios(["x"], null, "a")).toEqual(["x"]);
    expect(resolveStudios([], null, null)).toEqual([]);
  });
  test("последнюю студию снять нельзя", () => {
    expect(toggleStudio(["a"], "b")).toEqual(["a", "b"]);
    expect(toggleStudio(["a", "b"], "a")).toEqual(["b"]);
    expect(toggleStudio(["a"], "a")).toBeNull();
  });
});

test("короткие названия — без общего начала", () => {
  const names = shortStudioNames([
    { id: "1", name: "Lady Stretch Chavchavadze 51" },
    { id: "2", name: "Lady Stretch Nutsubidze 125a" },
  ]);
  expect([...names.values()]).toEqual(["Chavchavadze 51", "Nutsubidze 125a"]);
  expect(shortStudioNames([{ id: "1", name: "Lady Stretch" }]).get("1")).toBe("Lady Stretch");
});

describe("контакты", () => {
  test("одинаковые — одна ссылка, в том числе номер с пробелами", () => {
    expect(
      groupContacts([
        { studioId: "a", url: "tel:+995591288682" },
        { studioId: "b", url: "tel:+995 591 28-86-82" },
      ]),
    ).toEqual([{ url: "tel:+995591288682", studioIds: ["a", "b"] }]);
  });
  test("разные — выбор; студия без ссылки не участвует", () => {
    expect(
      groupContacts([
        { studioId: "a", url: "https://wa.me/1" },
        { studioId: "b", url: "https://wa.me/2" },
        { studioId: "c", url: "https://wa.me/1/" },
        { studioId: "d", url: null },
      ]).map((g) => g.studioIds),
    ).toEqual([["a", "c"], ["b"]]);
  });
});

describe("новости и услуги", () => {
  const item = (id: string, title: string, studio_ids: string[]) => ({
    id,
    title,
    description: null,
    image_url: null,
    studio_ids,
  });
  test("одинаковые из разных студий — одной карточкой", () => {
    const merged = mergeSameContent([
      item("1", "Аренда", ["a"]),
      item("2", "Йога", ["a"]),
      item("3", "аренда ", ["b"]),
    ]);
    expect(merged.map((x) => x.id)).toEqual(["1", "2"]);
    expect(merged[0].studio_ids).toEqual(["a", "b"]);
  });
  test("пометка — только если карточка не для всех выбранных", () => {
    expect(partialStudios(["a", "b", "c"], ["a", "b"])).toEqual([]);
    expect(partialStudios(["a", "c"], ["a", "b"])).toEqual(["a"]);
    expect(partialStudios(["a"], ["a"])).toEqual([]);
    expect(partialStudios(undefined, ["a", "b"])).toEqual([]);
  });
});

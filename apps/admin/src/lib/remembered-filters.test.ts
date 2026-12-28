import { expect, test } from "bun:test";

import { MAX_PAGES, emptyStore, parseStore, sameShape, withPage } from "./remembered-filters";

test("испорченное или чужого формата хранилище — пусто", () => {
  expect(parseStore(null)).toEqual(emptyStore());
  expect(parseStore("{не json")).toEqual(emptyStore());
  expect(parseStore(JSON.stringify({ format: 99, pages: { a: 1 } }))).toEqual(emptyStore());
  const ok = { format: 1, pages: { p: { at: 1, values: { a: "x" } } } };
  expect(parseStore(JSON.stringify(ok))).toEqual(ok);
});

test("пустые фильтры страницу забывают, лишние страницы уходят по давности", () => {
  let store = withPage(emptyStore(), "a", { x: "1" }, 1);
  store = withPage(store, "a", {}, 2);
  expect(store.pages.a).toBeUndefined();

  store = emptyStore();
  for (let i = 0; i < MAX_PAGES + 3; i++) store = withPage(store, `p${i}`, { x: "1" }, i);
  expect(Object.keys(store.pages)).toHaveLength(MAX_PAGES);
  expect(store.pages.p0).toBeUndefined();
  expect(store.pages.p2).toBeUndefined();
  expect(store.pages[`p${MAX_PAGES + 2}`]).toBeDefined();
});

test("значение подходит только того же вида", () => {
  expect(sameShape("club", "all")).toBe(true);
  expect(sameShape(3, "all")).toBe(false);
  expect(sameShape(true, false)).toBe(true);
  expect(sameShape(["a"], [])).toBe(true);
  expect(sameShape([1], [])).toBe(false);
  expect(sameShape("x", null)).toBe(true);
  expect(sameShape(null, "all")).toBe(false);
  expect(sameShape(undefined, "all")).toBe(false);
});

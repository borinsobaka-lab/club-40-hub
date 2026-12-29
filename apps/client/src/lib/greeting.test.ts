import { expect, test } from "bun:test";

import { greetingFor } from "./greeting";

test("приветствие по времени суток, границы", () => {
  const at = (h: number) => greetingFor(h) as string;
  expect([at(5), at(11)]).toEqual(["Доброе утро", "Доброе утро"]);
  expect([at(12), at(17)]).toEqual(["Добрый день", "Добрый день"]);
  expect([at(18), at(22)]).toEqual(["Добрый вечер", "Добрый вечер"]);
  expect([at(23), at(0), at(4)]).toEqual(["Здравствуйте", "Здравствуйте", "Здравствуйте"]);
});

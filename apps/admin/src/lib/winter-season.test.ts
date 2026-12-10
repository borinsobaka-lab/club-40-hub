import { describe, expect, test } from "bun:test";
import { edgeGutter, isWinterSeason, seededRandom } from "./winter-season";

describe("isWinterSeason", () => {
  test("декабрь и первые две недели января", () => {
    expect(isWinterSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isWinterSeason(new Date(2026, 11, 31))).toBe(true);
    expect(isWinterSeason(new Date(2027, 0, 14))).toBe(true);
  });
  test("остальное время — нет", () => {
    expect(isWinterSeason(new Date(2027, 0, 15))).toBe(false);
    expect(isWinterSeason(new Date(2026, 10, 30))).toBe(false);
    expect(isWinterSeason(new Date(2026, 6, 1))).toBe(false);
  });
});

test("seededRandom — повторяемо и в [0, 1)", () => {
  const a = seededRandom(40);
  const b = seededRandom(40);
  for (let i = 0; i < 50; i++) {
    const x = a();
    expect(x).toBe(b());
    expect(x >= 0 && x < 1).toBe(true);
  }
});

test("edgeGutter — шире только в сезон", () => {
  expect(edgeGutter(new Date(2026, 11, 20))).toBe("2.75rem");
  expect(edgeGutter(new Date(2026, 6, 1))).toBe("0.375rem");
});

import { describe, expect, test } from "bun:test";

import { fitSize, shouldShrink, shrinkImage, SHRINK_FROM_BYTES, shrunkName } from "./image-shrink";

const MB = 1024 * 1024;

describe("сжимать ли картинку", () => {
  test("снимок с телефона — да", () => {
    expect(shouldShrink("image/jpeg", 4 * MB)).toBe(true);
    expect(shouldShrink("image/png", 2 * MB)).toBe(true);
    expect(shouldShrink("image/webp", SHRINK_FROM_BYTES)).toBe(true);
    expect(shouldShrink("image/bmp", 10 * MB)).toBe(true);
  });
  test("лёгкая картинка — нет", () => {
    expect(shouldShrink("image/jpeg", SHRINK_FROM_BYTES - 1)).toBe(false);
    expect(shouldShrink("image/png", 20 * 1024)).toBe(false);
    expect(shouldShrink("image/png", 100 * MB)).toBe(false);
  });
  test("GIF, SVG, HEIC и не картинки — как есть", () => {
    expect(shouldShrink("image/gif", 5 * MB)).toBe(false);
    expect(shouldShrink("image/svg+xml", 5 * MB)).toBe(false);
    expect(shouldShrink("image/heic", 5 * MB)).toBe(false);
    expect(shouldShrink("application/pdf", 5 * MB)).toBe(false);
    expect(shouldShrink("", 5 * MB)).toBe(false);
  });
});

describe("размеры", () => {
  test("вписать по длинной стороне", () => {
    expect(fitSize(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(fitSize(3000, 4000, 2000)).toEqual({ width: 1500, height: 2000 });
    expect(fitSize(4000, 3000, 480)).toEqual({ width: 480, height: 360 });
  });
  test("маленькую не растягиваем", () => {
    expect(fitSize(800, 600, 2000)).toEqual({ width: 800, height: 600 });
  });
  test("очень узкая не схлопывается в ноль", () => {
    expect(fitSize(10000, 3, 480)).toEqual({ width: 480, height: 1 });
    expect(fitSize(0, 0, 480)).toEqual({ width: 0, height: 0 });
  });
});

describe("имена", () => {
  test("сжатая копия — то же имя, расширение по формату", () => {
    expect(shrunkName("IMG_0012.JPG", "image/webp")).toBe("IMG_0012.webp");
    expect(shrunkName("схема.клуба.png", "image/webp")).toBe("схема.клуба.webp");
    expect(shrunkName("photo.jpeg", "image/jpeg")).toBe("photo.jpg");
    expect(shrunkName("photo.bmp", "image/png")).toBe("photo.png");
    expect(shrunkName("", "image/webp")).toBe("image.webp");
  });
});

test("картинка, которую не удалось обработать, уходит оригиналом", async () => {
  const broken = new File([new Uint8Array(400 * 1024)], "снимок.jpg", { type: "image/jpeg" });
  expect(await shrinkImage(broken)).toBe(broken);
});

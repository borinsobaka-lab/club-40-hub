/**
 * Сжатие фото перед загрузкой — одно на админку (третья волна переноса из
 * LadyFitPro, 2026-12-28): JPEG / PNG / WebP / BMP больше 300 КБ — до `maxSide`
 * по длинной стороне в WebP. Снимок с телефона на 3–5 МБ становится
 * 200–400 КБ. Копия не легче или браузер картинку не раскодировал (незнакомый
 * формат, не хватило памяти на слабом телефоне) — уходит оригинал: загрузка
 * из-за картинки не срывается. GIF (анимация), SVG и прочее — как есть.
 * Поворот снимков (EXIF) учитывает раскодирование.
 */

/** Картинки, которые сжимаем (GIF — нет: анимация пропала бы). */
const SHRINK_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/bmp"]);
/** Меньше этого не трогаем: схема или скриншот уже лёгкие. */
export const SHRINK_FROM_BYTES = 300 * 1024;
/** Длинная сторона по умолчанию (картинка статьи) — с запасом на широкий экран. */
const SHRINK_MAX_SIDE = 2000;

/** Тяжелее этого не раскодируем: памяти телефона не хватит, а ждать долго. */
const DECODE_MAX_BYTES = 60 * 1024 * 1024;
/** Сколько ждём раскодирование: дольше — уходит оригинал. */
const DECODE_TIMEOUT_MS = 20_000;

const SHRINK_QUALITY = 0.85;

type ImageBox = { width: number; height: number };

/** Сжимаем ли файл. */
export function shouldShrink(type: string, size: number): boolean {
  return SHRINK_TYPES.has(type) && size >= SHRINK_FROM_BYTES && size <= DECODE_MAX_BYTES;
}

/** Вписать в квадрат `maxSide` с теми же пропорциями; меньшую не растягиваем. */
export function fitSize(width: number, height: number, maxSide: number): ImageBox {
  const long = Math.max(width, height);
  if (!(long > 0)) return { width: 0, height: 0 };
  const scale = Math.min(1, maxSide / long);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

const EXT_BY_TYPE: Record<string, string> = {
  "image/webp": "webp",
  "image/jpeg": "jpg",
  "image/png": "png",
};

/** Имя сжатой копии: то же, расширение — по формату копии. */
export function shrunkName(name: string, type: string): string {
  const base = name.replace(/\.[^.]+$/, "") || "image";
  return `${base}.${EXT_BY_TYPE[type] ?? "png"}`;
}

// ---- Браузер ------------------------------------------------------------------

type Decoded = { source: CanvasImageSource; width: number; height: number; close: () => void };

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Картинка раскодируется слишком долго")), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: Error) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

async function decodeViaElement(file: Blob): Promise<Decoded> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || !img.naturalHeight) throw new Error("Пустая картинка");
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/**
 * Раскодировать с поворотом по EXIF. `createImageBitmap` — быстрее и не
 * держит DOM; не справился (старый Safari, HEIC) — через `<img>`: тот
 * поворачивает снимок сам.
 */
async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // ниже — через <img>
    }
  }
  return decodeViaElement(file);
}

let webpEncoder: boolean | null = null;
/** Умеет ли браузер сохранять WebP (Safari — нет: отдаёт PNG). */
function canEncodeWebp(): boolean {
  if (webpEncoder === null) {
    try {
      const probe = document.createElement("canvas");
      probe.width = probe.height = 1;
      webpEncoder = probe.toDataURL("image/webp").startsWith("data:image/webp");
    } catch {
      webpEncoder = false;
    }
  }
  return webpEncoder;
}

function draw(source: CanvasImageSource, box: ImageBox, opaque: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = box.width;
  canvas.height = box.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Браузер не умеет обрабатывать картинки");
  if (opaque) {
    // JPEG без прозрачности: под прозрачным — белое, а не чёрное.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, box.width, box.height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, box.width, box.height);
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Не удалось обработать картинку"))),
      type,
      quality,
    ),
  );
}

type ShrinkOptions = {
  /** Длинная сторона копии, px. */
  maxSide?: number;
  /**
   * Браузер не сохраняет WebP (Safari): снимок без прозрачности (JPEG, BMP) —
   * в JPEG. Без этого там выходит PNG, он тяжелее снимка, и уходит оригинал.
   */
  jpegFallback?: boolean;
};

/** Формат сжатой копии. */
function shrinkFormat(sourceType: string, opts: ShrinkOptions): string {
  if (canEncodeWebp()) return "image/webp";
  const opaqueSource = sourceType === "image/jpeg" || sourceType === "image/bmp";
  return opts.jpegFallback && opaqueSource ? "image/jpeg" : "image/png";
}

async function shrinkDecoded(
  file: File,
  decoded: Decoded,
  opts: ShrinkOptions,
): Promise<File | null> {
  const box = fitSize(decoded.width, decoded.height, opts.maxSide ?? SHRINK_MAX_SIDE);
  const type = shrinkFormat(file.type, opts);
  const canvas = draw(decoded.source, box, type === "image/jpeg");
  const blob = await toBlob(canvas, type, SHRINK_QUALITY);
  canvas.width = canvas.height = 0;
  if (blob.size >= file.size) return null;
  return new File([blob], shrunkName(file.name, blob.type), { type: blob.type });
}

/**
 * Сжатая копия картинки или сам файл, если сжимать нечего или не вышло.
 */
export async function shrinkImage(file: File, opts: ShrinkOptions = {}): Promise<File> {
  if (!shouldShrink(file.type, file.size)) return file;
  let decoded: Decoded | null = null;
  try {
    decoded = await withTimeout(decode(file), DECODE_TIMEOUT_MS);
    return (await shrinkDecoded(file, decoded, opts)) ?? file;
  } catch {
    return file;
  } finally {
    decoded?.close();
  }
}

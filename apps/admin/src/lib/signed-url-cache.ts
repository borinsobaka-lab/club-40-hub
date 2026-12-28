import { supabase } from "@/integrations/supabase/client";

/**
 * Подписанные ссылки на файлы закрытых бакетов — с запоминанием в
 * localStorage. Ссылка с новой подписью — новый адрес, и браузер качал
 * картинку заново при каждом открытии страницы (кэш браузера — по адресу).
 * Пока запомненная ссылка жива, тот же адрес берётся из кэша браузера.
 *
 * Хранится до 6 часов; берётся, если жить ей ещё больше часа (страница
 * может провисеть открытой — устаревшая ссылка давала бы ошибку). При
 * выходе из админки всё запомненное стирается.
 */
const STORE_KEY = "signed-urls-v1";
const TTL_S = 6 * 60 * 60;
const MIN_LEFT_MS = 60 * 60 * 1000;
const MAX_ENTRIES = 500;

type Entry = { url: string; expires: number };

let memory: Map<string, Entry> | null = null;

function load(): Map<string, Entry> {
  if (memory) return memory;
  memory = new Map();
  if (typeof window === "undefined") return memory;
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const now = Date.now();
    for (const [k, v] of Object.entries(raw ? (JSON.parse(raw) as Record<string, Entry>) : {})) {
      if (v && typeof v.url === "string" && v.expires - now > MIN_LEFT_MS) memory.set(k, v);
    }
  } catch {
    // Повреждённая запись — начнём с пустого.
  }
  return memory;
}

function save() {
  if (typeof window === "undefined" || !memory) return;
  // Самые старые — вон, чтобы не расти бесконечно.
  while (memory.size > MAX_ENTRIES) memory.delete(memory.keys().next().value as string);
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(Object.fromEntries(memory)));
  } catch {
    // Нет места или запрещено — останется кэш в памяти.
  }
}

export function clearSignedUrlCache() {
  memory = new Map();
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORE_KEY);
  } catch {
    // ignore
  }
}

if (typeof window !== "undefined") {
  supabase.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") clearSignedUrlCache();
  });
}

/** Запомненная ссылка, если ещё жива; без запроса. */
export function knownSignedUrl(bucket: string, path: string): string | null {
  const hit = load().get(`${bucket}/${path}`);
  return hit && hit.expires - Date.now() > MIN_LEFT_MS ? hit.url : null;
}

/** Больше стольких путей в один запрос не кладём. */
const BATCH = 100;
type Waiting = { path: string; resolve: (url: string) => void; reject: (e: Error) => void };
/** Собранное за один тик по бакетам — уйдёт одним запросом. */
const waiting = new Map<string, Waiting[]>();
/** Запросы в пути: второй запрос того же файла ждёт первый. */
const inflight = new Map<string, Promise<string>>();

async function signBatch(bucket: string, batch: Waiting[]) {
  try {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(
      batch.map((w) => w.path),
      TTL_S,
    );
    if (error || !data) throw new Error(error?.message ?? "Файл недоступен");
    const byPath = new Map(data.map((row) => [row.path, row]));
    const cache = load();
    for (const w of batch) {
      const row = byPath.get(w.path);
      if (!row || row.error || !row.signedUrl) {
        w.reject(new Error(row?.error ?? "Файл недоступен"));
        continue;
      }
      const key = `${bucket}/${w.path}`;
      cache.delete(key);
      cache.set(key, { url: row.signedUrl, expires: Date.now() + TTL_S * 1000 });
      w.resolve(row.signedUrl);
    }
    save();
  } catch (e) {
    const err = e instanceof Error ? e : new Error("Файл недоступен");
    for (const w of batch) w.reject(err);
  }
}

/**
 * Подписанная ссылка на файл `path` бакета `bucket` (запомненная, если жива).
 * Статья с 30 картинками просила 30 ссылок 30 запросами: запрошенные почти
 * одновременно собираются в один.
 */
export function cachedSignedUrl(bucket: string, path: string): Promise<string> {
  const known = knownSignedUrl(bucket, path);
  if (known) return Promise.resolve(known);
  const key = `${bucket}/${path}`;
  const pending = inflight.get(key);
  if (pending) return pending;
  const promise = new Promise<string>((resolve, reject) => {
    const list = waiting.get(bucket);
    if (list) return void list.push({ path, resolve, reject });
    waiting.set(bucket, [{ path, resolve, reject }]);
    setTimeout(() => {
      const items = waiting.get(bucket) ?? [];
      waiting.delete(bucket);
      for (let i = 0; i < items.length; i += BATCH) {
        void signBatch(bucket, items.slice(i, i + BATCH));
      }
    }, 10);
  }).finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

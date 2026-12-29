/**
 * Снимки окна для инструкции на портале («Аудиоаналитика» → «О приложении»).
 *
 *   node scripts/shots.mjs
 *
 * Открывает настоящий интерфейс приложения в браузере, а ответы Rust-части
 * подставляет сам: имена, клуб и микрофон — вымышленные, ничего не пишется и
 * никуда не уходит. Кладёт картинки и места кнопок (marks.json) в админку.
 * Поменяли интерфейс — запустить ещё раз. Нужен playwright с Chromium.
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const { chromium } = createRequire(import.meta.url)("playwright");
const root = fileURLToPath(new URL("..", import.meta.url));
const out = fileURLToPath(new URL("../../admin/src/assets/audio-app/", import.meta.url));
const SIZE = { width: 440, height: 740 }; // размер окна из tauri.conf.json

const IDLE = {
  recording: false,
  paused: false,
  started_at: null,
  started_at_ms: null,
  chunks_uploaded: 0,
  chunks_pending: 0,
  upload_error: "",
  input_level: 0.4,
  device_name: "USB-микрофон",
  listening: true,
  monitor_error: "",
  location_name: "Клуб на Руставели",
  configured: true,
  just_updated: "",
  finishing: false,
  finish_error: "",
  mic_connected: true,
  reconnects: 0,
  leftover_pending: 0,
  leftover_days: 0,
};
const HOUR = 3_600_000;
const recording = (hours, extra = {}) => ({
  ...IDLE,
  recording: true,
  started_at: "09:52",
  ago: hours * HOUR,
  chunks_uploaded: 20,
  ...extra,
});

/** Снимок: состояние приложения, что нажать перед съёмкой, что отметить. */
const SHOTS = [
  { name: "start", status: IDLE, marks: ["#club", ".person", "#wave", "#btn-start"] },
  { name: "recording", status: recording(2.236), marks: ["#btn-pause", "#btn-finish"] },
  { name: "paused", status: recording(4.152, { paused: true }), marks: ["#btn-pause"] },
  { name: "finish", status: recording(11.07), click: ["#btn-finish"], marks: ["#sheet-go"] },
  { name: "done", status: recording(11.07), click: ["#btn-finish", "#sheet-go"], marks: [] },
  { name: "quit", status: recording(2.236), emit: "close-requested", marks: ["#sheet-stay"] },
  { name: "silence", status: { ...IDLE, input_level: 0 }, wait: 11_000, marks: [] },
  { name: "update", status: IDLE, update: true, marks: [".notice.info .btn"] },
  {
    name: "settings",
    status: IDLE,
    click: ["#btn-settings"],
    marks: ["#btn-sound", "#btn-check-update"],
  },
];

/** Выполняется в странице до её кода: вместо Rust-части приложения. */
function backend({ status, update }) {
  const callbacks = new Map();
  const listeners = {};
  let current = { ...status, started_at_ms: status.ago ? Date.now() - status.ago : null };
  let tick = 0;
  const commands = {
    get_status: () => current,
    input_level: () => {
      tick += 1;
      if (current.input_level === 0) return 0;
      const phrase = Math.max(0, Math.sin(tick / 5.5) + 0.35);
      return 0.02 + 0.4 * phrase * (0.45 + 0.55 * Math.abs(Math.sin(tick * 1.9)));
    },
    get_settings: () => ({
      server_url: "",
      app_key: "",
      location_id: "1",
      location_name: status.location_name,
      device_key: "",
      last_employee_id: "1",
      autostart_configured: true,
    }),
    get_autostart: () => true,
    list_locations: () => [{ id: "1", name: status.location_name, address: "" }],
    list_employees: () => [{ id: "1", full_name: "Анна Примерова" }],
    check_update: () => ({
      available: !!update,
      current: "0.5.0",
      version: update ? "0.6.0" : "",
      notes: update ? "Здесь будет написано, что изменилось." : "",
    }),
    finish_day: () => {
      current = { ...current, recording: false, started_at_ms: null };
      return "Вся запись на портале. Компьютер можно выключать.";
    },
    "plugin:event|listen": ({ event, handler }) => ((listeners[event] = handler), 1),
  };
  window.__TAURI_INTERNALS__ = {
    invoke: async (name, args) => commands[name]?.(args ?? {}),
    transformCallback: (fn) => (callbacks.set(callbacks.size + 1, fn), callbacks.size),
  };
  window.emitForShot = (event) => callbacks.get(listeners[event])?.({ event, payload: null });
}

const server = await createServer({
  root,
  logLevel: "error",
  server: { port: 1421, strictPort: false },
});
await server.listen();
const browser = await chromium.launch();
const marks = Object.fromEntries(SHOTS.map((s) => [s.name, []]));
mkdirSync(out, { recursive: true });
try {
  // Разом, а не по очереди: каждый снимок ждёт, пока наполнится волна.
  await Promise.all(
    SHOTS.map(async (shot) => {
      const page = await browser.newPage({
        viewport: SIZE,
        deviceScaleFactor: 2,
        colorScheme: "light",
        locale: "ru-RU",
      });
      page.on("pageerror", (e) => {
        throw e;
      });
      await page.addInitScript(backend, { status: shot.status, update: shot.update });
      await page.goto(server.resolvedUrls.local[0]);
      await page.waitForTimeout(shot.wait ?? 5000); // волна заполняет ширину
      if (shot.emit) await page.evaluate((e) => window.emitForShot(e), shot.emit);
      for (const selector of shot.click ?? []) {
        await page.click(selector);
        await page.waitForTimeout(700);
      }
      await page.mouse.move(0, 0);
      await page.waitForTimeout(700);
      for (const selector of shot.marks) {
        const b = await page.locator(selector).first().boundingBox();
        if (!b) throw new Error(`${shot.name}: нет ${selector}`);
        // Узкое — с полем слева: номер не должен закрыть подпись.
        if (b.width < 180) Object.assign(b, { x: b.x - 14, width: b.width + 20 });
        const pct = (v, of) => Math.round((v / of) * 1000) / 10;
        marks[shot.name].push({
          x: pct(b.x, SIZE.width),
          y: pct(b.y, SIZE.height),
          w: pct(b.width, SIZE.width),
          h: pct(b.height, SIZE.height),
        });
      }
      const png = (await page.screenshot()).toString("base64");
      const webp = await page.evaluate(async (data) => {
        const img = new Image();
        img.src = `data:image/png;base64,${data}`;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        canvas.getContext("2d").drawImage(img, 0, 0);
        return canvas.toDataURL("image/webp", 0.9).split(",")[1];
      }, png);
      writeFileSync(`${out}${shot.name}.webp`, Buffer.from(webp, "base64"));
      await page.close();
    }),
  );
  writeFileSync(`${out}marks.json`, `${JSON.stringify(marks, null, 2)}\n`);
} finally {
  await browser.close();
  await server.close();
}

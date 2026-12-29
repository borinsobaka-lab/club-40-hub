// Roboto едет внутри приложения: на ресепшене интернет может пропасть, а
// запись должна выглядеть одинаково всегда.
import "@fontsource-variable/roboto";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { describe } from "./problems";
import {
  $, ask, Choice, clearErrors, closePicker, closeSheet, closeTopToast, haptic, icon, pushLevel, renderNotices,
  drawFace, setButton, setCopyContext, sheetOpen, showDone, showError, showHint, type Notice, type Option,
} from "./ui";

interface Status {
  recording: boolean;
  paused: boolean;
  started_at: string | null;
  started_at_ms: number | null;
  chunks_uploaded: number;
  chunks_pending: number;
  upload_error: string;
  input_level: number;
  device_name: string;
  listening: boolean;
  monitor_error: string;
  location_name: string;
  configured: boolean;
  just_updated: string;
  finishing: boolean;
  finish_error: string;
  mic_connected: boolean;
  reconnects: number;
  leftover_pending: number;
  leftover_days: number;
}

interface Settings {
  server_url: string;
  app_key: string;
  location_id: string;
  location_name: string;
  device_key: string;
  last_employee_id: string;
  autostart_configured: boolean;
}

interface Employee { id: string; full_name: string; photo_url: string }
interface LocationPick { id: string; name: string; address: string }
interface UpdateInfo { available: boolean; current: string; version: string; notes: string }

const POLL_MS = 1000;
const LEVEL_MS = 90;
const RETRY_MS = 30_000;
// Раз в час: приложение открыто сутками, а обновления выходят раз в недели.
const UPDATE_CHECK_MS = 60 * 60 * 1000;
// Запрет доступа к микрофону выглядит как полная тишина: ни одного отсчёта.
const SILENT_POLLS = 10;
const HEARD_LEVEL = 0.03;

const stage = $("stage");
const btnStart = $<HTMLButtonElement>("btn-start");
const btnPause = $<HTMLButtonElement>("btn-pause");
const btnFinish = $<HTMLButtonElement>("btn-finish");
const employee = new Choice("employee", "Кто работает сегодня",
  "Чтобы сменить человека, завершите день и начните новый");
const clubChoice = new Choice("location", "Где стоит этот компьютер", "Клуб можно сменить после завершения дня");
const autostart = $<HTMLInputElement>("autostart");
const inputs = {
  server_url: $<HTMLInputElement>("server-url"),
  app_key: $<HTMLInputElement>("app-key"),
  device_key: $<HTMLInputElement>("device-key"),
};

let status: Status | null = null;
let starting = false;
let finishing = false;
let updating = false;
/** День закрыт только что: итог висит на экране, пока не начнут следующий. */
let doneText = "";
let silentPolls = 0;
let heardAt = 0;
let online: boolean | null = null;
let update: UpdateInfo | null = null;
let version = "";
let updatedClosed = false;
let employeesFailed = false;
let locationsFailed = false;

const text = (id: string, value: string) => {
  const node = $(id);
  if (node.textContent !== value) node.textContent = value;
};
const chip = (id: string, value: string, tone = "") => {
  text(id, value);
  $(id).className = `chip ${tone}`;
};
const busy = () => starting || finishing;
const active = () => !!status && (status.recording || status.finishing);

/* --- Главный экран ------------------------------------------------------------- */
type Phase = "loading" | "setup" | "offline" | "nomic" | "ready" | "recording" | "paused" | "sending" | "retry" | "done";

function phase(s: Status | null): Phase {
  if (!s) return "loading";
  if (finishing) return "sending";
  if (s.finishing) return "retry";
  if (s.recording) return s.paused ? "paused" : "recording";
  if (doneText) return "done";
  if (!s.configured) return "setup";
  // Не обещаем «можно начинать», когда начать не выйдет или запишется тишина.
  if (online === false) return "offline";
  return !s.listening || silentPolls >= SILENT_POLLS ? "nomic" : "ready";
}

const STATE: Record<Phase, string> = {
  loading: "Загрузка…",
  setup: "Нужна настройка",
  offline: "Нет связи",
  nomic: "Проверьте микрофон",
  ready: "Готово к записи",
  recording: "Идёт запись",
  paused: "Пауза",
  sending: "Отправка",
  retry: "Не всё отправлено",
  done: "Смена завершена",
};

const pad = (n: number) => String(n).padStart(2, "0");
function elapsed(s: Status): string {
  const sec = Math.max(0, Math.floor((Date.now() - (s.started_at_ms ?? Date.now())) / 1000));
  return `${Math.floor(sec / 3600)}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;
}

function renderStage(s: Status, p: Phase) {
  stage.dataset.phase = p;
  text("state-text", STATE[p]);
  const queue = s.chunks_pending;
  const [headline, caption] = {
    loading: ["", ""],
    setup: ["Выберите клуб", "Это нужно сделать только один раз"],
    offline: ["Ждём интернет", "Начать смену можно, когда появится связь с порталом."],
    nomic: ["Вас не слышно", "Без звука запись получится пустой."],
    ready: ["Можно начинать", "Скажите что-нибудь — волна отзовётся"],
    recording: [elapsed(s), `Запись с ${s.started_at ?? "—"}`],
    paused: [elapsed(s), "Разговоры сейчас не записываются"],
    sending: [
      "Завершаем день",
      queue ? `Осталось отправить частей: ${queue}. Не закрывайте приложение.` : "Закрываем смену на портале…",
    ],
    retry: [
      "Запись сохранена",
      queue ? `Осталось отправить частей: ${queue}. Не выключайте компьютер.` : "Осталось закрыть смену на портале.",
    ],
    done: ["День завершён", doneText],
  }[p];
  text("headline", headline);
  text("caption", caption);
}

function renderRows(s: Status) {
  text("club", s.location_name || "Клуб не выбран");
  const locked = active() || busy();
  employee.lock(locked);
  clubChoice.lock(locked);

  text("mic-name", s.device_name || "Не найден");
  text("settings-mic", s.device_name || "Микрофон не найден");
  const connected = s.recording ? s.mic_connected : s.listening;
  if (!connected) chip("mic-chip", "Отключён", "bad");
  else if (silentPolls >= SILENT_POLLS) chip("mic-chip", "Нет сигнала", "bad");
  else if (s.paused) chip("mic-chip", "На паузе", "warn");
  else if (heardAt && (!s.recording || Date.now() - heardAt < 60_000)) chip("mic-chip", "Слышно", "ok");
  else chip("mic-chip", s.recording ? "Тихо" : "Проверьте");

  const troubled = s.upload_error || (online === false && !s.recording);
  if (active()) {
    text("cloud-text", s.chunks_pending ? `Ждут отправки: ${s.chunks_pending}`
      : s.chunks_uploaded || !s.recording ? "Всё записанное отправлено" : "Отправляем каждые 5 минут");
    chip("cloud-chip", troubled ? "Нет связи" : s.chunks_pending ? "Отправка" : "На связи",
      troubled ? "warn" : s.chunks_pending ? "" : "ok");
  } else {
    text("cloud-text", s.leftover_days ? "Досылаем прошлые смены"
      : troubled ? "Повторим попытку сами" : "Запись будет уходить сама");
    chip("cloud-chip", online === null ? "Проверяем" : online ? "На связи" : "Нет связи",
      online === null ? "" : online ? "ok" : "bad");
  }
}

function renderDock(p: Phase) {
  const recording = p === "recording" || p === "paused";
  const ending = p === "sending" || p === "retry";
  btnStart.hidden = recording || ending;
  btnPause.hidden = !recording;
  btnFinish.hidden = !recording && !ending;
  // «Начать» — с красной точкой, поэтому подпись меняется отдельно.
  btnStart.querySelector("span")!.textContent =
    p === "setup" ? "Выбрать клуб" : starting ? "Начинаем…" : "Начать рабочий день";
  btnStart.querySelector<HTMLElement>(".rec")!.hidden = p === "setup";
  btnStart.disabled = p === "loading" || busy();
  setButton(btnPause, p === "paused" ? "Продолжить" : "Пауза", p === "paused" ? "play" : "pause");
  btnPause.classList.toggle("primary", p === "paused");
  btnFinish.disabled = busy();
  btnFinish.classList.toggle("danger", p !== "retry" && p !== "sending");
  btnFinish.classList.toggle("primary", p === "retry" || p === "sending");
  if (p === "sending") setButton(btnFinish, "Отправляем…", "spin");
  else if (p === "retry") setButton(btnFinish, "Отправить ещё раз", "cloud");
  else setButton(btnFinish, "Завершить день", "stop");
}

const openMicAccess = () => openSystem("microphone");
const openSound = () => openSystem("sound");
function openSystem(pane: string) {
  invoke("open_system_settings", { pane }).catch(showError);
}
const restart = { label: "Перезапустить", run: () => void invoke("restart_app").catch(showError) };

function notices(s: Status): Notice[] {
  const list: Notice[] = [];
  const connected = s.recording ? s.mic_connected : s.listening;
  if (s.recording && !connected)
    list.push({
      key: "mic", tone: "bad", copy: true, title: "Микрофон отключился",
      text: "Сейчас записывается тишина. Проверьте кабель и питание: подключим его сами.",
      actions: [{ label: "Выбрать микрофон", run: openSound }],
    });
  else if (!connected || silentPolls >= SILENT_POLLS)
    list.push({
      key: "silence", tone: "bad", copy: true, title: "Микрофон не даёт сигнала", raw: s.monitor_error,
      text: s.recording
        ? "Записывается тишина. Проверьте доступ к микрофону и кнопку на нём."
        : "Разрешите доступ к микрофону или выберите другой, затем перезапустите приложение.",
      actions: [
        { label: "Открыть доступ", run: openMicAccess },
        { label: "Выбрать микрофон", run: openSound },
        ...(active() ? [] : [restart]),
      ],
    });

  if (s.finishing && !finishing && s.finish_error) {
    const p = describe(s.finish_error);
    list.push({
      key: "finish", tone: "warn", copy: true, title: "Смена ещё не закрыта", raw: s.finish_error,
      text: `${p.title}. Запись цела и хранится на этом компьютере.`,
    });
  } else if (s.recording && s.upload_error)
    list.push({
      key: "upload", tone: "warn", copy: true, title: describe(s.upload_error).title, raw: s.upload_error,
      text: "Запись продолжается и хранится на компьютере. Отправим сами, когда связь вернётся.",
    });
  if (s.leftover_days > 0)
    list.push({
      key: "leftover", tone: "warn", title: "Прошлые смены ещё отправляются",
      text: `Осталось частей: ${s.leftover_pending}. Не выключайте компьютер и не закрывайте приложение.`,
    });
  if (s.just_updated && !updatedClosed && !s.recording)
    list.push({
      key: "updated", tone: "ok", title: `Установлена версия ${s.just_updated}`,
      text: "Скажите что-нибудь и посмотрите на волну. Если macOS спросит про микрофон, нажмите «Разрешить».",
      onClose: () => { updatedClosed = true; draw(); },
    });
  if (update?.available)
    list.push({
      key: "update", tone: "info", title: `Вышла новая версия ${update.version}`, text: update.notes,
      actions: [{
        label: active() ? "Обновим после смены" : updating ? "Скачиваем…" : "Обновить и перезапустить",
        disabled: active() || updating,
        run: installUpdate,
      }],
    });
  return list;
}

function draw() {
  if (!status) return;
  const p = phase(status);
  renderStage(status, p);
  renderRows(status);
  renderNotices(notices(status));
  renderDock(p);
}

async function refresh() {
  try {
    const s = await invoke<Status>("get_status");
    status = s;
    const live = s.recording ? s.mic_connected : s.listening;
    silentPolls = live && !s.paused && s.input_level <= 0 ? silentPolls + 1 : 0;
    draw();
  } catch (e) {
    showError(e);
  }
}

async function pollLevel() {
  if (document.hidden) return;
  const level = await invoke<number>("input_level").catch(() => 0);
  if (level > HEARD_LEVEL) heardAt = Date.now();
  const p = phase(status);
  pushLevel(p === "paused" ? 0 : level, p === "recording" ? "--red" : "--muted");
}

/* --- Списки ----------------------------------------------------------------------- */
function drawAvatar() {
  drawFace($("avatar"), employee.name, employee.photo);
}

function fillEmployees(placeholder: string, options: Option[] = [], wanted = "") {
  employee.fill(placeholder, options, wanted);
  drawAvatar();
}

async function loadEmployees(wanted: string, quiet = false) {
  try {
    const people = await invoke<Employee[]>("list_employees");
    online = true;
    employeesFailed = false;
    fillEmployees(people.length ? "Выберите сотрудника" : "Нет администраторов — добавьте на портале",
      people.map((p) => [p.id, p.full_name, p.photo_url]), wanted);
  } catch (e) {
    online = false;
    employeesFailed = true;
    fillEmployees("Список недоступен");
    if (!quiet) showError(e);
  }
}

let clubs: LocationPick[] = [];
async function loadLocations(wanted: string, quiet = false) {
  const hint = "Выбирается один раз при установке. Во время смены клуб не меняется.";
  try {
    clubs = await invoke<LocationPick[]>("list_locations");
    online = true;
    locationsFailed = false;
    clubChoice.fill(clubs.length ? "Выберите клуб" : "Клубов нет",
      clubs.map((c) => [c.id, c.address ? `${c.name} — ${c.address}` : c.name]), wanted);
    text("location-hint", clubs.length ? hint : "Включите клуб на портале: «Аудиоаналитика» → «Настройки».");
  } catch (e) {
    online = false;
    locationsFailed = true;
    clubChoice.fill("Список недоступен");
    text("location-hint", "Список загрузится сам, когда появится связь.");
    if (!quiet) showError(e);
  }
}

/** Компьютер часто включается раньше интернета: списки дозагружаются сами. */
async function retryLists() {
  if (active() || busy() || !(employeesFailed || locationsFailed)) return;
  const s = await invoke<Settings>("get_settings").catch(() => null);
  if (!s) return;
  if (locationsFailed) await loadLocations(s.location_id, true);
  if (employeesFailed) await loadEmployees(employee.value || s.last_employee_id, true);
  if (online) clearErrors();
  draw();
}

/* --- Смена -------------------------------------------------------------------------- */
btnStart.addEventListener("click", async () => {
  if (phase(status) === "setup") return openSettings();
  if (!employee.value) {
    if (employeesFailed) showHint("Список сотрудников ещё не загрузился");
    else employee.openOrHint();
    return;
  }
  starting = true;
  clearErrors();
  draw();
  try {
    await invoke("start_day", { employeeId: employee.value });
    online = true;
    doneText = "";
    haptic("done");
  } catch (e) {
    showError(e);
  } finally {
    starting = false;
    await refresh();
  }
});

btnPause.addEventListener("click", async () => {
  await invoke("toggle_pause").catch(showError);
  refresh();
});

btnFinish.addEventListener("click", () => {
  // Повтор ничего не прерывает: запись уже остановлена, вопрос не нужен.
  if (status?.finishing) return void finish();
  ask({
    title: "Завершить рабочий день?",
    text: `Записано ${status ? elapsed(status) : ""}. Запись остановится, остаток уйдёт на портал.`,
    stay: "Продолжить запись",
    go: "Завершить и отправить",
    danger: true,
    onGo: finish,
  });
});

async function finish() {
  if (busy()) return;
  finishing = true;
  clearErrors();
  draw();
  try {
    doneText = await invoke<string>("finish_day");
    haptic("done");
  } catch (e) {
    // Причина остаётся на экране длящимся сообщением — см. finish_error.
    if (!(await invoke<Status>("get_status").catch(() => null))?.finishing) showError(e);
  } finally {
    finishing = false;
    await refresh();
  }
}

/* --- Обновления ----------------------------------------------------------------------- */
/** Тихая при автоматическом запуске: недоступный сервер — не повод показывать
 *  ошибку поверх рабочего экрана, запись от этого не зависит. */
async function checkUpdate(loud: boolean) {
  const button = $<HTMLButtonElement>("btn-check-update");
  if (loud) {
    button.disabled = true;
    text("update-status", "Проверяем…");
  }
  try {
    update = await invoke<UpdateInfo>("check_update");
    version = update.current;
    text("app-version", version);
    if (loud) text("update-status", update.available ? `Доступна версия ${update.version}` : "Установлена последняя версия");
    // Кнопка обновления — на главном экране, рядом с состоянием записи.
    if (loud && update.available) closeSettings();
  } catch (e) {
    if (loud) {
      text("update-status", "Проверить не удалось");
      showError(e);
    }
  } finally {
    button.disabled = false;
    draw();
  }
}

async function installUpdate() {
  if (updating) return;
  updating = true;
  clearErrors();
  draw();
  try {
    // Приложение перезапустится само — этот вызов обычно не возвращается.
    await invoke("install_update");
  } catch (e) {
    showError(e);
  } finally {
    updating = false;
    draw();
  }
}
$("btn-check-update").addEventListener("click", () => checkUpdate(true));

/* --- Настройки -------------------------------------------------------------------------- */
function openSettings() {
  $("settings").hidden = false;
  $("btn-settings-close").focus();
}
function closeSettings() {
  $("settings").hidden = true;
}
$("btn-settings").addEventListener("click", openSettings);
$("btn-settings-close").addEventListener("click", closeSettings);
$("btn-sound").addEventListener("click", openSound);
$("btn-mic-access").addEventListener("click", openMicAccess);

async function saveSettings() {
  const current = await invoke<Settings>("get_settings");
  // Список клубов мог не загрузиться: прежний выбор при этом не теряется.
  const club = clubs.find((c) => c.id === clubChoice.value);
  await invoke("save_settings", {
    settings: {
      ...current,
      server_url: inputs.server_url.value.trim(),
      app_key: inputs.app_key.value.trim(),
      device_key: inputs.device_key.value.trim(),
      location_id: club?.id ?? current.location_id,
      location_name: club?.name ?? current.location_name,
    },
  });
  return current;
}

clubChoice.onChange = async () => {
  if (!clubChoice.value) return;
  try {
    const before = await saveSettings();
    clearErrors();
    showDone("Клуб сохранён", clubChoice.name);
    haptic("done");
    // Другой клуб — список сотрудников заново.
    await loadEmployees(before.last_employee_id);
    // Первая настройка: дальше делать здесь нечего.
    if (!before.location_id) closeSettings();
  } catch (e) {
    showError(e);
  }
  refresh();
};

$("btn-save-server").addEventListener("click", async () => {
  try {
    const before = await saveSettings();
    clearErrors();
    showDone("Настройки сохранены");
    await loadLocations(before.location_id);
    if (before.location_id) await loadEmployees(before.last_employee_id);
  } catch (e) {
    showError(e);
  }
  refresh();
});

autostart.addEventListener("change", async () => {
  try {
    await invoke("set_autostart", { enabled: autostart.checked });
  } catch (e) {
    // Переключатель должен совпадать с тем, что реально настроено в системе.
    autostart.checked = !autostart.checked;
    showError(e);
  }
});

employee.onChange = drawAvatar;
// Нового администратора добавили на портале — он виден без перезапуска. Нет
// связи — остаётся прежний список.
employee.onOpen = async () => {
  const people = await invoke<Employee[]>("list_employees").catch(() => null);
  if (people?.length && !active() && !busy()) {
    fillEmployees("Выберите сотрудника", people.map((p) => [p.id, p.full_name, p.photo_url]), employee.value);
  }
};

/* --- Закрытие приложения ------------------------------------------------------------------
 *
 * Компьютер стоит на ресепшене, за ним весь день ходят люди, и ⌘Q нажимается
 * случайно легче, чем кажется. Пока приложение закрыто, разговоры не
 * записываются, и узнают об этом вечером — по пустой смене. Поэтому вопроса
 * два, и во втором прямо написано, что именно прервётся.
 */
let quitAsked = false;

function askToQuit() {
  // Повторное ⌘Q не должно перескакивать ко второму вопросу или сбрасывать его.
  if (quitAsked && sheetOpen()) return;
  quitAsked = true;
  const sending = status?.finishing || finishing || !!status?.leftover_days;
  ask({
    title: "Закрыть приложение?",
    text: status?.recording
      ? "Сейчас идёт запись смены. Пока приложение закрыто, разговоры не записываются."
      : sending
        ? "Запись ещё отправляется на портал. Если закрыть, отправка остановится до следующего запуска."
        : "Пока приложение закрыто, разговоры у стойки не записываются.",
    stay: "Не закрывать",
    go: "Всё равно закрыть",
    onGo: askToQuitAgain,
  });
}

function askToQuitAgain() {
  const recording = status?.recording;
  ask({
    title: recording ? "Запись остановится" : "Точно закрыть?",
    text: recording
      ? "Последние минуты могут не сохраниться. Правильно — сначала «Завершить день», потом закрывать." +
        (status?.chunks_pending ? ` Неотправленное (частей: ${status.chunks_pending}) останется на компьютере.` : "")
      : "Приложение само не откроется до перезагрузки компьютера. Если мешает окно, просто сверните его.",
    stay: "Вернуться к работе",
    go: "Закрыть приложение",
    danger: true,
    onGo: () => void invoke("confirm_quit").catch(showError),
  });
}
listen("close-requested", askToQuit);

// Escape закрывает верхнее на экране, но никогда — само приложение.
window.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (sheetOpen()) closeSheet();
  else if (!closePicker() && !closeTopToast()) closeSettings();
});

/* --- Запуск ---------------------------------------------------------------------------------- */
setCopyContext(() => [
  `Audio Recorder ${version} · ${new Date().toLocaleString("ru-RU")}`,
  `Клуб: ${status?.location_name || "не выбран"} · Микрофон: ${status?.device_name || "не найден"}`,
  `Состояние: ${STATE[phase(status)]}`,
].join("\n"));

async function init() {
  $("btn-settings").append(icon("gear"));
  $("btn-settings-close").append(icon("close"));
  $("mic-icon").append(icon("mic"));
  $("cloud-icon").append(icon("cloud"));
  document.querySelectorAll(".chevron").forEach((c) => c.append(icon(c.classList.contains("side") ? "right" : "down", 18)));
  fillEmployees("Загружаем список…");
  clubChoice.fill("Загружаем список…");

  refresh();
  setInterval(refresh, POLL_MS);
  setInterval(pollLevel, LEVEL_MS);

  const settings = await invoke<Settings>("get_settings").catch((e) => (showError(e), null));
  if (settings) for (const key of ["server_url", "app_key", "device_key"] as const) inputs[key].value = settings[key];
  // Автозапуск недоступен у сборки без установки — переключатель выключен.
  autostart.checked = await invoke<boolean>("get_autostart").catch(() => false);

  await loadLocations(settings?.location_id ?? "");
  if (settings?.location_id || settings?.device_key) await loadEmployees(settings.last_employee_id, locationsFailed);
  else fillEmployees("Сначала выберите клуб");
  draw();
  setInterval(retryLists, RETRY_MS);

  checkUpdate(false);
  setInterval(() => checkUpdate(false), UPDATE_CHECK_MS);
}

init();

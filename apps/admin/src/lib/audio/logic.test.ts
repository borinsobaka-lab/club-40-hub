import { describe, expect, test } from "bun:test";
import {
  clockAt,
  diffOf,
  formatDuration,
  formatStamp,
  formatUsd,
  inFlight,
  noScoreReason,
  plural,
  presetPeriod,
  recordingStatus,
  releaseFilesError,
  scoreZone,
  shiftActions,
  splitCues,
  type Dialog,
} from "./logic";
import { fullFields, isChanged, scenariosFilled } from "./script";

describe("время и числа", () => {
  test("положение в записи и длительность", () => {
    expect(formatStamp(3725.9)).toBe("01:02:05");
    expect(formatStamp(-3)).toBe("00:00:00");
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(42)).toBe("< 1 мин");
    expect(formatDuration(42000)).toBe("11 ч 40 мин");
    expect(formatDuration(14400)).toBe("4 ч");
  });
  test("время разговора — на часах клуба, не браузера", () => {
    expect(clockAt("2026-12-28T06:00:00Z", 3600)).toBe("11:00");
    expect(clockAt(null)).toBe("");
  });
  test("стоимость", () => {
    expect([null, 0, 0.0042, 0.5, 3.456].map(formatUsd)).toEqual([
      "—",
      "$0",
      "$0.0042",
      "$0.500",
      "$3.46",
    ]);
  });
  test("склонение", () => {
    expect([1, 2, 5, 11, 21, 112].map((n) => plural(n, "смена", "смены", "смен"))).toEqual([
      "смена",
      "смены",
      "смен",
      "смен",
      "смена",
      "смен",
    ]);
  });
});

describe("сравнение с прошлым периодом", () => {
  test("доли — в процентных пунктах, оценки — в баллах", () => {
    expect(diffOf("share", 0.35, 0.3)).toEqual({ text: "+5 п.п.", sign: 1 });
    expect(diffOf("score", 6.1, 7.4)).toEqual({ text: "−1,3", sign: -1 });
    expect(diffOf("score", 7.04, 7)).toEqual({ text: "без изменений", sign: 0 });
  });
  test("пустой прошлый период — сравнивать не с чем, нулевая конверсия — с чем", () => {
    expect(diffOf("count", 5, 0)).toBeNull();
    expect(diffOf("share", 0.1, null)).toBeNull();
    expect(diffOf("share", 0.1, 0)?.text).toBe("+10 п.п.");
  });
});

test("метки времени в разборе становятся кнопками", () => {
  expect(splitCues("Не спросил цель [12:05], цену назвал [01:02:03].")).toEqual([
    "Не спросил цель ",
    { stamp: "12:05", seconds: 725 },
    ", цену назвал ",
    { stamp: "01:02:03", seconds: 3723 },
    ".",
  ]);
  expect(splitCues("Без меток [важно]")).toEqual(["Без меток [важно]"]);
});

test("зона оценки — от верха шкалы", () => {
  expect([scoreZone(7, 10), scoreZone(3, 5), scoreZone(2, 5)]).toEqual(["good", "mid", "bad"]);
});

test("готовые периоды — и через границу года", () => {
  expect(presetPeriod("7", "2027-01-03")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  expect(presetPeriod("month", "2027-01-03")).toEqual({ from: "2027-01-01", to: "2027-01-03" });
  expect(presetPeriod("prev", "2027-01-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
});

test("почему разговор без оценки", () => {
  const why = (skip_reason: Dialog["skip_reason"], type: Dialog["type"] = "sale") =>
    noScoreReason({ type, skip_reason, evaluations: [] });
  expect(why("short")).toContain("мало реплик");
  expect(why("no_script")).toContain("Скрипт для ИИ");
  expect(why("failed")).toContain("Пересчитать");
  expect(why(null, "service")).toContain("Сервисный");
  expect(why(null)).toBe("Разговор не оценивался.");
});

test("скрипт: неизвестные поля отбрасываются, считаются только сценарии", () => {
  const f = fullFields({ prices: "50 занятий", sale: "1. Спросить", call: "  " });
  expect(Object.keys(f)).toHaveLength(8);
  expect(scenariosFilled(f)).toBe(1);
  expect(isChanged(f, { ...f, sale: "1. Спросить " })).toBe(false);
  expect(isChanged(f, { ...f, rules: "Не давить" })).toBe(true);
});

describe("смена", () => {
  test("действия по состоянию", () => {
    expect(shiftActions({ status: "recording", stale: false })).toEqual({
      finish: true,
      process: false,
      rerun: false,
      remove: false,
    });
    expect(shiftActions({ status: "uploaded", stale: false })).toMatchObject({
      process: true,
      remove: true,
    });
    expect(shiftActions({ status: "processing", stale: true })).toMatchObject({
      rerun: true,
      remove: true,
    });
    expect(shiftActions({ status: "processing", stale: false })).toMatchObject({
      rerun: false,
      remove: false,
    });
  });
  test("зависшая не обновляет список сама", () => {
    expect(inFlight({ status: "queued", stale: false })).toBe(true);
    expect(inFlight({ status: "queued", stale: true })).toBe(false);
    expect(inFlight({ status: "uploaded", stale: false })).toBe(false);
    expect(recordingStatus({ status: "processing", stale: true }).label).toBe("Зависла");
  });
});

test("файлы сборки: система и подпись от того же файла", () => {
  const mac = "Audio Recorder.app.tar.gz";
  expect(releaseFilesError("darwin", mac, `${mac}.sig`)).toBeNull();
  expect(releaseFilesError("darwin", null, null)).toContain("Выберите");
  expect(releaseFilesError("windows", mac, `${mac}.sig`)).toContain("setup.exe");
  expect(releaseFilesError("darwin", mac, "other.app.tar.gz.sig")).toContain("другой");
});

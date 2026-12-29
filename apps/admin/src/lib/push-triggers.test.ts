import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

import {
  MASSAGE_TRIGGERS,
  PUSH_TRIGGERS,
  TRIGGER_LIMIT,
  cleanParams,
  insertAt,
  templateVars,
  triggerDef,
  unknownVars,
} from "./push-triggers";

// Стартовые тексты и проход — в исходной миграции, триггеры тренерам и
// «Освободилось место» — в своих.
const MIGRATION = [
  "2026-10-15_push_triggers.sql",
  "2026-11-05_zz_trainer_app.sql",
  "2026-11-17_waitlist_spot_push.sql",
  "2026-12-29_zzzzzzzzz_push_return_triggers.sql",
]
  .map((f) => readFileSync(new URL(`../../../../db/migrations/${f}`, import.meta.url), "utf8"))
  .join("\n");

const RETURNS_SQL = readFileSync(
  new URL(
    "../../../../db/migrations/2026-12-29_zzzzzzzzz_push_return_triggers.sql",
    import.meta.url,
  ),
  "utf8",
);

const MASSAGE_SQL = readFileSync(
  new URL(
    "../../../../db/migrations/2026-12-28_zzzzzzzzz_massage_app_booking.sql",
    import.meta.url,
  ),
  "utf8",
);
/** Массаж — в своей миграции, со своей отправкой: проверяется отдельно. */
const CLUB_TRIGGERS = PUSH_TRIGGERS.filter((t) => t.group !== "massage");

describe("каталог триггеров", () => {
  test("массаж: тексты, отправка и переменные — как в миграции", () => {
    for (const t of MASSAGE_TRIGGERS) {
      const start = MASSAGE_SQL.indexOf(`('packages', '${t.key}', `);
      expect(start).toBeGreaterThan(0);
      const chunk = MASSAGE_SQL.slice(start, MASSAGE_SQL.indexOf(", true)", start));
      expect(unknownVars([chunk], t.vars)).toEqual([]);
      expect(MASSAGE_SQL).toContain(`massage_push('${t.key}'`);
    }
  });

  test("ключи уникальны и все есть в миграции (стартовые тексты и проход)", () => {
    const keys = PUSH_TRIGGERS.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const { key: k } of CLUB_TRIGGERS) {
      expect(MIGRATION).toContain(`('${k}', `);
      // Ветка прохода (when … 'k'), вызов отправки тренеру (trainer_push('k', …))
      // или своя функция события (key = 'k').
      expect(MIGRATION).toMatch(new RegExp(`(when [^\\n]*|trainer_push\\(|key = )'${k}'`));
    }
  });

  test("стартовые тексты используют только переменные своего триггера", () => {
    // Строка сида: ('key', format, 'title', 'message', '{json}', url, '{params}').
    for (const t of CLUB_TRIGGERS) {
      const start = MIGRATION.indexOf(`('${t.key}', `);
      const next = MIGRATION.indexOf("\n    ('", start + 1);
      const last = MIGRATION.indexOf("\n  ) as t(", start);
      const chunk = MIGRATION.slice(start, next === -1 || next > last ? last : next);
      // JSON переводов и параметров — с пробелами, за переменные не считается.
      expect(chunk).toContain("{name}");
      expect(unknownVars([chunk], t.vars)).toEqual([]);
    }
  });

  test("блок с лимитом и числа лимита — как в базе", () => {
    const start = RETURNS_SQL.indexOf("set limited = true, priority = v.priority");
    const chunk = RETURNS_SQL.slice(start, RETURNS_SQL.indexOf(") as v(key, priority)", start));
    const inBase = [...chunk.matchAll(/\('(\w+)', \d+\)/g)].map((m) => m[1]).sort();
    expect(inBase.length).toBeGreaterThan(0);
    expect(
      PUSH_TRIGGERS.filter((t) => t.limited)
        .map((t) => t.key)
        .sort(),
    ).toEqual(inBase);
    expect(RETURNS_SQL).toContain(`then 1 else ${TRIGGER_LIMIT.perWeek} end`);
    expect(TRIGGER_LIMIT.perDay).toBe(1);
    expect(RETURNS_SQL).toContain("v_today = 0");
  });

  test("описание учитывает параметры", () => {
    expect(triggerDef("class_reminder")!.describe({ hours: 1 })).toContain("За 1 час до начала");
    expect(triggerDef("class_reminder")!.describe({ hours: 5 })).toContain("За 5 часов");
    expect(triggerDef("installment_due")!.describe({ days: 0, send_hour: 9 })).toContain(
      "В день платежа в 09:00",
    );
    expect(triggerDef("membership_expiring")!.describe({})).toContain("За 3 дня до окончания");
  });
});

describe("переменные текста", () => {
  test("находит переменные и неизвестные", () => {
    expect(templateVars("{name}, ждём на «{class}» {when}. {name}")).toEqual([
      "name",
      "class",
      "when",
    ]);
    expect(templateVars("{ не переменная } {}")).toEqual([]);
    expect(unknownVars(["{name} {amount}", null, "{club}"], { name: "", club: "" })).toEqual([
      "amount",
    ]);
  });

  test("вставка на место курсора с пробелом", () => {
    expect(insertAt("Привет,", "{name}", null, null)).toEqual({
      text: "Привет, {name}",
      caret: 14,
    });
    expect(insertAt("ждём «»", "{class}", 6, 6)).toEqual({ text: "ждём «{class}»", caret: 13 });
    expect(insertAt("abc", "{x}", 0, 3)).toEqual({ text: "{x}", caret: 3 });
  });
});

describe("параметры", () => {
  test("только свои поля, целые, в пределах; пустое — по умолчанию", () => {
    const reminder = triggerDef("class_reminder")!;
    expect(cleanParams(reminder, { hours: 2.6, days: 4 })).toEqual({ hours: 3 });
    expect(cleanParams(reminder, { hours: 500 })).toEqual({ hours: 48 });
    expect(cleanParams(reminder, {})).toEqual({ hours: 3 });
    expect(cleanParams(triggerDef("birthday")!, { send_hour: 3 })).toEqual({ send_hour: 8 });
  });
});

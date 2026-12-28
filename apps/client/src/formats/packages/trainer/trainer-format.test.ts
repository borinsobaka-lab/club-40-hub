import { describe, expect, test } from "bun:test";

import { getTranslator } from "@/i18n/translate";
import {
  clientDisplayName,
  commentWhen,
  daysBetween,
  goalText,
  massagePay,
  massagePayoutDays,
  massageText,
  payoutDays,
  payoutIn,
  payoutMoney,
  payoutPeriodLabel,
  needsPayment,
  parseAmount,
  telegramHref,
  workHours,
} from "./format";
import type { MasseurBooking } from "./queries";
import { healthRestrictions } from "./profile-labels";

const t = getTranslator("ru");

describe("тренер: подписи", () => {
  test("ограничения: «Ничего из перечисленного» не в счёт, комментарий — в счёт", () => {
    expect(healthRestrictions(["none"], null).any).toBe(false);
    expect(healthRestrictions(["none"], "  ").any).toBe(false);
    expect(healthRestrictions(["back_joints", "none"], null)).toEqual({
      flags: ["back_joints"],
      notes: null,
      any: true,
    });
    expect(healthRestrictions([], " Грыжа ").notes).toBe("Грыжа");
  });

  test("цель: «Другое» — с текстом клиента", () => {
    expect(goalText("flexibility", null, t)).toBe("Стать гибче");
    expect(goalText("other", "Шпагат", t)).toBe("Другое: Шпагат");
    expect(goalText(null, null, t)).toBeNull();
  });

  test("имя: «Имя Фамилия», без них — полное имя", () => {
    expect(clientDisplayName({ first_name: "Анна", last_name: "Тестова", full_name: null })).toBe(
      "Анна Тестова",
    );
    expect(
      clientDisplayName({ first_name: null, last_name: null, full_name: "Тестова Анна" }),
    ).toBe("Тестова Анна");
  });

  test("когда оставлен комментарий: сегодня, вчера, дата", () => {
    const now = new Date(2026, 10, 5, 18, 0);
    expect(commentWhen(new Date(2026, 10, 5, 14, 5).toISOString(), t, now)).toMatch(
      /^сегодня 14:05/,
    );
    expect(commentWhen(new Date(2026, 10, 4, 9, 30).toISOString(), t, now)).toMatch(/^вчера 09:30/);
    expect(commentWhen(new Date(2026, 9, 12, 9, 30).toISOString(), t, now)).toContain("12");
  });

  test("Telegram администратора: ник, @ник, t.me и ссылка; мусор — без ссылки", () => {
    expect(telegramHref("@mariam_ls")).toBe("https://t.me/mariam_ls");
    expect(telegramHref(" mariam_ls ")).toBe("https://t.me/mariam_ls");
    expect(telegramHref("t.me/mariam_ls")).toBe("https://t.me/mariam_ls");
    expect(telegramHref("https://t.me/mariam_ls")).toBe("https://t.me/mariam_ls");
    expect(telegramHref("http://telegram.me/mariam_ls")).toBe("https://t.me/mariam_ls");
    expect(telegramHref("+995 591 00 00 00")).toBeNull();
    expect(telegramHref("javascript:alert(1)")).toBeNull();
    expect(telegramHref("")).toBeNull();
    expect(telegramHref(null)).toBeNull();
  });

  test("выплаты: период, деньги, когда выплата", () => {
    expect(payoutPeriodLabel("2026-11-11", "2026-11-25", t)).toBe("11–25 ноября");
    expect(payoutPeriodLabel("2026-10-26", "2026-11-10", t)).toBe("26 октября – 10 ноября");
    expect(payoutPeriodLabel("2026-12-26", "2027-01-10", t)).toBe("26 декабря – 10 января");
    expect(payoutMoney(240, t)).toBe("240 ₾");
    expect(payoutMoney(235.9, t)).toBe("235,9 ₾");
    expect(daysBetween("2026-11-24", "2026-11-26")).toBe(2);
    expect(payoutIn("2026-11-26", "2026-11-26", t)).toBe("сегодня");
    expect(payoutIn("2026-11-25", "2026-11-26", t)).toBe("завтра");
    expect(payoutIn("2026-11-21", "2026-11-26", t)).toBe("через 5 дней");
    expect(payoutIn("2026-11-27", "2026-11-26", t)).toBeNull();
  });

  test("выплаты по дням: занятия, бонусы, вычеты — свежие сверху, день по Тбилиси", () => {
    const days = payoutDays(
      [
        // 22:30 UTC 23-го — это уже 02:30 24-го по Тбилиси.
        { starts_at: "2026-11-23T22:30:00Z", amount: 30 },
        { starts_at: "2026-11-24T06:00:00Z", amount: 47 },
        { starts_at: "2026-11-22T06:00:00Z", amount: 15 },
      ],
      [{ date: "2026-11-24", bonus: 20 }],
      [
        { adjusted_on: "2026-11-22", kind: "deduction" as const, amount: 25 },
        { adjusted_on: "2026-11-20", kind: "bonus" as const, amount: 10 },
      ],
    );
    expect(days.map((d) => [d.date, d.total])).toEqual([
      ["2026-11-24", 97],
      ["2026-11-22", -10],
      ["2026-11-20", 10],
    ]);
    expect(days[0].lessons.map((l) => l.amount)).toEqual([30, 47]);
  });
});

describe("массажист: подписи", () => {
  const b = {
    kind: "self",
    price: 79,
    payout: 40,
    outcome: null,
    legacy: false,
    client_paid: null,
    client_method: null,
  } as MasseurBooking;
  const pay = (x: Partial<MasseurBooking>) => massagePay({ ...b, ...x }, t)?.replace(/\s/g, " ");

  test("чем оплачен сеанс", () => {
    expect(pay({})).toBe("79 ₾ на месте");
    expect(pay({ client_paid: 30, client_method: "card" })).toBe("Предоплата 30 ₾ · карта");
    expect(pay({ outcome: "done", client_paid: 79, client_method: "cash" })).toBe(
      "79 ₾ · наличные",
    );
    expect(pay({ outcome: "done", client_paid: 0 })).toBe("Клиент ничего не заплатил");
    expect(pay({ outcome: "done", legacy: true })).toBe("79 ₾");
    expect(pay({ outcome: "no_show" })).toBeUndefined();
    expect(pay({ kind: "gift" })).toBe("Подарочный");
    expect(pay({ kind: "membership", client_paid: 20, client_method: "cash" })).toBe(
      "По абонементу + 20 ₾ · наличные",
    );
  });

  test("часы работы — без перерывов, название услуги — на языке клиента", () => {
    expect(
      workHours({
        windows: [{ start: "10:00", end: "19:00" }],
        breaks: [{ start: "14:00", end: "15:00" }],
      }),
    ).toBe("10:00–14:00, 15:00–19:00");
    expect(workHours({ windows: [], breaks: [] })).toBe("");
    expect(massageText({ ru: "Спина", en: "Back" }, "ka")).toBe("Back");
    expect(massageText({ ru: "Спина", en: " " }, "en")).toBe("Спина");
    expect(massageText(null, "ru")).toBeNull();
  });

  test("по дням: начислено только за состоявшиеся", () => {
    const days = massagePayoutDays([
      { ...b, id: "1", date: "2026-12-28", outcome: "done" },
      { ...b, id: "2", date: "2026-12-28", outcome: "no_show" },
      { ...b, id: "3", date: "2026-12-27", outcome: null },
    ]);
    expect(days.map((d) => [d.date, d.sessions.length, d.total])).toEqual([
      ["2026-12-28", 2, 40],
      ["2026-12-27", 1, 0],
    ]);
  });

  test("платёж: когда вносить и разбор суммы", () => {
    expect(needsPayment({ started: true, outcome: null, paid: false })).toBe(true);
    expect(needsPayment({ started: true, outcome: null, paid: true })).toBe(false);
    expect(needsPayment({ started: false, outcome: null, paid: false })).toBe(false);
    expect(needsPayment({ started: true, outcome: "no_show", paid: false })).toBe(false);
    expect(["79", "79,5", " 1 200 ", "0", "", "-5", "79.555", "100001"].map(parseAmount)).toEqual([
      79,
      79.5,
      1200,
      0,
      null,
      null,
      null,
      null,
    ]);
  });
});

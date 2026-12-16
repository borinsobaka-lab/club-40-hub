import { describe, expect, test } from "bun:test";

import type { SaleRecord } from "./dashboard-analytics";
import {
  cashIn,
  changePct,
  changeTone,
  countTone,
  monthForecast,
  monthToDate,
  oldestDays,
  rateTone,
  renewalWindow,
  soldMemberships,
  trialWindow,
  workdayByClub,
  workdayTotal,
} from "./dashboard-pulse";

let seq = 0;
function sale(p: Partial<SaleRecord> & { clientId: string; soldAt: string }): SaleRecord {
  seq++;
  return {
    id: p.id ?? `s${seq}`,
    createdAt: `${p.soldAt}T10:00:${String(seq % 60).padStart(2, "0")}Z`,
    totalAmount: 100,
    membershipName: "8 занятий",
    trial: false,
    single: false,
    carryover: false,
    personal: false,
    method: "cash",
    source: "admin",
    promoCode: null,
    discount: 0,
    sellerKey: null,
    sellerName: null,
    endsAt: null,
    cancelled: false,
    noMembership: false,
    installments: [],
    ...p,
  };
}

describe("monthToDate", () => {
  test("те же дни прошлого месяца", () => {
    const m = monthToDate("2026-12-16");
    expect(m.current).toEqual({ from: "2026-12-01", to: "2026-12-16" });
    expect(m.previous).toEqual({ from: "2026-11-01", to: "2026-11-16" });
    expect(m.daysElapsed).toBe(16);
    expect(m.daysInMonth).toBe(31);
  });
  test("короткий прошлый месяц — по его конец", () => {
    expect(monthToDate("2026-03-31").previous).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
  test("январь — декабрь прошлого года", () => {
    expect(monthToDate("2027-01-05").previous).toEqual({ from: "2026-12-01", to: "2026-12-05" });
  });
});

describe("деньги", () => {
  test("поступило: оплаты, рассрочка по внесённым, прочие, минус возвраты", () => {
    const h = {
      sales: [
        sale({ clientId: "a", soldAt: "2026-12-02", totalAmount: 300 }),
        sale({
          clientId: "b",
          soldAt: "2026-11-20",
          totalAmount: 400,
          installments: [
            { amount: 200, paid: true, date: "2026-12-05", method: "card" },
            { amount: 200, paid: false, date: "2026-12-20", method: null },
          ],
        }),
      ],
      otherSales: [
        {
          id: "o1",
          clientId: null,
          soldAt: "2026-12-03",
          totalAmount: 50,
          itemName: "Вода",
          method: "cash",
        },
      ],
      refunds: [{ date: "2026-12-04", amount: 30, saleId: null, otherSaleId: "o1" }],
    };
    expect(cashIn(h, { from: "2026-12-01", to: "2026-12-16" })).toBe(300 + 200 + 50 - 30);
  });
  test("прогноз — по темпу", () => {
    expect(monthForecast(1600, 16, 31)).toBe(3100);
    expect(monthForecast(0, 0, 31)).toBe(0);
  });
});

describe("soldMemberships", () => {
  test("новые, продления, возвращения; пробные, разовые, перенос и отменённые — нет", () => {
    const sales = [
      sale({ clientId: "a", soldAt: "2026-12-02" }), // новый
      sale({ clientId: "b", soldAt: "2026-10-01", endsAt: "2026-11-30" }),
      sale({ clientId: "b", soldAt: "2026-12-03" }), // продление
      sale({ clientId: "c", soldAt: "2026-06-01", endsAt: "2026-07-01" }),
      sale({ clientId: "c", soldAt: "2026-12-04" }), // возвращение
      sale({ clientId: "d", soldAt: "2026-12-05", trial: true }),
      sale({ clientId: "e", soldAt: "2026-12-05", single: true }),
      sale({ clientId: "f", soldAt: "2026-12-05", carryover: true }),
      sale({ clientId: "g", soldAt: "2026-12-05", cancelled: true }),
    ];
    expect(soldMemberships(sales, { from: "2026-12-01", to: "2026-12-16" })).toEqual({
      total: 3,
      new: 1,
      renewal: 1,
      return: 1,
    });
  });
});

describe("renewalWindow", () => {
  test("закончились за 30 дней до конца отсрочки — кто продлил", () => {
    // сегодня 16.12: окно окончаний 2.11–1.12
    const sales = [
      sale({ clientId: "a", soldAt: "2026-10-10", endsAt: "2026-11-10" }),
      sale({ clientId: "a", soldAt: "2026-11-20" }), // продлил в отсрочку
      sale({ clientId: "b", soldAt: "2026-10-10", endsAt: "2026-11-10" }), // ушёл
      sale({ clientId: "c", soldAt: "2026-10-10", endsAt: "2026-11-10" }),
      sale({ clientId: "c", soldAt: "2026-12-10" }), // позже отсрочки — не продление
      sale({ clientId: "d", soldAt: "2026-11-10", endsAt: "2026-12-10" }), // ещё в отсрочке
      sale({ clientId: "e", soldAt: "2026-10-10", endsAt: "2026-11-10", cancelled: true }),
      sale({ clientId: "f", soldAt: "2026-10-10", endsAt: "2026-11-10", trial: true }),
    ];
    const r = renewalWindow(sales, "2026-12-16");
    expect(r.from).toBe("2026-11-02");
    expect(r.to).toBe("2026-12-01");
    expect(r).toMatchObject({ base: 3, renewed: 1, lost: 2 });
    expect(r.rate).toBeCloseTo(33.33, 1);
  });
  test("пакет персональных не продлевает групповой", () => {
    const sales = [
      sale({ clientId: "a", soldAt: "2026-10-10", endsAt: "2026-11-10" }),
      sale({ clientId: "a", soldAt: "2026-11-12", personal: true }),
    ];
    expect(renewalWindow(sales, "2026-12-16")).toMatchObject({ base: 1, renewed: 0 });
  });
  test("некого считать — доли нет", () => {
    expect(renewalWindow([], "2026-12-16").rate).toBeNull();
  });
});

describe("trialWindow", () => {
  test("пробные за 30 дней и купившие после", () => {
    const sales = [
      sale({ clientId: "a", soldAt: "2026-12-01", trial: true }),
      sale({ clientId: "a", soldAt: "2026-12-03" }),
      sale({ clientId: "b", soldAt: "2026-12-10", trial: true }),
      sale({ clientId: "c", soldAt: "2026-10-01", trial: true }), // давно
    ];
    expect(trialWindow(sales, "2026-12-16")).toMatchObject({
      trials: 2,
      converted: 1,
      lost: 1,
      rate: 50,
    });
  });
});

describe("тона", () => {
  test("сравнение", () => {
    expect(changePct(110, 100)).toBeCloseTo(10);
    expect(changePct(5, 0)).toBeNull();
    expect(changeTone(10)).toBe("good");
    expect(changeTone(-10)).toBe("bad");
    expect(changeTone(-10, false)).toBe("good");
    expect(changeTone(3)).toBe("neutral");
    expect(changeTone(null)).toBe("neutral");
  });
  test("доли и счётчики", () => {
    expect(rateTone(70, 60, 40)).toBe("good");
    expect(rateTone(50, 60, 40)).toBe("warn");
    expect(rateTone(30, 60, 40)).toBe("bad");
    expect(countTone(0)).toBe("good");
    expect(countTone(3)).toBe("bad");
    expect(countTone(3, 5)).toBe("warn");
    expect(countTone(undefined)).toBe("neutral");
  });
});

describe("рабочий день по клубам", () => {
  const item = (id: string, studio: string, due: string | null) => ({
    id,
    studio_id: studio,
    section_id: `sec-${studio}`,
    title: id,
    details: null,
    details_expanded: false,
    start_time: null,
    due_time: due,
    sort_order: 0,
  });
  const data = {
    sections: [
      { id: "sec-A", studio_id: "A", title: "Утро", sort_order: 0 },
      { id: "sec-B", studio_id: "B", title: "Утро", sort_order: 0 },
    ],
    items: [item("a1", "A", "10:00:00"), item("a2", "A", "20:00:00"), item("b1", "B", null)],
    checks: [
      {
        item_id: "b1",
        day: "2026-12-16",
        checked_by: null,
        checked_by_name: "Анна",
        checked_at: "2026-12-16T08:00:00Z",
      },
    ],
  };
  test("по клубам: клуб без пунктов пропущен", () => {
    const clubs = workdayByClub(data, ["A", "B", "C"], 12 * 60);
    expect(clubs).toEqual([
      { studioId: "A", done: 0, total: 2, overdue: 1 },
      { studioId: "B", done: 1, total: 1, overdue: 0 },
    ]);
    expect(workdayTotal(clubs)).toEqual({ done: 1, total: 3, overdue: 1, tone: "bad" });
  });
  test("всё сделано — хорошо", () => {
    expect(workdayTotal([{ studioId: "B", done: 1, total: 1, overdue: 0 }]).tone).toBe("good");
    expect(workdayTotal([]).tone).toBe("neutral");
  });
});

test("oldestDays", () => {
  const now = new Date(2026, 11, 16, 12);
  expect(oldestDays(null, now)).toBeNull();
  expect(oldestDays(new Date(2026, 11, 13, 20).toISOString(), now)).toBe(3);
});

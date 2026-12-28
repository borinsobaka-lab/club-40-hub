import { describe, expect, test } from "bun:test";
import {
  bookingPay,
  freeSlots,
  isPast,
  isStarted,
  massageClients,
  massageFinance,
  outsideHours,
  rangesError,
  tbilisiNow,
  weekLabel,
  weekStart,
  type MassageBooking,
  type MassageMembership,
} from "./logic";

const now = { date: "2027-01-15", minutes: 12 * 60 };
let n = 0;
const bk = (p: Partial<MassageBooking>): MassageBooking => ({
  id: `b${n++}`,
  specialist_id: "a",
  service_id: "s",
  date: "2027-01-10",
  start_time: "10:00",
  end_time: "11:00",
  status: "confirmed",
  cancelled_at: null,
  client_name: null,
  client_phone: null,
  client_email: null,
  comment: null,
  lang: null,
  source: "site",
  reminder_sent_at: null,
  membership: false,
  membership_id: null,
  trial: false,
  outcome: null,
  outcome_at: null,
  outcome_by_name: null,
  gift: false,
  gift_membership_id: null,
  client_id: null,
  price: 79,
  payout: 40,
  paid_at: null,
  client_paid_at: null,
  client_paid_amount: null,
  client_payment_method: null,
  created_at: "",
  created_by_name: null,
  cancelled_by_name: null,
  ...p,
});

describe("время", () => {
  test("Тбилиси и недели", () => {
    expect(tbilisiNow(new Date("2027-01-14T21:30:00Z"))).toEqual({
      date: "2027-01-15",
      minutes: 90,
    });
    expect(weekStart("2027-01-17")).toBe("2027-01-11");
    expect(weekStart("2027-01-11")).toBe("2027-01-11");
    expect(weekLabel("2027-01-11")).toBe("11–17 янв. 2027");
    expect(weekLabel("2026-12-28")).toBe("28 дек.–3 янв. 2027");
  });
  test("сеанс прошёл, когда закончился", () => {
    expect(isPast(bk({ date: now.date, end_time: "12:00" }), now)).toBe(true);
    expect(isPast(bk({ date: now.date, end_time: "12:30" }), now)).toBe(false);
  });
});

describe("freeSlots", () => {
  const days = [
    {
      specialist_id: "a",
      date: "2027-02-01",
      windows: [{ start: "10:00", end: "14:00" }],
      breaks: [{ start: "12:00", end: "12:30" }],
    },
  ];
  const base = { date: "2027-02-01", specialistId: "a", durationMin: 60, days };
  test("окно и перерыв", () => {
    expect(freeSlots({ ...base, rooms: 1, bookings: [] })).toEqual([
      "10:00",
      "10:30",
      "11:00",
      "12:30",
      "13:00",
    ]);
  });
  test("чужая запись занимает общий кабинет, отменённая — нет, своя переносимая — нет", () => {
    const other = bk({ specialist_id: "b", date: "2027-02-01" });
    expect(freeSlots({ ...base, rooms: 1, bookings: [other] })).toEqual([
      "11:00",
      "12:30",
      "13:00",
    ]);
    expect(freeSlots({ ...base, rooms: 2, bookings: [other] })).toHaveLength(5);
    expect(
      freeSlots({ ...base, rooms: 1, bookings: [{ ...other, status: "cancelled" }] }),
    ).toHaveLength(5);
    expect(freeSlots({ ...base, rooms: 1, bookings: [other], exceptId: other.id })).toHaveLength(5);
  });
});

test("часы работы: ошибки и записи вне часов", () => {
  const w = [{ start: "10:00", end: "14:00" }];
  expect(rangesError(w, [])).toBeNull();
  expect(rangesError([{ start: "14:00", end: "10:00" }], [])).toContain("раньше конца");
  expect(rangesError([...w, { start: "13:00", end: "15:00" }], [])).toContain("пересекаются");
  expect(rangesError(w, [{ start: "13:30", end: "14:30" }])).toContain("Перерыв");
  expect(outsideHours(w, [bk({}), bk({ start_time: "13:30", end_time: "14:30" })])).toHaveLength(1);
});

test("клиент — один человек по телефону или почте", () => {
  const list = massageClients(
    [
      bk({ client_name: "Нино", client_phone: "+995 599 11 22 33", client_paid_amount: 70 }),
      bk({
        client_name: "Нино К.",
        client_phone: "599112233",
        client_email: "N@x.io",
        date: "2027-01-12",
      }),
      bk({ client_email: "n@x.io", date: "2027-01-20" }),
      bk({ client_name: "Другая", client_phone: "555000111", status: "cancelled" }),
    ],
    now,
  );
  expect(list).toHaveLength(2);
  expect(list[0]).toMatchObject({
    name: "Нино К.",
    visits: 2,
    last: "2027-01-12",
    next: "2027-01-20",
    paid: 70,
  });
  expect(list[1]).toMatchObject({ visits: 0, cancelled: 1 });
});

const marked = { outcome: "done", outcome_at: "x", client_paid_at: "x" } as const;

test("оплата и итог записи одной строкой", () => {
  const next = { date: "2027-01-20" };
  const text = (p: Partial<MassageBooking>) =>
    bookingPay(bk(p), now).text.replace(/\s/g, " ").replaceAll("GEL", "₾");
  expect(text(next)).toBe("79 ₾ на месте");
  expect(text({ ...next, trial: true })).toBe("Пробный");
  expect(text({})).toBe("Не отмечен · 79 ₾");
  expect(text({ gift: true })).toBe("Не отмечен · подарочный");
  expect(text({ ...marked, client_paid_amount: 60, client_payment_method: "cash" })).toBe(
    "60 ₾ · Наличные",
  );
  expect(
    text({ ...marked, membership: true, client_paid_amount: 10, client_payment_method: "card" }),
  ).toBe("По абонементу · 10 ₾ · Карта");
  expect(text({ outcome: "done" })).toBe("79 ₾ по прайсу");
  expect(text({ outcome: "done", outcome_at: "x" })).toBe("Сумма не указана");
  expect(text({ outcome: "no_show", outcome_at: "x" })).toBe("Не пришёл");
  expect(isStarted(bk({ date: now.date, start_time: "12:00" }), now)).toBe(true);
  expect(isStarted(bk({ date: now.date, start_time: "12:30" }), now)).toBe(false);
});

test("финансы: внесённые суммы состоявшихся, прежние — по прайсу, неотмеченные — отдельно", () => {
  const m = {
    id: "m",
    total: 5,
    used: 1,
    price: 300,
    sold_on: "2027-01-05",
    start_date: "2027-01-05",
  } as MassageMembership;
  const f = massageFinance(
    [
      bk({ ...marked, client_paid_amount: 70, client_payment_method: "cash", paid_at: "x" }),
      bk({ outcome: "done" }),
      bk({ outcome: "done", outcome_at: "x" }),
      bk({ ...marked, trial: true, client_paid_amount: 30, client_payment_method: "card" }),
      bk({ outcome: "done", outcome_at: "x", gift: true, specialist_id: "b", payout: 50 }),
      bk({ ...marked, membership: true, client_paid_amount: 10, client_payment_method: "cash" }),
      bk({ outcome: "no_show", outcome_at: "x" }),
      bk({}),
      bk({ gift: true }),
      bk({ status: "cancelled" }),
      bk({ date: "2027-01-20" }),
      bk({ outcome: "done", date: "2026-12-31" }),
    ],
    [m, { ...m, price: null }, { ...m, sold_on: "2026-12-01" }],
    "2027-01-01",
    "2027-01-31",
    now,
  );
  expect(f).toMatchObject({
    sessions: 6,
    cancelled: 1,
    noShow: { count: 1, total: 0 },
    waiting: { count: 2, total: 79 },
    byKind: {
      self: { count: 3, total: 149 },
      trial: { count: 1, total: 30 },
      membership: { count: 1, total: 10 },
      gift: { count: 1, total: 0 },
    },
    legacy: { count: 1, total: 79 },
    noAmount: 1,
    discount: 9,
    byMethod: { cash: 80, card: 30, transfer: 0 },
    membershipsTotal: 300,
    membershipsCount: 2,
    membershipsNoPrice: 1,
    giftValue: 79,
    payout: 250,
    payoutPaid: 40,
    payoutDue: 210,
    income: 489,
    profit: 239,
  });
  expect(f.masters[0]).toMatchObject({ id: "a", sessions: 5, payout: 200, due: 160 });
  expect(f.masters[0].dueIds).toHaveLength(4);
});

import { describe, expect, test } from "bun:test";
import {
  freeSlots,
  isPast,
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

test("финансы: только проведённые сеансы периода, подарочные и абонементы — отдельно", () => {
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
      bk({
        client_paid_at: "x",
        client_paid_amount: 70,
        client_payment_method: "cash",
        paid_at: "x",
      }),
      bk({}),
      bk({ gift: true, specialist_id: "b", payout: 50 }),
      bk({ membership: true }),
      bk({ status: "cancelled" }),
      bk({ date: "2027-01-20" }),
      bk({ date: "2026-12-31" }),
    ],
    [m, { ...m, price: null }, { ...m, sold_on: "2026-12-01" }],
    "2027-01-01",
    "2027-01-31",
    now,
  );
  expect(f).toMatchObject({
    sessions: 4,
    cancelled: 1,
    selfTotal: 149,
    selfCount: 2,
    paidTotal: 70,
    paidCount: 1,
    membershipsTotal: 300,
    membershipsCount: 2,
    membershipsNoPrice: 1,
    membershipSessions: 1,
    giftSessions: 1,
    giftTotal: 79,
    payout: 170,
    payoutPaid: 40,
    payoutDue: 130,
    income: 449,
    profit: 279,
  });
  expect(f.byMethod).toEqual({ cash: 70, card: 0, transfer: 0 });
  expect(f.masters[0]).toMatchObject({ id: "a", sessions: 3, payout: 120, due: 80 });
  expect(f.masters[0].dueIds).toHaveLength(2);
});

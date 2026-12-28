import { describe, expect, test } from "bun:test";

import {
  addMinutes,
  freeDates,
  isEmail,
  masterFree,
  mastersFor,
  monthCells,
  nearestSlots,
  nextStep,
  servicesFor,
  shiftMonth,
  startsFor,
  stepNumber,
  type MassageCatalog,
  type MassageMaster,
  type SlotMap,
} from "./logic";

const master = (id: string, serviceIds: string[], inactive = false): MassageMaster => ({
  id,
  firstName: id,
  lastName: null,
  role: null,
  avatar: null,
  serviceIds,
  inactive,
  trainerId: null,
  ratingAvg: null,
  ratingCount: 0,
});
const service = (id: string, durationMin: number) => ({
  id,
  name: id,
  description: null,
  durationMin,
  price: 80,
  image: null,
});
const cat: MassageCatalog = {
  address: null,
  services: [service("short", 60), service("long", 90), service("nobody", 60)],
  specialists: [
    master("off", ["short"], true),
    master("a", ["short", "long"]),
    master("b", ["short"]),
  ],
};
const slots: SlotMap = {
  a: {
    short: { "2026-10-16": ["10:00", "17:00"], "2026-10-17": ["12:00"] },
    long: { "2026-10-16": ["10:00"] },
  },
  b: { short: { "2026-10-15": ["11:00"], "2026-10-16": ["17:00"] } },
};

describe("запись на массаж", () => {
  test("порядок шагов и пропуск уже выбранного", () => {
    expect(nextStep("master", {})).toBe("master");
    // Время выбрано на карточке массажиста — остаётся услуга.
    expect(nextStep("master", { specialistId: "a", date: "2026-10-16", start: "10:00" })).toBe(
      "service",
    );
    expect(nextStep("date", { date: "2026-10-16" })).toBe("date");
    const all = { specialistId: "a", serviceId: "short", date: "2026-10-16", start: "10:00" };
    expect(nextStep("service", all)).toBe("confirm");
    expect(stepNumber("date", "master")).toBe(3);
    expect(stepNumber("date", "confirm")).toBe(4);
  });

  test("массажисты: по услуге, не принимающие — последними", () => {
    expect(mastersFor(cat, {}).map((m) => m.id)).toEqual(["a", "b", "off"]);
    expect(mastersFor(cat, { serviceId: "long" }).map((m) => m.id)).toEqual(["a"]);
    const at = { serviceId: "short", date: "2026-10-16", start: "10:00" };
    expect(masterFree(slots, cat.specialists[1], at)).toBe(true);
    expect(masterFree(slots, cat.specialists[2], at)).toBe(false);
    expect(masterFree(slots, cat.specialists[0], {})).toBe(false);
  });

  test("услуги — только доступные под выбор", () => {
    const ids = (sel: object) => servicesFor(cat, slots, sel).map((s) => s.id);
    expect(ids({})).toEqual(["short", "long"]);
    expect(ids({ specialistId: "b" })).toEqual(["short"]);
    expect(ids({ date: "2026-10-16", start: "17:00" })).toEqual(["short"]);
  });

  test("дни, времена и ближайшее время", () => {
    expect(freeDates(cat, slots, {})).toEqual(["2026-10-15", "2026-10-16", "2026-10-17"]);
    expect(freeDates(cat, slots, { serviceId: "long" })).toEqual(["2026-10-16"]);
    expect(startsFor(cat, slots, "2026-10-16", {})).toEqual(["10:00", "17:00"]);
    expect(startsFor(cat, slots, "2026-10-16", { specialistId: "b" })).toEqual(["17:00"]);
    // Без услуги — по самой длинной, чтобы время подошло под любую.
    expect(nearestSlots(cat, slots, cat.specialists[1])).toEqual({
      date: "2026-10-16",
      starts: ["10:00"],
    });
    expect(nearestSlots(cat, slots, cat.specialists[0])).toBeNull();
  });

  test("календарь и время", () => {
    // 1 октября 2026 — четверг.
    expect(monthCells("2026-10").slice(0, 4)).toEqual([null, null, null, "2026-10-01"]);
    expect(monthCells("2026-10").at(-1)).toBe("2026-10-31");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(addMinutes("10:30", 90)).toBe("12:00");
    expect(isEmail("a@b.ge")).toBe(true);
    expect(isEmail("a@b")).toBe(false);
  });
});

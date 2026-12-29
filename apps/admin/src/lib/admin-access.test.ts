import { describe, expect, test } from "bun:test";

import {
  canOpenClubSection,
  canOpenRail,
  DASHBOARD_SECTION_KEYS,
  dashboardStudioIds,
  sectionStudioIds,
  type AdminAccess,
} from "./admin-access";
import { canOpenPath, DASHBOARD_ITEMS, firstAllowedUrl, railSectionKey } from "./nav-sections";
import { boardStudioIds, firstNameOf } from "@/lib/manager/boards";

const A = "studio-a";
const B = "studio-b";

/** Без сетевых прав (новая модель: разделы рейки и клуба — из ролей). */
const NETWORK = { rights: [], kbAdmin: false, manageAll: false, manageStudioIds: [] };

/** Сотрудник, заведённый до настройки разделов: строк прав нет. */
const legacy: AdminAccess = {
  ...NETWORK,
  rail: null,
  studios: { [A]: { owner: false, sections: null } },
};

const limited: AdminAccess = {
  ...NETWORK,
  rail: ["club", "app"],
  studios: {
    [A]: { owner: false, sections: ["schedule", "clients"] },
    [B]: { owner: false, sections: ["cash"] },
  },
};

/** Суперадминистратор: все сетевые права, рейка — вся (строки нет). */
const owner: AdminAccess = {
  rights: [
    "portal.admin",
    "users.manage",
    "roles.manage",
    "structure.manage",
    "studios.create",
    "audit.view",
    "kb.admin",
    "academy.admin",
  ],
  kbAdmin: true,
  manageAll: true,
  manageStudioIds: [A],
  rail: null,
  studios: { [A]: { owner: true, sections: ["cash"] } },
};

/** Партнёр — владелец клуба: всё в своём клубе, но не администратор сети. */
const partner: AdminAccess = {
  ...NETWORK,
  rights: ["users.manage"],
  manageStudioIds: [A],
  rail: ["club", "app"],
  studios: { [A]: { owner: true, sections: null } },
};

describe("права в админке", () => {
  test("без строк прав открыто всё, кроме «Пользователей и ролей»", () => {
    expect(canOpenRail(legacy, "staff")).toBe(true);
    expect(canOpenPath(legacy, A, "/dashboard")).toBe(true);
    expect(canOpenPath(legacy, A, "/trainers")).toBe(true);
    expect(canOpenPath(legacy, A, "/access")).toBe(false);
    expect(canOpenPath(legacy, A, "/kb-bases")).toBe(false);
    expect(canOpenPath(legacy, A, "/workday-settings")).toBe(false);
  });

  test("разделы рейки и клуба — по отметкам, по каждой студии", () => {
    expect(canOpenPath(limited, A, "/schedule")).toBe(true);
    expect(canOpenPath(limited, A, "/dashboard")).toBe(false);
    expect(canOpenPath(limited, B, "/schedule")).toBe(false);
    expect(canOpenPath(limited, B, "/cash")).toBe(true);
    expect(canOpenPath(limited, A, "/trainers")).toBe(false);
    expect(canOpenPath(limited, A, "/pay-rates")).toBe(false);
    expect(canOpenPath(limited, A, "/news")).toBe(true);
    expect(canOpenPath(limited, A, "/push-triggers")).toBe(true);
    // Студия без доступа — ни одного раздела клуба.
    expect(canOpenClubSection(limited, "other", "schedule")).toBe(false);
  });

  test("номенклатуры — раздел прав memberships", () => {
    const memberships: AdminAccess = {
      ...limited,
      studios: { [A]: { owner: false, sections: ["memberships"] } },
    };
    expect(canOpenPath(memberships, A, "/packages")).toBe(true);
    expect(canOpenPath(limited, A, "/packages")).toBe(false);
  });

  test("первая доступная страница", () => {
    expect(firstAllowedUrl(limited, A)).toBe("/schedule");
    expect(firstAllowedUrl(limited, B)).toBe("/cash");
    expect(firstAllowedUrl({ ...limited, rail: ["app"] }, A)).toBe("/news");
  });

  test("«Сотрудники» — в меню клуба, право — раздел рейки, от клуба не зависит", () => {
    for (const path of ["/trainers", "/payroll", "/admin-shifts", "/pay-rates"])
      expect(railSectionKey(path)).toBe("club");
    const staff: AdminAccess = { ...limited, rail: ["staff"] };
    expect(canOpenPath(staff, A, "/payroll")).toBe(true);
    expect(canOpenPath(staff, B, "/admin-shifts")).toBe(true);
    expect(canOpenPath(staff, A, "/schedule")).toBe(false);
    expect(firstAllowedUrl(staff, A)).toBe("/trainers");
    expect(canOpenPath(limited, A, "/payroll")).toBe(false);
  });

  test("«Скрипты LS» — по отметке раздела рейки, со всеми страницами", () => {
    expect(canOpenPath(legacy, A, "/scripts")).toBe(true);
    expect(canOpenPath(limited, A, "/scripts")).toBe(false);
    expect(canOpenPath(limited, A, "/scripts/settings")).toBe(false);
    const scripts: AdminAccess = { ...limited, rail: ["scripts"] };
    expect(canOpenPath(scripts, A, "/scripts/0f0e0d0c-0000-0000-0000-000000000000")).toBe(true);
    expect(canOpenPath(scripts, A, "/dashboard")).toBe(false);
    expect(firstAllowedUrl(scripts, A)).toBe("/scripts");
    // Страницы — в разделе «CRM», но права у скриптов и сделок свои.
    expect(railSectionKey("/scripts")).toBe("crm");
    expect(railSectionKey("/scripts/settings")).toBe("crm");
    expect(canOpenPath(scripts, A, "/crm")).toBe(false);
    const crm: AdminAccess = { ...limited, rights: ["crm.view"] };
    expect(canOpenPath(crm, A, "/crm")).toBe(true);
    expect(canOpenPath(crm, A, "/scripts")).toBe(false);
  });

  test("суперадминистратору открыто всё, включая «Пользователей и роли»", () => {
    expect(canOpenPath(owner, A, "/dashboard")).toBe(true);
    expect(canOpenPath(owner, A, "/trainers")).toBe(true);
    expect(canOpenPath(owner, A, "/pay-rates")).toBe(true);
    expect(canOpenPath(owner, A, "/access")).toBe(true);
    expect(canOpenPath(owner, A, "/access/users/x")).toBe(true);
    expect(canOpenPath(owner, A, "/access/roles")).toBe(true);
    expect(canOpenPath(owner, A, "/access/structure")).toBe(true);
    expect(canOpenPath(owner, A, "/access/log")).toBe(true);
    expect(canOpenPath(owner, A, "/kb-bases")).toBe(true);
    expect(canOpenPath(owner, A, "/workday-settings")).toBe(true);
    expect(canOpenPath(owner, A, "/scripts")).toBe(true);
  });

  test("партнёр — владелец клуба: свой клуб и его люди, но не сеть", () => {
    expect(canOpenPath(partner, A, "/cash")).toBe(true);
    expect(canOpenPath(partner, A, "/access")).toBe(true);
    expect(canOpenPath(partner, A, "/access/roles")).toBe(true);
    expect(canOpenPath(partner, A, "/access/log")).toBe(false);
    expect(canOpenPath(partner, A, "/kb-bases")).toBe(false);
    expect(canOpenPath(partner, A, "/import-1c")).toBe(true);
    expect(canOpenPath(partner, A, "/trainers")).toBe(false);
    expect(canOpenPath(partner, A, "/scripts")).toBe(false);
  });

  test("дашборд над студиями — только студии, где он открыт", () => {
    expect(dashboardStudioIds(legacy)).toEqual([A]);
    expect(dashboardStudioIds(limited)).toEqual([]);
    expect(dashboardStudioIds(owner)).toEqual([A]);
    const mixed: AdminAccess = {
      ...NETWORK,
      rail: ["club"],
      studios: {
        [A]: { owner: false, sections: ["dashboard-control", "dashboard-overview"] },
        [B]: { owner: false, sections: ["cash"] },
      },
    };
    expect(dashboardStudioIds(mixed)).toEqual([A]);
    // Раздел рейки открыт из любой студии — от активной не зависит.
    expect(canOpenPath(mixed, B, "/dashboard")).toBe(true);
    expect(firstAllowedUrl(mixed, B)).toBe("/cash");
    expect(firstAllowedUrl({ ...mixed, studios: { [A]: mixed.studios[A] } }, A)).toBe(
      "/dashboard/control",
    );
    // Без «Клуба» в рейке дашборд закрыт, как и разделы студий.
    expect(canOpenPath({ ...mixed, rail: ["app"] }, A, "/dashboard")).toBe(false);
  });
});

describe("подразделы дашборда по одному", () => {
  const trainer: AdminAccess = {
    ...NETWORK,
    rail: ["club"],
    studios: {
      [A]: { owner: false, sections: ["dashboard-classes"] },
      [B]: { owner: false, sections: ["dashboard-clients"] },
    },
    rights: ["coach.edit"],
  };
  test("открыты только выданные — из любого клуба", () => {
    const open = DASHBOARD_ITEMS.map((i) => i.url).filter((u) => canOpenPath(trainer, A, u));
    expect(open).toEqual(["/dashboard/coach", "/dashboard/clients", "/dashboard/classes"]);
  });
  test("в подразделе — клубы, где он открыт; «Лиза» — по всем клубам", () => {
    expect(sectionStudioIds(trainer, "dashboard-classes")).toEqual([A]);
    expect(sectionStudioIds(trainer, "dashboard-clients")).toEqual([B]);
    expect(boardStudioIds(trainer, "coach")).toEqual([A, B]);
  });
  test("открыт только один подраздел — на него и ведёт вход", () => {
    const one: AdminAccess = {
      ...trainer,
      studios: { [A]: { owner: false, sections: ["dashboard-classes"] } },
      rights: [],
    };
    expect(firstAllowedUrl(one, A)).toBe("/dashboard/classes");
  });
  test("у каждого права есть страница меню", () => {
    expect(DASHBOARD_ITEMS.flatMap((i) => i.section ?? []).sort()).toEqual(
      [...DASHBOARD_SECTION_KEYS].sort(),
    );
  });
});

describe("«Настя» (цели руководителя)", () => {
  test("страница — только с правом manager.*, остальной дашборд — как был", () => {
    const staff: AdminAccess = {
      ...NETWORK,
      rail: ["club"],
      studios: { [A]: { owner: false, sections: ["dashboard-control", "dashboard-overview"] } },
    };
    expect(canOpenPath(staff, A, "/dashboard/control")).toBe(true);
    expect(canOpenPath(staff, A, "/dashboard/manager")).toBe(false);
    expect(canOpenPath({ ...staff, rights: ["manager.edit"] }, A, "/dashboard/manager")).toBe(true);
    expect(canOpenPath({ ...staff, rights: ["manager.admin"] }, A, "/dashboard/manager")).toBe(
      true,
    );
    // Остальной дашборд для него не нужен: показатели — по всем клубам сотрудника.
    const only: AdminAccess = {
      ...staff,
      studios: { [A]: { owner: false, sections: [] } },
      rights: ["manager.edit"],
    };
    expect(canOpenPath(only, A, "/dashboard/manager")).toBe(true);
    expect(canOpenPath(only, A, "/dashboard/control")).toBe(false);
    expect(boardStudioIds(only, "manager")).toEqual([A]);
    // Без клубов страница закрыта: считать не по чему.
    expect(
      canOpenPath({ ...staff, studios: {}, rights: ["manager.edit"] }, A, "/dashboard/manager"),
    ).toBe(false);
  });
});

describe("«Лиза» (раздел старшего тренера)", () => {
  const coach: AdminAccess = {
    ...NETWORK,
    rail: ["club"],
    studios: { [A]: { owner: false, sections: ["schedule"] } },
    rights: ["coach.edit"],
  };
  test("открыт без дашборда, остальной дашборд — закрыт", () => {
    expect(canOpenPath(coach, A, "/dashboard/coach")).toBe(true);
    for (const url of [
      "/dashboard",
      "/dashboard/control",
      "/dashboard/manager",
      "/dashboard/sales",
    ])
      expect(canOpenPath(coach, A, url)).toBe(false);
    expect(boardStudioIds(coach, "coach")).toEqual([A]);
  });
  test("права «Насти» его не открывают, без клуба — закрыт", () => {
    expect(canOpenPath({ ...coach, rights: ["manager.admin"] }, A, "/dashboard/coach")).toBe(false);
    expect(canOpenPath({ ...coach, studios: {} }, A, "/dashboard/coach")).toBe(false);
  });
  test("единственный раздел — на него и ведёт вход", () => {
    expect(firstAllowedUrl({ ...coach, studios: { [A]: { owner: false, sections: [] } } }, A)).toBe(
      "/dashboard/coach",
    );
  });
  test("имя в меню — из «Фамилия Имя»", () => {
    expect(firstNameOf("Петрова Анна")).toBe("Анна");
    expect(firstNameOf("Анна")).toBe("Анна");
    expect(firstNameOf("anna@example.com")).toBe("anna@example.com");
    expect(firstNameOf("  ")).toBeNull();
  });
});

describe("«Аудиоаналитика»: подразделы по одному", () => {
  const desk: AdminAccess = {
    ...NETWORK,
    rail: [],
    studios: {},
    rights: ["audio.shifts", "audio.agreements"],
  };
  test("открыты только свои подразделы и страница без своего права", () => {
    const open = (url: string) => canOpenPath(desk, null, url);
    for (const url of ["/audio/shifts", "/audio/shifts/x1", "/audio/agreements", "/audio/about"])
      expect(open(url)).toBe(true);
    for (const url of ["/audio", "/audio/", "/audio/script", "/audio/metrics", "/audio/app"])
      expect(open(url)).toBe(false);
    expect(firstAllowedUrl(desk, null)).toBe("/audio/shifts");
  });
  test("без прав раздела закрыто всё", () => {
    expect(canOpenPath({ ...desk, rights: ["crm.view"] }, null, "/audio/about")).toBe(false);
  });
});

describe("клубы раздела", () => {
  test("только клубы, где раздел открыт", () => {
    expect(sectionStudioIds(limited, "cash")).toEqual([B]);
    expect(sectionStudioIds(limited, "clients")).toEqual([A]);
    expect(sectionStudioIds(limited, "feedback")).toEqual([]);
    expect(sectionStudioIds(legacy, "feedback")).toEqual([A]);
    expect(sectionStudioIds(owner, "nps")).toEqual([A]);
  });
});

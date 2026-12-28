import { describe, expect, test } from "bun:test";

import { helpSectionOf, helpTopicFor } from "./help";

describe("справка по разделам", () => {
  test("у каких страниц она есть", () => {
    expect(helpSectionOf("/schedule")).toBe("club");
    expect(helpSectionOf("/payroll")).toBe("club");
    expect(helpSectionOf("/crm/inbox")).toBe("crm");
    expect(helpSectionOf("/scripts")).toBe("crm");
    expect(helpSectionOf("/massage/finance")).toBe("massage");
    expect(helpSectionOf("/audio/shifts")).toBe("audio");
    expect(helpSectionOf("/push-triggers")).toBe("app");
    expect(helpSectionOf("/kb")).toBe("kb");
    expect(helpSectionOf("/access/roles")).toBe("manage");
  });

  test("нет — у дашборда и скрытых разделов", () => {
    for (const path of ["/dashboard", "/dashboard/control", "/academy", "/analytics"])
      expect(helpSectionOf(path)).toBeNull();
  });

  test("открывается тема текущей страницы", () => {
    const topics = [
      { id: "start", pages: ["/kb"] },
      { id: "read", pages: ["/kb/:/:"] },
      { id: "analytics", pages: ["/kb/:/analytics"] },
      { id: "faq" },
    ];
    expect(helpTopicFor(topics, "/kb")?.id).toBe("start");
    expect(helpTopicFor(topics, "/kb/b1")?.id).toBe("start");
    expect(helpTopicFor(topics, "/kb/b1/n1")?.id).toBe("read");
    // Точный адрес важнее «любого куска», даже если тема стоит ниже.
    expect(helpTopicFor(topics, "/kb/b1/analytics")?.id).toBe("analytics");
    expect(helpTopicFor(topics, "/other")?.id).toBe("start");
    expect(helpTopicFor([], "/kb")).toBeUndefined();
  });
});

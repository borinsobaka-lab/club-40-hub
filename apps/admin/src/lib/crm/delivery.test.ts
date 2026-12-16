import { describe, expect, test } from "bun:test";

import {
  deliveryReason,
  deliveryReasonText,
  formatChannelError,
  messageDelivery,
  parseChannelError,
} from "./delivery";

describe("статус доставки сообщения CRM", () => {
  test("значки: отправлено, доставлено, прочитано, не доставлено", () => {
    expect(messageDelivery("whatsapp", "received", null)).toBeNull();
    expect(messageDelivery("whatsapp", "sent", null)?.icon).toBe("sent");
    expect(messageDelivery("whatsapp", "delivered", null)).toMatchObject({
      icon: "delivered",
      label: "Доставлено",
    });
    expect(messageDelivery("instagram", "read", null)).toMatchObject({
      icon: "read",
      label: "Прочитано",
    });
    const failed = messageDelivery("whatsapp", "failed", "131026: Message undeliverable");
    expect(failed).toMatchObject({ icon: "failed", label: "Не доставлено" });
    expect(failed?.reason?.title).toBe("Сообщение не доставить");
  });

  test("подсказка говорит, чего канал не сообщает", () => {
    expect(messageDelivery("telegram_bot", "sent", null)?.hint).toContain("не узнаёт о прочтении");
    expect(messageDelivery("instagram", "sent", null)?.hint).toContain("не сообщает");
    expect(messageDelivery("whatsapp", "read", null)?.hint).toContain("отчёты о прочтении");
  });

  test("формат ответа канала", () => {
    expect(formatChannelError(10, 2018278, "outside window")).toBe("10/2018278: outside window");
    expect(formatChannelError(null, null, "текст")).toBe("текст");
    expect(parseChannelError("10/2018278: (#10) outside")).toEqual({
      code: 10,
      subcode: 2018278,
      text: "(#10) outside",
    });
    expect(parseChannelError("403: Forbidden: bot was blocked by the user")).toMatchObject({
      code: 403,
      text: "Forbidden: bot was blocked by the user",
    });
    expect(parseChannelError("просто текст")).toEqual({
      code: null,
      subcode: null,
      text: "просто текст",
    });
  });

  test("WhatsApp: коды из документации Cloud API", () => {
    expect(deliveryReason("whatsapp", "131047: Re-engagement message").title).toContain("24 часов");
    expect(deliveryReason("whatsapp", "131050: User opted out").title).toContain("отказался");
    expect(deliveryReason("whatsapp", "131049: healthy ecosystem").title).toContain("рекламное");
    expect(deliveryReason("whatsapp", "131056: pair rate").title).toContain("подряд");
    expect(deliveryReason("whatsapp", "132001: Template name does not exist").title).toContain(
      "Шаблона нет",
    );
    expect(deliveryReason("whatsapp", "250: Permission").title).toContain("разрешения");
    const r = deliveryReason("whatsapp", "131026: Message undeliverable");
    expect(r).toMatchObject({ known: true, raw: "131026: Message undeliverable" });
  });

  test("Messenger и Instagram: код и подкод", () => {
    expect(deliveryReason("facebook", "10/2018278: (#10) outside").title).toContain("24 часов");
    expect(deliveryReason("instagram", "10/2534022: outside").title).toContain("24 часов");
    expect(deliveryReason("facebook", "551/1545041: unavailable").title).toBe(
      "Клиент сейчас недоступен",
    );
    expect(deliveryReason("instagram", "100/2534014: No matching user").title).toContain(
      "не найден",
    );
    expect(deliveryReason("facebook", "200/2018028: not reviewed").title).toContain("проверку");
    // Подкод нам не знаком — по коду.
    expect(deliveryReason("facebook", "551/1: x").title).toContain("не принимает");
    // Без подкода, но с текстом про окно.
    expect(
      deliveryReason("facebook", "10: This message is sent outside of allowed window").title,
    ).toContain("24 часов");
  });

  test("Telegram-бот: тексты Bot API", () => {
    expect(
      deliveryReason("telegram_bot", "403: Forbidden: bot was blocked by the user").title,
    ).toBe("Клиент заблокировал бота");
    expect(deliveryReason("telegram_bot", "403: Forbidden: user is deactivated").title).toContain(
      "удалён",
    );
    expect(deliveryReason("telegram_bot", "400: Bad Request: chat not found").title).toBe(
      "Чат не найден",
    );
    expect(deliveryReason("telegram_bot", "429: Too Many Requests: retry after 5").title).toContain(
      "частоту",
    );
    expect(deliveryReason("telegram_bot", "413: Request Entity Too Large").title).toContain(
      "большой",
    );
  });

  test("личный Telegram: готовый текст сервиса — как есть", () => {
    expect(
      deliveryReason("telegram_user", "Человек запретил писать ему или заблокировал аккаунт"),
    ).toMatchObject({
      title: "Человек запретил писать ему или заблокировал аккаунт",
      raw: null,
    });
    expect(deliveryReason("telegram_user", "Telegram: USER_IS_BLOCKED").title).toBe(
      "Переписка заблокирована",
    );
  });

  test("незнакомый код и пустая причина", () => {
    const r = deliveryReason("whatsapp", "999999: Something new");
    expect(r).toMatchObject({
      known: false,
      title: "WhatsApp не доставил сообщение",
      detail: "Something new",
    });
    expect(deliveryReasonText("whatsapp", "999999: Something new")).toBe("WhatsApp: Something new");
    expect(deliveryReason("instagram", null).title).toBe("Instagram не сообщил причину");
  });
});

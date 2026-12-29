import type { Dictionary } from "../types";

/** Раздел: оплата абонемента в приложении (KEEPZ). */
const dict: Dictionary = {
  "Оплатить {amount} ₾": "Pay {amount} ₾",
  "Открываем оплату…": "Opening payment…",
  "У вас уже есть абонемент — следующий оформит администратор.":
    "You already have a membership — the front desk will set up the next one.",
  "Этот абонемент сейчас нельзя оплатить в приложении — обратитесь к администратору.":
    "This membership can't be paid for in the app right now — please contact the front desk.",
  "Предыдущая оплата ещё обрабатывается. Подождите пару минут — платить второй раз не нужно.":
    "Your previous payment is still being processed. Please wait a couple of minutes — there's no need to pay again.",
  "Слишком много попыток. Попробуйте позже.": "Too many attempts. Please try again later.",
  "Не удалось открыть оплату. Попробуйте ещё раз или обратитесь к администратору.":
    "Couldn't open the payment page. Try again or contact the front desk.",
  "Вернитесь в приложение": "Go back to the app",
  "Закройте эту страницу и откройте приложение студии: там, в разделе «Абонементы», мы покажем результат оплаты.":
    "Close this page and open the studio app: you'll see the payment result under “Memberships”.",
  "Абонемент оформлен": "Your membership is ready",
  "Оплата не прошла": "Payment failed",
  "Оплата ещё не подтверждена": "Payment not confirmed yet",
  "Проверяем оплату…": "Checking your payment…",
  "«{name}» уже у вас. Срок пойдёт с первого посещения.":
    "“{name}” is yours. It starts on your first visit.",
  "Абонемент не оформлен. Попробуйте ещё раз или обратитесь к администратору.":
    "The membership wasn't purchased. Try again or contact the front desk.",
  "Если вы уже оплатили, абонемент появится здесь сам — обычно в течение нескольких минут. Платить второй раз не нужно.":
    "If you've already paid, the membership will appear here automatically — usually within a few minutes. There's no need to pay again.",
  "Это займёт несколько секунд.": "This will take a few seconds.",
  "Вернуться к оплате": "Back to payment",
  Отлично: "Great",
};

export default dict;

import { NEWS, NPS_COMMENTS, FEEDBACK, COMMENTS, SERVICES, WORKDAY, WORKDAY_RESULTS, WORKDAY_TAGS, PUSHES, TRAINER_REVIEWS, KATE } from "./content";
import { STUDIOS, WORKOUTS, type Client, type Put, type World } from "./clubs";
import { at, chance, day, dayMs, fixedId, int, month, NOW, past, pick, rnd, shuffle, uuid, weekday, weighted } from "./util";

/** Всё вокруг абонементов: касса, товары, смены, отзывы, пуши, контент приложения. */
export function extras(put: Put, w: World) {
  const all = STUDIOS.map((s) => s.id);
  const adminOf = (si: number, d: number) => w.admins[STUDIOS[si].admins[Math.abs(d) % 4 < 2 ? 0 : 1]];
  const active = w.clients.filter((c) => c.live && !c.vip);
  const regular = w.clients.filter((c) => c.bought > 0 && !c.vip);
  const attended = w.bookings.filter((b) => b.status === "attended");

  // Товары и услуги
  const ITEMS: [string, string, number, number][] = [
    ["product", "Носки с нескользящей подошвой", 890, 8], ["product", "Бутылка для воды Nova", 1290, 4], ["product", "Коврик для йоги", 4900, 1.5], ["product", "Лента-эспандер", 1190, 3],
    ["product", "Протеиновый батончик", 260, 7], ["service", "Расслабляющий массаж, 60 минут", 4500, 4], ["service", "Аренда полотенца", 150, 6], ["service", "Диагностика тела", 2500, 2],
  ];
  const items = STUDIOS.map((s) => ITEMS.map(([kind, name, price, weight]) => ({ row: { id: uuid(), studio_id: s.id, kind, name, price, is_active: true, created_at: at(-400, 700) }, weight })));
  put("sale_items", items.flat().map((i) => i.row));
  const other: Record<string, unknown>[] = [];
  const otherByDay = new Map<string, number>();
  for (let d = -500; d <= 0; d++) STUDIOS.forEach((s, si) => {
    let n = weighted([[0, 3], [1, 4], [2, 2.5], [3, 1]]);
    while (n--) {
      const it = weighted(items[si].map((i) => [i.row, i.weight] as const));
      const q = it.price < 300 && chance(0.4) ? 2 : 1;
      const a = adminOf(si, d);
      other.push({ id: uuid(), studio_id: s.id, item_id: it.id, item_kind: it.kind, item_name: it.name, client_id: regular.length && chance(0.8) ? pick(regular).id : null, admin_id: a.userId, admin_name: a.full, seller_id: a.id, quantity: q, unit_price: it.price, total_amount: it.price * q, discount_amount: 0, sold_at: day(d), created_at: past(d, int(560, 1240)), payment_method: weighted([["card", 7], ["transfer", 2], ["cash", 2]]) });
      otherByDay.set(`${si}:${d}`, (otherByDay.get(`${si}:${d}`) ?? 0) + it.price * q);
    }
  });
  put("other_sales", other);

  // Касса: выручка дня и расходы месяца
  const cash: Record<string, unknown>[] = [];
  const op = (si: number, d: number, kind: string, category: string, amount: number, comment: string, m = 1260) =>
    cash.push({ id: uuid(), studio_id: STUDIOS[si].id, user_id: adminOf(si, d).userId, kind, category, amount: Math.round(amount), comment, occurred_at: past(d, m), created_at: past(d, m) });
  const income = new Map<string, number>(), monthly = new Map<string, number>();
  for (const s of w.sales) for (const p of s.payments.length ? s.payments : [{ paid: s.day, amount: s.total }]) {
    if (p.paid === null) continue;
    income.set(`${s.studio}:${p.paid}`, (income.get(`${s.studio}:${p.paid}`) ?? 0) + p.amount);
    const k = `${s.studio}:${day(p.paid).slice(0, 7)}`;
    monthly.set(k, (monthly.get(k) ?? 0) + p.amount);
  }
  for (let d = -500; d <= 0; d++) STUDIOS.forEach((s, si) => {
    const inc = income.get(`${si}:${d}`); if (inc) op(si, d, "income", "membership", inc, "Абонементы за день");
    const o = otherByDay.get(`${si}:${d}`); if (o) op(si, d, "income", "merch", o, "Товары и услуги за день", 1265);
    const dm = Number(day(d).slice(8)), turnover = monthly.get(`${si}:${day(d).slice(0, 7)}`) ?? 0;
    const prev = monthly.get(`${si}:${day(d - 28).slice(0, 7)}`) ?? turnover;
    if (dm === 5) op(si, d, "expense", "rent", [185000, 165000, 155000][si], "Аренда зала", 700);
    if (dm === 1 || dm === 16) op(si, d, "expense", "salary", prev * 0.16, dm === 1 ? "Зарплата за вторую половину месяца" : "Зарплата за первую половину месяца", 780);
    if (dm === 10) op(si, d, "expense", "utilities", int(16000, 23000), "Электричество, вода, интернет", 690);
    if (dm === 3 || dm === 18) op(si, d, "expense", "marketing", int(14000, 26000), pick(["Реклама в VK", "Яндекс Директ", "Съёмка роликов"]), 760);
    if (weekday(d) === 3) op(si, d, "expense", "supplies", int(1800, 6200), pick(["Вода и стаканы", "Моющие средства", "Полотенца", "Цветы на ресепшен"]), 820);
  });
  put("cash_operations", cash);

  // Смены администраторов
  const shifts: Record<string, unknown>[] = [];
  for (let d = -500; d <= 21; d++) STUDIOS.forEach((s, si) => shifts.push({ id: uuid(), studio_id: s.id, trainer_id: adminOf(si, d).id, shift_date: day(d), created_by: w.owner.userId, created_at: at(d - 14, 700) }));
  put("admin_shifts", shifts);
  const staff = [...w.trainers, ...w.admins];
  put("payroll_adjustments", Array.from({ length: 34 }, () => {
    const d = -int(0, 200), plus = chance(0.8);
    return { id: uuid(), trainer_id: pick(staff).id, kind: plus ? "bonus" : "deduction", amount: plus ? pick([1500, 2000, 3000, 5000]) : pick([500, 1000]), adjusted_on: day(d), reason: plus ? pick(["Замена коллеги", "Мастер-класс", "Лучший отзыв месяца", "Помощь на открытом уроке"]) : "Опоздание", created_by: w.owner.userId, created_by_name: w.owner.full, created_at: past(d, 800) };
  }));

  // NPS
  const byType = ["first_lessons", "first_month", "before_renewal", "after_return"];
  const nps = Array.from({ length: 310 }, (_, i) => {
    const d = -Math.floor(Math.pow(rnd(), 1.4) * 400), c = pick(regular);
    const score = weighted([[10, 44], [9, 27], [8, 13], [7, 6], [6, 4], [5, 2], [4, 1], [3, 1]]);
    const pool = score >= 9 ? NPS_COMMENTS.high : score >= 7 ? NPS_COMMENTS.mid : NPS_COMMENTS.low;
    const when = past(d, int(560, 1320)), read = d < -1 || i % 3 === 0;
    return { id: uuid(), score, client_name: c.full, comment: chance(0.62) ? pick(pool) : null, language: "ru", survey_type: pick(byType), handled: score < 7 ? d < -4 : false, created_at: when, studio_id: STUDIOS[c.studio].id, user_id: c.userId, client_id: c.id, read_at: read ? past(d + 1, 640) : null, read_by: read ? w.owner.userId : null, read_by_name: read ? w.owner.full : null };
  });
  put("nps_responses", nps);
  put("nps_survey_prompts", nps.filter((r) => r.user_id).flatMap((r) => {
    const base = { user_id: r.user_id, survey_type: r.survey_type, client_id: r.client_id, studio_id: r.studio_id, shown_at: r.created_at };
    return [{ ...base, id: uuid(), occasion: `demo-${r.id}`, answered_at: r.created_at, response_id: r.id }, ...(chance(0.4) ? [{ ...base, id: uuid(), occasion: `demo-x-${r.id}`, closed_at: r.created_at }] : [])];
  }));

  // Обратная связь и заявки
  put("feedback", FEEDBACK.map(([topic, mood, message, answer], i) => {
    const d = -Math.floor(i * 2.6), c = pick(regular), done = i > 3, who = adminOf(c.studio, d);
    return { id: uuid(), topic, mood, message, client_name: c.full, client_contact: c.phone, status: done ? "resolved" : "pending", resolved_by: done ? who.userId : null, resolved_by_name: done ? who.full : null, resolved_at: done ? past(d + 1, 720) : null, resolution_comment: done ? answer : null, created_at: past(d, int(600, 1290)), studio_id: STUDIOS[c.studio].id, source: chance(0.75) ? "app" : "link" };
  }));
  put("client_requests", shuffle(active.filter((c) => c.userId)).slice(0, 26).map((c, i) => {
    const d = -Math.floor(i * 1.3), done = i > 6, who = adminOf(c.studio, d), personal = i % 3 !== 2;
    return { id: uuid(), studio_id: STUDIOS[c.studio].id, client_id: c.id, user_id: c.userId, kind: personal ? "personal" : "diagnostic", goals: personal ? shuffle(["flexibility", "body_shape", "stress_relief", "weight_loss"]).slice(0, 2) : [], comment: personal ? pick(["Удобно утром по будням", "Хочу подготовиться к отпуску", "Нужна помощь со шпагатом", "После 19:00, лучше вторник"]) : "Хочу посмотреть прогресс за три месяца", created_at: past(d, int(560, 1290)), processed_at: done ? past(d + 1, 700) : null, processed_by: done ? who.userId : null, processed_by_name: done ? who.full : null };
  }));

  // Комментарии по клиентам: у действующих — свежие
  put("client_comments", [...active, ...active, ...shuffle(regular).slice(0, 160)].filter(() => chance(0.55)).map((c, i) => {
    const d = i % 4 === 0 ? -int(0, 6) : -int(1, 120), a = adminOf(c.studio, d);
    const sale = chance(0.4) ? w.memberships.find((m) => m === c.live) : undefined;
    return { id: uuid(), client_id: c.id, sale_id: sale?.saleId ?? null, studio_id: STUDIOS[c.studio].id, kind: "note", body: pick(COMMENTS), author_id: a.userId, author_name: a.full, created_at: past(Math.max(d, c.reg), int(560, 1280)) };
  }));

  // Кого показывает «Контроль» на дашборде — почти всем уже позвонили
  const urgent = active.filter((c) => {
    const m = c.live!, sale = w.sales.find((s) => s.id === m.saleId)!;
    return (m.visits ?? 9) <= 4 || (m.ends !== null && m.ends <= 7) || sale.payments.some((p) => p.paid === null && p.due < 0);
  });
  put("client_comments", urgent.filter(() => chance(0.86)).map((c) => {
    const d = -int(0, 5), a = adminOf(c.studio, d);
    return { id: uuid(), client_id: c.id, sale_id: c.live!.saleId, studio_id: STUDIOS[c.studio].id, kind: "note", body: pick(COMMENTS), author_id: a.userId, author_name: a.full, created_at: past(Math.max(d, c.reg), int(560, 1280)) };
  }));

  // Рабочий день: сегодня и 60 дней истории. Кто сколько пропускает — по
  // администратору; счёт свой, не rnd(), чтобы не сдвинуть остальные данные.
  const sections: Record<string, unknown>[] = [], tasks: Record<string, unknown>[] = [], checks: Record<string, unknown>[] = [];
  let seed = 7;
  const roll = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const DAYS = 60;
  STUDIOS.forEach((s, si) => { let n = 0; WORKDAY.forEach(([title, list], i) => {
    const section = uuid();
    sections.push({ id: section, studio_id: s.id, title, sort_order: i });
    list.forEach(([text, start, due, tag, details, hint], j) => {
      const id = uuid(), [h, m] = due.split(":").map(Number), end = h * 60 + m;
      tasks.push({ id, studio_id: s.id, section_id: section, title: text, start_time: start, due_time: due, details: details ?? null, details_expanded: false, tag_ids: [fixedId(`workday-tag-${tag}`)], requires_result: !!hint, result_hint: hint ?? null, sort_order: j, updated_by: w.owner.userId });
      for (let d = -DAYS; d <= 0; d++) {
        const a = adminOf(si, d), weak = 0.03 + (w.admins.indexOf(a) % 4) * 0.035, r = roll(), at0 = roll();
        const late = r > 1 - weak * 1.5, minute = late ? end + 5 + Math.round(at0 * 50) : end - 3 - Math.round(at0 * 40);
        if (r < weak || (d === 0 && dayMs(0, minute) > NOW && !(n++ < 1 && NOW > dayMs(0, 600)))) continue;
        checks.push({ item_id: id, day: day(d), studio_id: s.id, checked_by: a.userId, checked_by_name: a.full, checked_at: d ? at(d, minute) : past(d, minute), result: hint ? WORKDAY_RESULTS[text][Math.floor(at0 * 3)] : null });
      }
    });
  }); });
  put("workday_tags", WORKDAY_TAGS.map(([name, color]) => ({ id: fixedId(`workday-tag-${name}`), name, color })));
  put("workday_settings", STUDIOS.map((s) => ({ studio_id: s.id, staff_visible: true, opened_on: day(-DAYS), tracked_from: day(-DAYS), frozen_through: day(-DAYS - 1) })));
  put("workday_sections", sections); put("workday_items", tasks); put("workday_checks", checks);

  // Пуши: рассылки и лента клиентки
  const people = regular.filter((c) => c.userId).length;
  const push = PUSHES.map(([title, message, d], i) => {
    const sent = d < 0, n = people - i * 9, dv = Math.round(n * 0.78);
    return { id: uuid(), studio_id: null, title, message, action_url: "/", segments: ["all"], scheduled_at: at(d, 720), sent_at: sent ? at(d, 720) : null, finished_at: sent ? at(d, 721) : null, status: sent ? "sent" : "scheduled", sent_count: sent ? dv : 0, delivered_count: sent ? Math.round(dv * 0.96) : 0, read_count: sent ? Math.round(n * (0.42 + rnd() * 0.25)) : 0, recipients_count: sent ? n : 0, devices_count: sent ? dv : 0, failed_count: sent ? int(1, 6) : 0, created_at: past(d - 1, 700), studio_ids: all, translations: {}, trigger_key: null as string | null };
  });
  const own: [string, string, string, string, number, number][] = [
    ["class_reminder", "Скоро тренировка", "Анна, скоро «Аэростретчинг» — ждём вас! Если планы изменились — отмените запись в приложении.", "/schedule", 0, 600],
    ["rate_trainer", "Оцените тренировку", "Анна, как прошла «Растяжка»? Оцените тренера — Полина Орлова. Это займёт пару секунд.", "/", -2, 1230],
    ["membership_activated", "Абонемент оформлен", "Анна, абонемент «12 тренировок» оформлен. До встречи на тренировке!", "/memberships", -14, 800],
  ];
  const trig = own.map(([key, title, message, url, d, m]) => ({ ...push[0], id: uuid(), title, message, action_url: url, scheduled_at: past(d, m), sent_at: past(d, m), finished_at: past(d, m), status: "sent", sent_count: 1, delivered_count: 1, read_count: d < -1 ? 1 : 0, recipients_count: 1, devices_count: 1, failed_count: 0, created_at: past(d, m), trigger_key: key as string | null, d }));
  put("push_notifications", [...push, ...trig.map(({ d: _, ...r }) => r)]);
  put("push_recipients", [
    ...push.filter((p) => p.status === "sent").map((p, i) => ({ notification_id: p.id, user_id: w.hero.userId, created_at: p.sent_at, read_at: i > 0 ? p.sent_at : null })),
    ...trig.map((p) => ({ notification_id: p.id, user_id: w.hero.userId, created_at: p.sent_at, read_at: p.d < -1 ? p.sent_at : null })),
  ]);
  // Статистика триггеров
  const users = regular.filter((c) => c.userId);
  const log: Record<string, unknown>[] = [], tn: Record<string, unknown>[] = [], tr: Record<string, unknown>[] = [];
  for (const [key, n] of [["class_reminder", 260], ["visits_low", 60], ["membership_expiring", 48], ["rate_trainer", 90], ["trial_followup", 40], ["birthday", 18], ["no_visits", 30], ["installment_due", 24], ["waitlist_spot_open", 14], ["membership_activated", 45], ["booked_for_client", 110], ["class_cancelled", 9], ["trainer_substitution", 21], ["membership_ended", 33], ["visits_exhausted", 38], ["installment_overdue", 8]] as const)
    for (let i = 0; i < n; i++) {
      const c = pick(users), id = uuid(), t = past(-int(0, 29), int(540, 1300)), read = chance(0.62);
      tn.push({ ...push[0], id, title: "Уведомление", message: "", scheduled_at: t, sent_at: t, finished_at: t, status: "sent", sent_count: 1, delivered_count: 1, read_count: read ? 1 : 0, recipients_count: 1, devices_count: 1, failed_count: 0, created_at: t, trigger_key: key });
      log.push({ trigger_key: key, user_id: c.userId, ref: id, notification_id: id, created_at: t });
      tr.push({ notification_id: id, user_id: c.userId, created_at: t, read_at: read ? t : null });
    }
  put("push_notifications", tn); put("push_trigger_log", log); put("push_recipients", tr);

  // Контент приложения
  put("news", NEWS.map(([img, title, description, full], i) => ({ id: uuid(), position: i, image_url: `${img}.webp`, banner_url: `${img}.webp`, title, description, full_title: title, full_text: full, button_text: null, button_url: null, studio_ids: all, translations: {}, created_at: past(-i * 6 - 1, 700) })));
  put("services", SERVICES.map(([img, title, description, full], i) => ({ id: uuid(), position: i, image_url: `${img}.webp`, banner_url: `${img}.webp`, title, description, full_title: title, full_text: full, button_text: null, button_url: null, studio_ids: all, translations: {}, created_at: past(-60 - i, 700) })));
  put("studio_app_settings", STUDIOS.map((s) => ({ studio_id: s.id, write_url: "https://t.me/", call_url: "tel:+79070000000", cancel_booking_minutes: 120, about: "Светлая студия с небольшими группами, гамаками и реформерами.", photo_path: "about/cover.webp", translations: {} })));

  // Отзывы о тренерах
  put("trainer_reviews", w.trainers.flatMap((t, ti) => {
    const seen = new Set(attended.filter((b) => b.entry.trainer === ti && b.client.userId).map((b) => b.client));
    return shuffle([...seen]).slice(0, int(18, 34)).map((c) => ({ trainer_id: t.id, user_id: c.userId, rating: weighted([[5, 88], [4, 11], [3, 1]]), created_at: past(-int(1, 200), 900) }));
  }));
  put("client_trainer_comments", w.trainers.flatMap((t, ti) => {
    const seen = shuffle([...new Set(attended.filter((b) => b.entry.trainer === ti && b.client.userId && !b.client.vip).map((b) => b.client))]);
    return shuffle(TRAINER_REVIEWS).slice(0, 5).map((message, i) => {
      const c = seen[i], pending = ti % 4 === 0 && i === 4, d = pending ? 0 : -int(3, 90);
      return { id: uuid(), trainer_id: t.id, studio_id: STUDIOS[c.studio].id, user_id: c.userId, is_anonymous: false, author_name: c.full, author_public: `${c.first} ${c.last[0]}.`, message, status: pending ? "pending" : "approved", moderated_by: pending ? null : w.owner.userId, moderated_by_name: pending ? null : w.owner.full, moderated_at: pending ? null : past(d + 1, 700), created_at: past(d, 1000) };
    });
  }));
  put("trainer_comments", shuffle(active).slice(0, 50).concat(w.hero).map((c) => ({ id: uuid(), client_id: c.id, trainer_id: w.trainers[0].id, author_id: w.heroTrainer.userId, author_name: w.trainers[0].full, body: pick(["Отличный прогресс в наклоне. Следим за правым бедром.", "Любит спокойный темп, хорошо чувствует тело.", "Бережём поясницу: без глубоких прогибов.", "До поперечного шпагата осталось совсем чуть-чуть!"]), created_at: past(-int(1, 40), 1100) })));

  // Вес и диагностика тела
  const weights = (c: Client, from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: uuid(), user_id: c.userId, weight_kg: +(from - i * 0.55 + (rnd() - 0.5) * 0.4).toFixed(1), measured_at: past(-(n - 1 - i) * 24 - 3, 540), source: i ? "manual" : "onboarding" }));
  put("client_weights", [...weights(w.hero, 67.4, 9), ...shuffle(active.filter((c) => c.userId)).slice(0, 60).flatMap((c) => weights(c, c.weight + 2, int(2, 6)))]);
  const diag = (c: Client, d: number, k: number) => ({
    id: uuid(), client_id: c.id, entry_id: null, studio_id: STUDIOS[c.studio].id, trainer_id: w.trainers[0].id, trainer_name: w.trainers[0].full, diagnostic_date: day(d), birth_date: c.birthday, activity_level: 4 + k * 2, emotional_level: 6 + k, emotional_comment: k ? "Больше энергии, лучше сон" : "Устаёт к вечеру",
    directions: ["Pilates", "Aero stretching", "Healthy back"].slice(0, 2 + (k % 2)), no_restrictions: false, restrictions: ["Проблемы с позвоночником"], goals: ["Сесть на шпагат", "Улучшить осанку", "Подтянутая фигура"], priority_today: "Раскрыть тазобедренные суставы", measure_skipped: false,
    chest_cm: 91 - k, waist_cm: 72 - k * 2.5, hips_cm: 99 - k * 2, weight_kg: c.weight + 4 - k * 2, balance_test: k ? "Устойчиво" : "Покачивания", forward_bend: ["До пола не достаёт", "Пальцы касаются пола", "Ладони на полу"][k], forward_bend_cm: k ? null : 9, split_right_cm: 28 - k * 9, split_left_cm: 31 - k * 9, split_middle_cm: 42 - k * 10,
    photo_paths: [], stage: k + 1, rec_trainings: "Рекомендую посещать 3 тренировки в неделю. Такой регулярности достаточно, чтобы прогресс был заметен уже через несколько недель.", rec_directions: ["Aero stretching", "Classic stretching"], rec_focus: "Раскрытие тазобедренных суставов и сила кора", created_by: w.heroTrainer.userId, created_at: past(d, 1000), updated_at: past(d, 1000),
  });
  put("body_diagnostics", [diag(w.hero, -190, 0), diag(w.hero, -95, 1), diag(w.hero, -21, 2), ...shuffle(active).slice(0, 25).flatMap((c) => [diag(c, -120, 0), diag(c, -30, 1)])]);
  put("app_trainer_links", [{ client_id: w.heroTrainer.id, trainer_id: w.trainers[0].id }]);

  // Kate
  const thread = fixedId("kate-thread");
  put("assistant_threads", [{ id: thread, user_id: w.owner.userId, studio_id: STUDIOS[0].id, title: "Kate", created_at: past(-20, 700), updated_at: past(0, 700) }]);
  put("assistant_messages", KATE.map(([role, text], i) => ({ thread_id: thread, id: uuid(), role, parts: [{ type: "text", text }], tools: [], created_at: new Date(NOW - (KATE.length - i) * 95_000 - 600_000).toISOString() })));
  void month; void WORKOUTS;
}

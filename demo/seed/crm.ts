import { STUDIOS, type Client, type Put, type World } from "./clubs";
import { named, person, type Person } from "./people";
import { at, chance, fixedId, int, NOW, past, pick, shuffle, uuid, weighted } from "./util";

type Refs = { stages: { id: string; name: string; kind: string; pipeline_id: string; pipeline: string }[]; reasons: { id: string; name: string }[]; taskTypes: { id: string; name: string }[] };
const iso = (ms: number) => new Date(Math.min(ms, NOW - 60_000)).toISOString();

/** Диалоги: клиент (c) и менеджер (m). */
const TALKS: [string, string][][] = [
  [["c", "Здравствуйте! Хочу попробовать растяжку, я совсем новичок"], ["m", "Здравствуйте! Рады вам 🌸 Для новичков отлично подойдёт «Растяжка» или «Здоровая спина». Вам удобнее утром или вечером?"], ["c", "Вечером, после семи"], ["m", "Есть место завтра в 19:00, тренер Полина. Записать вас? Пробное — 990 ₽"], ["c", "Да, запишите, пожалуйста!"], ["m", "Готово ✅ Возьмите удобную одежду и носки. До встречи!"]],
  [["c", "Добрый день, сколько стоит абонемент на 12 занятий?"], ["m", "Добрый день! 13 200 ₽, действует 50 дней во всех трёх студиях. В подарок — диагностика тела"], ["c", "А можно оплатить частями?"], ["m", "На 24 тренировки — да, в три платежа. Рассказать подробнее?"], ["c", "Да, интересно"]],
  [["c", "Подскажите, у вас есть аэростретчинг?"], ["m", "Да! Каждый день, группы до 8 человек. На Арбате и в Хамовниках ближайшие места — в четверг"], ["c", "Я была после пробного в восторге 😍 Хочу абонемент"], ["m", "Как здорово! Подберём под ваш график: сколько раз в неделю планируете ходить?"], ["c", "Два раза точно"]],
  [["c", "Здравствуйте, можно прийти с подругой?"], ["m", "Конечно! По промокоду ПОДРУГА — скидка 15 % обеим"], ["c", "Супер, тогда ждите нас в субботу"]],
  [["c", "Болит спина после офиса, что посоветуете?"], ["m", "Начните со «Здоровой спины» с Дарьей: мягко и без нагрузки на поясницу. Есть ли у вас рекомендации врача?"], ["c", "Врач как раз советовал пилатес"], ["m", "Отлично, у нас есть и пилатес, и реформер в мини-группе. Хотите попробовать на этой неделе?"]],
];

export function crm(put: Put, w: World, refs: Refs) {
  const stage = (p: string, n: string) => refs.stages.find((s) => s.pipeline === p && s.name === n)!;
  const type = (n: string) => refs.taskTypes.find((t) => t.name === n)!.id;
  const S = "Продажи", K = "Клиенты клуба";
  const managers = [w.admins[0], w.admins[2], w.admins[4]];
  const accounts = [["telegram_bot", "Telegram", "nova_studio_demo_bot"], ["instagram", "Instagram", "nova.studio.demo"], ["whatsapp", "WhatsApp", "+7 943 000-00-00"]].map(([kind, name, username]) => ({ id: fixedId(`crm-${kind}`), kind, name, username, external_id: `demo-${kind}`, pipeline_id: stage(S, "В работе").pipeline_id, status: "active", studio_id: null, last_event_at: iso(NOW - 400_000), created_at: at(-200, 700) }));
  put("crm_channel_accounts", accounts);
  const links = [["Шапка профиля", "instagram", "bio", 1240], ["QR на ресепшен", "offline", "reception", 312], ["Сторис: пробное", "instagram", "trial_stories", 867]].map(([name, source, campaign, clicks], i) => ({ id: uuid(), code: `nova${i + 1}`, name, source, campaign, target_kind: "url", target: "https://example.com/trial", is_active: true, clicks, last_click_at: iso(NOW - 3_600_000 * (i + 1)), created_at: at(-120, 700) }));
  put("crm_links", links);
  const form = { id: uuid(), name: "Заявка на пробное — сайт", token: "demo-form-token-000000000000", source: "site", pipeline_id: stage(S, "Новое обращение").pipeline_id, is_active: true, leads_count: 186, last_lead_at: iso(NOW - 5_000_000), created_at: at(-200, 700) };
  put("crm_lead_forms", [form]);

  const contacts: Record<string, unknown>[] = [], deals: Record<string, unknown>[] = [], tasks: Record<string, unknown>[] = [], events: Record<string, unknown>[] = [];
  const idents: Record<string, unknown>[] = [], convs: Record<string, unknown>[] = [], msgs: Record<string, unknown>[] = [];
  const saleOf = new Map(w.sales.filter((s) => s.pack.kind === "package").reverse().map((s) => [s.client, s]));
  const byClient = new Map<Client, string>();

  const deal = (o: { p: Person; client?: Client; pipeline: string; stage: string; created: number; studio: number; budget: number | null; source: string; scenario?: string; talk?: number }) => {
    let contact = o.client && byClient.get(o.client);
    if (!contact) {
      contact = uuid();
      if (o.client) byClient.set(o.client, contact);
      contacts.push({ id: contact, name: o.p.full, phone: o.p.phone, email: o.client ? o.p.email : null, client_id: o.client?.id ?? null, created_at: iso(o.created) });
    }
    const st = stage(o.pipeline, o.stage), id = uuid(), m = managers[o.studio], closed = st.kind !== "open";
    const h = 3_600_000, order = ["Новое обращение", "В работе", "Записан на пробное", "Был на пробном", "Думает", "Успешно реализовано"];
    const reached = st.kind === "lost" ? int(1, 4) : order.indexOf(o.stage);
    const entered = Math.min(NOW - int(20, 400) * 60_000, o.created + (o.stage === "Новое обращение" ? 0 : int(20, 160) * h));
    const step = (n: number, after: number) => (o.pipeline === S && reached >= n ? iso(o.created + after * h) : null);
    const sale = o.client && st.kind === "won" ? saleOf.get(o.client) : undefined;
    const link = o.source === "instagram" && chance(0.4) ? pick(links) : null;
    deals.push({ id, title: o.pipeline === S ? pick(["Пробное занятие", "Абонемент", "Растяжка", "Аэростретчинг", "Реформер"]) + ` — ${o.p.first}` : o.p.full, pipeline_id: st.pipeline_id, stage_id: st.id, contact_id: contact, studio_id: STUDIOS[o.studio].id, responsible_id: m.userId, budget: sale?.total ?? o.budget, source: o.source,
      tags: chance(0.3) ? [pick(["вечер", "новичок", "спина", "с подругой", "реформер"])] : [], loss_reason_id: st.kind === "lost" ? pick(refs.reasons).id : null, stage_entered_at: iso(entered), closed_at: closed ? iso(entered) : null, created_at: iso(o.created), updated_at: iso(entered), sale_id: sale?.id ?? null, scenario: o.scenario ?? null, scenario_ref: o.scenario ? id : null,
      utm_source: o.source, utm_campaign: link?.campaign ?? (o.source === "yandex" ? "poisk_rastyazhka" : o.source === "vk" ? "trial_990" : null), link_id: link?.id ?? null, lead_form_id: o.source === "site" ? form.id : null,
      first_reply_at: step(1, 0.15), booked_at: step(2, 5), attended_at: step(3, 40), trial_at: step(3, 40) });
    events.push({ id: uuid(), deal_id: id, kind: "created", body: null, meta: { stage: order[0] }, created_at: iso(o.created) });
    if (chance(0.7)) events.push({ id: uuid(), deal_id: id, kind: "note", body: pick(["Удобно после 19:00, живёт рядом со студией", "Хочет начать с растяжки, раньше занималась йогой", "Сравнивает с другой студией, важна небольшая группа", "Попросила перезвонить в обед", "Пришла по рекомендации подруги"]), meta: {}, author_id: m.userId, author_name: m.full, created_at: iso(o.created + 2 * h) });
    if (!closed) {
      const due = NOW + weighted([[-int(1, 9), 1], [int(1, 9), 4], [int(12, 80), 5]]) * h;
      tasks.push({ id: uuid(), deal_id: id, title: o.pipeline === S ? pick(["Перезвонить и записать на пробное", "Узнать впечатления после занятия", "Отправить варианты абонементов", "Подтвердить запись"]) : pick(["Предложить продление", "Записать на занятие", "Напомнить о платеже"]), due_at: new Date(due).toISOString(), assignee_id: tasks.length % 5 === 0 ? w.owner.userId : m.userId, auto: false, created_at: iso(o.created + h), type_id: type(pick(["Связаться", "Звонок", "Напомнить"])) });
    }
    if (o.created < NOW - 48 * h && chance(0.6)) tasks.push({ id: uuid(), deal_id: id, title: "Связаться с клиентом", due_at: iso(o.created + 3 * h), assignee_id: m.userId, auto: true, done_at: iso(o.created + 2 * h), done_by: m.userId, created_at: iso(o.created), type_id: type("Связаться"), result: pick(["Записали на пробное", "Договорились созвониться", "Отправила расписание"]) });
    if (o.talk !== undefined) {
      const acc = accounts[o.talk % 3], ident = uuid(), conv = uuid(), base = TALKS[o.talk % TALKS.length];
      const talk = base[base.length - 1][0] === "c" && o.talk > 4 ? [...base, ["m", pick(["Отлично, записала вас! До встречи 🌸", "Прекрасно! Сейчас всё пришлю", "Супер, ждём вас!"])] as [string, string]] : base;
      const end = NOW - (4 + o.talk * 23) * 60_000;
      idents.push({ id: ident, contact_id: contact, channel: acc.kind === "telegram_bot" ? "telegram" : acc.kind, account_id: acc.kind === "instagram" ? acc.id : null, external_id: `demo-${o.talk}`, username: o.p.email.split("@")[0].replace(".", "_"), display_name: o.p.full });
      talk.forEach(([who, body], i) => {
        msgs.push({ id: uuid(), conversation_id: conv, direction: who === "c" ? "in" : "out", body, attachments: [], status: who === "c" ? "received" : "read", sent_by: who === "c" ? null : m.userId, sent_by_name: who === "c" ? null : m.full, auto: false, created_at: iso(end - (talk.length - 1 - i) * 4.5 * 60_000) });
              });
      const last = talk[talk.length - 1], waiting = last[0] === "c";
      const lastIn = [...talk.keys()].filter((i) => talk[i][0] === "c").pop()!;
      convs.push({ id: conv, contact_id: contact, account_id: acc.id, identity_id: ident, studio_id: STUDIOS[o.studio].id, external_chat_id: `demo-${o.talk}`, last_message_at: iso(end), last_message_text: last[1], last_direction: waiting ? "in" : "out", last_inbound_at: iso(end - (talk.length - 1 - lastIn) * 4.5 * 60_000), unread_count: waiting && o.talk < 7 ? 1 : 0, created_at: iso(o.created), waiting_since: waiting ? iso(end) : null });
    }
    return id;
  };

  const src = () => weighted([["instagram", 34], ["vk", 20], ["yandex", 18], ["site", 14], ["telegram", 8], ["referral", 6]]);
  let talk = 0;
  const open: [string, number][] = [["Новое обращение", 6], ["В работе", 9], ["Записан на пробное", 8], ["Был на пробном", 6], ["Думает", 7]];
  open.forEach(([name, n], si) => { for (let i = 0; i < n; i++) deal({ p: person(), pipeline: S, stage: name, created: NOW - (si * 26 + i * 9 + 1) * 3_600_000, studio: i % 3, budget: pick([990, 5600, 9900, 13200, 23900]), source: src(), talk: i < 4 ? talk++ : undefined }); });
  // Закрытые — по настоящим клиентам базы: воронка по месяцам сходится с продажами
  for (const c of w.clients) if (!c.vip && c.reg > -190 && c.reg < -3) {
    const won = c.bought > 0;
    if (chance(0.45)) deal({ p: c, client: c, pipeline: S, stage: won ? "Успешно реализовано" : "Закрыто и не реализовано", created: Date.parse(at(c.reg, 700)) - int(4, 60) * 3_600_000, studio: c.studio, budget: 9900, source: src() });
    if (chance(0.4)) deal({ p: person(), pipeline: S, stage: "Закрыто и не реализовано", created: Date.parse(at(c.reg, int(500, 1200))), studio: c.studio, budget: 9900, source: src() });
  }
  const active = shuffle(w.clients.filter((c) => c.live && !c.vip && c.live.pack.kind === "package"));
  const lapsed = shuffle(w.clients.filter((c) => !c.live && c.bought > 0 && !c.vip && c.lastVisit));
  const scen: [string, string, Client[], number][] = [["Заканчивается абонемент", "expiring", active, 7], ["После пробного", "trial_no_purchase", w.clients.filter((c) => c.reg > -20 && !c.live), 5], ["Давно не был", "inactive", active, 5], ["Вернуть в клуб", "lapsed", lapsed, 6], ["Долг по оплате", "overdue_payment", active, 4], ["Договорились", "expiring", active, 4]];
  let off = 0;
  for (const [name, key, list, n] of scen) list.slice(off, (off += n)).forEach((c, i) => deal({ p: c, client: c, pipeline: K, stage: name, created: NOW - (i * 11 + 3) * 3_600_000, studio: c.studio, budget: pick([13200, 9900, 23900]), source: "scenario", scenario: key }));
  active.slice(40, 75).forEach((c) => deal({ p: c, client: c, pipeline: K, stage: "Успешно реализовано", created: NOW - int(48, 1400) * 3_600_000, studio: c.studio, budget: 13200, source: "scenario", scenario: "expiring" }));

  put("crm_contacts", contacts); put("crm_deals", deals); put("crm_tasks", tasks); put("crm_deal_events", events.map((e) => ({ author_id: null, author_name: null, ...e })).map(({ id, deal_id, kind, body, meta, author_id, author_name, created_at }: any) => ({ id, deal_id, kind, body, meta, author_id, author_name, created_at })));
  put("crm_contact_identities", idents); put("crm_conversations", convs); put("crm_messages", msgs);
  put("crm_reply_templates", [["Приветствие", "Здравствуйте! Спасибо, что написали в Nova Studio 🌸 Чем можем помочь?"], ["Пробное", "Пробное занятие — 990 ₽. Подберём удобное время: вам лучше утром или вечером?"], ["Что взять с собой", "Возьмите удобную одежду и носки. Вода и полотенца есть в студии."]].map(([title, body], i) => ({ id: uuid(), title, body, sort_order: i })));
  put("crm_ad_spend", Array.from({ length: 8 }, (_, i) => i).flatMap((i) => {
    const d = new Date(NOW); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i);
    return [["instagram", 42000], ["vk", 31000], ["yandex", 38000]].map(([source, amount]) => ({ id: uuid(), month: d.toISOString().slice(0, 10), source, campaign: null, studio_id: null, amount: Number(amount) + int(-6, 6) * 1000 }));
  }));
  put("crm_distribution_studios", STUDIOS.map((s, i) => ({ studio_id: s.id, user_ids: [managers[i].userId], sort_order: i, user_cursor: 0 })));
  void named; void past;
}

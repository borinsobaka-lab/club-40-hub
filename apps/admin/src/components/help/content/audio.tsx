/* eslint-disable react-refresh/only-export-components -- темы справки: данные и их тексты рядом */
import { Block, Facts, Faq, Steps, Tip } from "@/components/help/parts";
import type { HelpTopic } from "@/components/help/types";
import { GraphUp, HandShake, Microphone, Settings } from "@/components/nav-icons";
import type { AdminAccess } from "@/lib/admin-access";
import { canOpenPath } from "@/lib/nav-sections";

const opens = (path: string) => (access: AdminAccess) => canOpenPath(access, null, path);

function Start() {
  return (
    <>
      <Block title="Как это работает">
        <Steps
          items={[
            "На ресепшене идёт запись смены.",
            "ИИ расшифровывает её, делит на разговоры и ставит оценки по скрипту.",
            "Руководитель слушает важное и обсуждает с сотрудником.",
          ]}
        />
      </Block>
      <Facts
        items={[
          ["Конверсия", "Доля разговоров, после которых купили"],
          ["Продажа", "Абонемент, продление или персональные. Запись на занятие — консультация"],
          ["Метрики", "Средние оценки за период. Видно, на чём теряем клиентов"],
        ]}
      />
      <Tip>С «Абонементами» разговоры не сверяются: продажи здесь — по словам в записи.</Tip>
    </>
  );
}

function Shifts() {
  return (
    <>
      <Block title="Разобрать смену">
        <Steps
          items={[
            "Найдите смену и нажмите «Разобрать». Разбор платный, поэтому сам не запускается.",
            "Откройте готовый разбор: разговоры, оценки и расшифровка.",
            "Нажмите на реплику — запись заиграет с этого места.",
            "Обсудили с сотрудником — отметьте «Разобрано» и оставьте комментарий.",
          ]}
        />
      </Block>
      <Faq
        items={[
          [
            "Оценка кажется неверной",
            "Отметьте, что не согласны, и напишите почему. Эти отметки собраны в «Метриках» — по ним правят скрипт.",
          ],
          ["Не слышно запись", "Звук хранится 60 дней. Расшифровка и оценки остаются."],
          [
            "У разговора нет оценки",
            "Под ним написана причина: например, разговор слишком короткий или не о продаже.",
          ],
        ]}
      />
    </>
  );
}

function Agreements() {
  return (
    <Facts
      items={[
        ["Договорённость", "Что сотрудник пообещал делать. Записывается в разборе смены"],
        ["Проверка", "Послушайте следующие смены и отметьте итог: выполнил или нет"],
      ]}
    />
  );
}

function Setup() {
  return (
    <>
      <Facts
        items={[
          ["Скрипт для ИИ", "Прайс, сценарии и правила. Пустой сценарий не оценивается"],
          ["Метрики", "Оценки из скрипта и ваши дополнительные проверки"],
          ["Приложение", "Программа для компьютера ресепшена и её ключ"],
          ["Настройки", "Какие клубы записываем и кто видит только свои смены"],
        ]}
      />
      <Tip>
        Изменили скрипт — прежние смены сами не пересчитаются. Нужную запустите «Пересчитать».
      </Tip>
    </>
  );
}

export const topics: HelpTopic[] = [
  {
    id: "start",
    title: "Как устроено",
    lead: "Разговоры на ресепшене и что по ним видно.",
    icon: GraphUp,
    pages: ["/audio"],
    Body: Start,
  },
  {
    id: "shifts",
    title: "Смены",
    lead: "Разобрать запись и обсудить её с сотрудником.",
    icon: Microphone,
    pages: ["/audio/shifts"],
    Body: Shifts,
  },
  {
    id: "agreements",
    title: "Договорённости",
    lead: "Что решили после разбора.",
    icon: HandShake,
    pages: ["/audio/agreements"],
    Body: Agreements,
  },
  {
    id: "setup",
    title: "Скрипт и настройки",
    lead: "По каким правилам ИИ ставит оценки.",
    icon: Settings,
    pages: ["/audio/script", "/audio/metrics", "/audio/app", "/audio/settings"],
    visible: (access) =>
      ["/audio/script", "/audio/metrics", "/audio/app", "/audio/settings"].some((p) =>
        opens(p)(access),
      ),
    Body: Setup,
  },
];

/* eslint-disable react-refresh/only-export-components -- темы справки: данные и их тексты рядом */
import { Block, Facts, Faq, Steps, Tip } from "@/components/help/parts";
import type { HelpTopic } from "@/components/help/types";
import {
  Book,
  ClipboardCheck,
  DownloadMinimalistic,
  ShieldUser,
  Structure,
  UsersGroupRounded,
  Widget3,
} from "@/components/nav-icons";
import type { AdminAccess } from "@/lib/admin-access";
import { canOpenPath } from "@/lib/nav-sections";

const opens = (path: string) => (access: AdminAccess) => canOpenPath(access, null, path);

function Users() {
  return (
    <>
      <Block title="Дать доступ сотруднику">
        <Steps
          items={[
            <>
              Нажмите <b>«Добавить»</b>: имя, почта, должность.
            </>,
            "Назначьте роль и клубы, в которых она действует. Можно до определённой даты.",
            "Сотрудник входит на портал по почте: приходит код из письма, пароля нет.",
            "Своё фото он ставит сам: нажать на аватарку в меню — «Мой аккаунт».",
          ]}
        />
      </Block>
      <Block title="Сотрудник ушёл">
        <Facts
          items={[
            ["Заблокировать", "Вход закрыт сразу, данные и роли остаются — можно вернуть"],
            [
              "Убрать из портала",
              "Доступ удаляется. Если он ещё и клиент клуба, карточка останется",
            ],
          ]}
        />
      </Block>
      <Tip>
        Здесь только доступ к порталу. Зарплата, график и фото тренера — в «Клуб» → «Сотрудники».
      </Tip>
      <Faq
        items={[
          [
            "Почему человек видит лишнее или не видит нужного?",
            "Откройте его карточку: там все роли и откуда они взялись — выданы лично, по должности или по подразделению.",
          ],
        ]}
      />
    </>
  );
}

function Roles() {
  return (
    <>
      <Block title="Что такое роль">
        <p className="text-sm leading-relaxed">
          Набор прав с названием: что человек видит и что может менять. Измените роль — изменится
          доступ у всех, кому она выдана.
        </p>
      </Block>
      <Facts
        items={[
          ["Новая похожая роль", "Откройте готовую и нажмите «Копия»"],
          ["Несколько ролей", "Права складываются"],
          ["Журнал", "Кто, кому и что открыл или закрыл"],
        ]}
      />
      <Tip>Выдать можно только те права, которые есть у вас, и только в своих клубах.</Tip>
    </>
  );
}

function StructureTopic() {
  return (
    <>
      <Facts
        items={[
          ["Подразделения", "Кто в каком отделе и кто руководитель"],
          ["Должности", "Роль можно выдать должности: новый человек сразу получит доступ"],
          ["Бренды", "Группа клубов. Роль можно выдать сразу на весь бренд"],
        ]}
      />
      <Tip>Перевели человека в другой отдел — роли прежнего отдела у него пропадут сами.</Tip>
    </>
  );
}

function Studios() {
  return (
    <>
      <Block title="Новый клуб">
        <Steps
          items={[
            <>
              Нажмите <b>«Добавить клуб»</b>: название, адрес, логотип и цвет.
            </>,
            "Пока клуб не открылся, включите «Закрытая запись»: расписание видно, записаться нельзя.",
          ]}
        />
      </Block>
      <Tip>Удаление клуба стирает его расписание и продажи. Вернуть их нельзя.</Tip>
    </>
  );
}

function WorkdaySetup() {
  return (
    <>
      <Block title="Настроить порядок смены">
        <Steps
          items={[
            "Выберите клуб и добавьте блоки и пункты: что сделать, со скольки и до скольки.",
            "Нужен ответ, а не просто отметка, — включите «Требуется результат».",
            "Проверьте список и включите «Открыт сотрудникам клуба».",
          ]}
        />
      </Block>
      <Facts
        items={[
          ["Теги", "Группы дел: «Уборка», «Продажи». По ним считается отчёт"],
          ["Правка пунктов", "Прошлые дни не меняются — в отчёте остаётся то, что было"],
          ["Кто справляется", "«Дашборд» → «Руководителю», блок «Администраторы»"],
        ]}
      />
    </>
  );
}

function Export() {
  return (
    <Facts
      items={[
        ["Что скачать", "Абонементы, списки для рассылки и прозвона — файлом Excel"],
        ["Язык", "На каком языке клиент пользуется приложением. Удобно для звонков"],
        ["Осторожно", "В файлах телефоны и почты клиентов. Не пересылайте их посторонним"],
      ]}
    />
  );
}

function KbBases() {
  return (
    <Facts
      items={[
        ["База", "Отдельный набор инструкций со своей иконкой и цветом"],
        ["Кто видит", "Доступ к базе выдаётся в роли: читать или править"],
        ["Порядок", "Как стоят базы здесь, так и в разделе «База знаний»"],
      ]}
    />
  );
}

export const topics: HelpTopic[] = [
  {
    id: "users",
    title: "Пользователи",
    lead: "Кто заходит на портал и что ему открыто.",
    icon: UsersGroupRounded,
    pages: ["/access"],
    visible: opens("/access"),
    Body: Users,
  },
  {
    id: "roles",
    title: "Роли",
    lead: "Наборы прав для сотрудников.",
    icon: ShieldUser,
    pages: ["/access/roles", "/access/log"],
    visible: opens("/access/roles"),
    Body: Roles,
  },
  {
    id: "structure",
    title: "Оргструктура",
    lead: "Подразделения, должности и бренды.",
    icon: Structure,
    pages: ["/access/structure"],
    visible: opens("/access/structure"),
    Body: StructureTopic,
  },
  {
    id: "studios",
    title: "Клубы",
    lead: "Открыть новый клуб и настроить его вид.",
    icon: Widget3,
    pages: ["/studios"],
    visible: opens("/studios"),
    Body: Studios,
  },
  {
    id: "workday",
    title: "Рабочий день",
    lead: "Список дел для администраторов.",
    icon: ClipboardCheck,
    pages: ["/workday-settings"],
    visible: opens("/workday-settings"),
    Body: WorkdaySetup,
  },
  {
    id: "export",
    title: "Экспорт",
    lead: "Списки клиентов в Excel.",
    icon: DownloadMinimalistic,
    pages: ["/export"],
    visible: opens("/export"),
    Body: Export,
  },
  {
    id: "kb-bases",
    title: "Базы знаний",
    lead: "Какие базы есть и кому они открыты.",
    icon: Book,
    pages: ["/kb-bases"],
    visible: opens("/kb-bases"),
    Body: KbBases,
  },
];

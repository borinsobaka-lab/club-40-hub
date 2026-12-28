/* eslint-disable react-refresh/only-export-components -- темы справки: данные и их тексты рядом */
import { Block, Facts, Faq, Steps, Tip } from "@/components/help/parts";
import type { HelpTopic } from "@/components/help/types";
import {
  CalendarMinimalistic,
  Card,
  ClipboardList,
  Settings,
  WalletMoney,
} from "@/components/nav-icons";
import type { AdminAccess } from "@/lib/admin-access";
import { canOpenPath } from "@/lib/nav-sections";

const opens = (path: string) => (access: AdminAccess) => canOpenPath(access, null, path);

function Bookings() {
  return (
    <>
      <Block title="Записать клиента">
        <Steps
          items={[
            <>
              Нажмите <b>«Записать»</b>, выберите клиента, услугу, массажиста и время.
            </>,
            "Укажите оплату: платит сам, по абонементу, подарочный или пробный.",
            "Клиенту и массажисту уйдут письма, а в приложение — уведомления, если они включены.",
          ]}
        />
        <p className="text-sm leading-relaxed">
          Клиенты записываются и сами — на сайте и в приложении. Эти записи тоже здесь.
        </p>
      </Block>
      <Block title="После сеанса">
        <Steps
          items={[
            <>
              Откройте вкладку <b>«Ждут отметки»</b> и нажмите <b>«Отметить»</b>.
            </>,
            "«Сеанс состоялся» — впишите, сколько заплатили и как. Не пришёл — «Клиент не пришёл».",
          ]}
        />
      </Block>
      <Tip>
        Без отметки сеанса нет ни в доходе, ни в выплате массажисту. Отмечайте в тот же день.
      </Tip>
      <Faq
        items={[
          [
            "Клиент хочет другое время",
            "Откройте запись и нажмите «Перенести». Прежнее время сразу освободится.",
          ],
          ["Отменили подарочный массаж", "Он сам вернётся на абонемент клиента."],
        ]}
      />
    </>
  );
}

function Schedule() {
  return (
    <>
      <Block title="Часы работы">
        <Steps
          items={[
            "Нажмите на день массажиста и укажите, со скольки и до скольки он работает и когда перерыв.",
            <>
              Неделя готова — <b>«Скопировать на следующую»</b>.
            </>,
          ]}
        />
      </Block>
      <Tip>
        Записаться можно только в рабочие часы. Нет часов — на сайте и в приложении этого дня не
        будет.
      </Tip>
    </>
  );
}

function Memberships() {
  return (
    <>
      <Block title="Два вида">
        <Facts
          items={[
            ["На массаж", "Пакет сеансов. Продаётся здесь — «Продать абонемент»"],
            [
              "Подарочные от клуба",
              "Массажи в подарок к абонементу клуба. Появляются сами при его продаже",
            ],
          ]}
        />
      </Block>
      <Block title="Клиенты">
        <p className="text-sm leading-relaxed">
          В «Клиентах» — все, кто был на массаже. Фильтр <b>«Давно не были»</b> покажет, кого
          позвать: кнопка <b>«Пригласить»</b> отправит письмо с приглашением записаться.
        </p>
      </Block>
    </>
  );
}

function Finance() {
  return (
    <>
      <Block title="Из чего складывается прибыль">
        <Facts
          items={[
            ["Доход", "Деньги за состоявшиеся сеансы и проданные абонементы на массаж"],
            ["Массажистам", "Ставка за каждый состоявшийся сеанс, в том числе подарочный"],
            ["Прибыль", "Доход минус оплата массажистам"],
          ]}
        />
      </Block>
      <Block title="Выплатить">
        <p className="text-sm leading-relaxed">
          Перевели деньги массажисту — нажмите <b>«Выплатить»</b>, сеансы отметятся оплаченными.
        </p>
      </Block>
      <Tip>
        Если портал пишет о неотмеченных сеансах, сначала отметьте их: иначе цифры занижены.
      </Tip>
    </>
  );
}

function Setup() {
  return (
    <>
      <Facts
        items={[
          [
            "Массажисты",
            "Фото, услуги, ставка. «Принимает клиентов» выключено — в приложении его нет",
          ],
          ["Сотрудник клуба", "Свяжите с карточкой сотрудника — тогда отзывы попадут в приложение"],
          ["Услуги", "Название, длительность и цена"],
          ["Отзывы", "Клиент получает письмо после сеанса, отзыв появляется здесь"],
          ["Настройки", "Вид сайта записи, за сколько закрывать запись, кому идут письма"],
        ]}
      />
      <Tip>
        Ключ сайта в «Настройках» не меняйте без нужды: новый сразу отключит прежний, и сайт записи
        перестанет работать.
      </Tip>
    </>
  );
}

export const topics: HelpTopic[] = [
  {
    id: "bookings",
    title: "Записи",
    lead: "Записать, перенести и отметить сеанс.",
    icon: ClipboardList,
    pages: ["/massage"],
    Body: Bookings,
  },
  {
    id: "schedule",
    title: "Расписание",
    lead: "Когда работают массажисты.",
    icon: CalendarMinimalistic,
    pages: ["/massage/schedule"],
    Body: Schedule,
  },
  {
    id: "memberships",
    title: "Клиенты и абонементы",
    lead: "Пакеты сеансов и подарочные массажи.",
    icon: Card,
    pages: ["/massage/clients", "/massage/memberships"],
    visible: opens("/massage/clients"),
    Body: Memberships,
  },
  {
    id: "finance",
    title: "Финансы",
    lead: "Доход, выплаты и прибыль.",
    icon: WalletMoney,
    pages: ["/massage/finance"],
    visible: opens("/massage/finance"),
    Body: Finance,
  },
  {
    id: "setup",
    title: "Массажисты и настройки",
    lead: "Кто принимает, что предлагаем и как выглядит запись.",
    icon: Settings,
    pages: ["/massage/specialists", "/massage/services", "/massage/reviews", "/massage/settings"],
    visible: opens("/massage/settings"),
    Body: Setup,
  },
];

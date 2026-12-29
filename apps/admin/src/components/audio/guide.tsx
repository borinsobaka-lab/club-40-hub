/**
 * «О приложении» — инструкция администратору: как пользоваться приложением
 * записи на компьютере ресепшена (решение владельца 2026-12-29). Снимки окна и
 * места кнопок делает `apps/recorder/scripts/shots.mjs` из самого приложения;
 * тексты повторяют его кнопки — поменялись там, поправить здесь.
 */
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";

import done from "@/assets/audio-app/done.webp";
import finish from "@/assets/audio-app/finish.webp";
import marks from "@/assets/audio-app/marks.json";
import paused from "@/assets/audio-app/paused.webp";
import quit from "@/assets/audio-app/quit.webp";
import recording from "@/assets/audio-app/recording.webp";
import settings from "@/assets/audio-app/settings.webp";
import silence from "@/assets/audio-app/silence.webp";
import start from "@/assets/audio-app/start.webp";
import update from "@/assets/audio-app/update.webp";
import { AudioCard } from "@/components/audio/parts";
import { Facts, Faq, Steps } from "@/components/help/parts";
import { InfoNote } from "@/components/ui/form-field";

const IMAGES = { start, recording, paused, finish, done, quit, silence, update, settings };

/** Снимок окна; номера на нём — номера шагов рядом (`from` — с какого). */
function Shot({
  name,
  alt,
  caption,
  from = 1,
  plain,
}: {
  name: keyof typeof IMAGES;
  alt: string;
  caption?: string;
  from?: number;
  /** Только рамка, без номера: шагов рядом нет. */
  plain?: boolean;
}) {
  return (
    <figure className="w-full max-w-72 shrink-0 space-y-2">
      <div className="relative">
        <img
          src={IMAGES[name]}
          alt={alt}
          width={880}
          height={1480}
          loading="lazy"
          className="h-auto w-full rounded-xl border"
        />
        {marks[name].map((m, i) => (
          <span
            key={i}
            aria-hidden
            className="absolute rounded-lg ring-2 ring-blue-600"
            style={{ left: `${m.x}%`, top: `${m.y}%`, width: `${m.w}%`, height: `${m.h}%` }}
          >
            {!plain && (
              <span className="absolute -top-2.5 -left-2.5 flex size-5 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
                {from + i}
              </span>
            )}
          </span>
        ))}
      </div>
      {caption && <figcaption className="text-xs text-muted-foreground">{caption}</figcaption>}
    </figure>
  );
}

function Section({
  title,
  shots,
  children,
}: {
  title: string;
  shots?: ReactNode;
  children: ReactNode;
}) {
  return (
    <AudioCard title={title}>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="min-w-0 flex-1 space-y-4">{children}</div>
        {shots}
      </div>
    </AudioCard>
  );
}

export function RecorderGuide() {
  return (
    <div className="max-w-4xl space-y-4">
      <InfoNote>
        Приложение «Audio Recorder» стоит на компьютере ресепшена и записывает разговоры за смену.
        Утром нажмите «Начать рабочий день», на обед — «Пауза», вечером — «Завершить день». Запись
        сама уходит на портал.
      </InfoNote>

      <Section
        title="Начало смены"
        shots={<Shot name="start" alt="Главный экран приложения перед началом смены" />}
      >
        <p className="text-sm leading-relaxed">
          Приложение открывается само, когда включают компьютер. Если окна нет, откройте «Audio
          Recorder» в папке «Программы».
        </p>
        <Steps
          items={[
            "Проверьте, что вверху название вашего клуба.",
            "В строке «Кто работает сегодня» выберите себя. Приложение помнит того, кто был в прошлый раз, поэтому проверяйте каждое утро.",
            "Скажите что-нибудь вслух. Волна должна двигаться, а у микрофона появится «Слышно».",
            "Нажмите «Начать рабочий день».",
          ]}
        />
      </Section>

      <Section
        title="Во время смены"
        shots={
          <Shot name="recording" alt="Идёт запись: таймер, кнопки «Пауза» и «Завершить день»" />
        }
      >
        <p className="text-sm leading-relaxed">
          На экране красная надпись «Идёт запись» и таймер. Больше ничего нажимать не нужно,
          работайте как обычно.
        </p>
        <Facts
          items={[
            ["1. Пауза", "Обед или перерыв"],
            ["2. Завершить день", "Конец вашей смены"],
            ["Мешает окно", "Сверните его жёлтой кнопкой слева вверху. Запись продолжится"],
            [
              "Пропал интернет",
              "Запись продолжается и хранится на компьютере. Отправится сама, когда связь вернётся",
            ],
            ["Компьютер", "Не выключайте и не перезагружайте его до конца смены"],
          ]}
        />
      </Section>

      <Section
        title="Обед и перерыв"
        shots={<Shot name="paused" alt="Запись на паузе, кнопка «Продолжить»" from={2} />}
      >
        <Steps
          items={[
            "Уходите — нажмите «Пауза». Появится жёлтая надпись «Пауза», разговоры не записываются.",
            "Вернулись — нажмите «Продолжить». Снова появится красная надпись «Идёт запись».",
          ]}
        />
        <InfoNote variant="warning">
          Сама запись после паузы не включится. Забудете нажать «Продолжить» — разговоры до конца
          дня не запишутся.
        </InfoNote>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Таймер на паузе не останавливается, это нормально: он показывает время с начала смены.
          «Завершить день» на обед не нажимайте.
        </p>
      </Section>

      <Section title="Конец смены">
        <Steps
          items={[
            "Нажмите «Завершить день».",
            "В вопросе нажмите красную кнопку «Завершить и отправить».",
            "Дождитесь надписи «День завершён». Обычно это недолго, при слабом интернете — несколько минут.",
            "Теперь компьютер можно выключать.",
          ]}
        />
        <div className="flex flex-wrap gap-6">
          <Shot
            name="finish"
            alt="Вопрос «Завершить рабочий день?»"
            caption="Шаг 2. Подтвердите завершение"
            from={2}
          />
          <Shot
            name="done"
            alt="Экран «День завершён»"
            caption="Шаг 3. Готово, вся запись на портале"
          />
        </div>
        <InfoNote>
          Появилась кнопка «Отправить ещё раз» — запись цела, но не вся ушла. Проверьте интернет и
          нажмите её. Не получилось — оставьте компьютер включённым, а приложение открытым.
        </InfoNote>
        <p className="text-sm leading-relaxed">
          <b className="font-semibold">Если вас сменяет другой администратор.</b> Сначала завершите
          свою смену. Потом сменщик выбирает себя в списке и нажимает «Начать рабочий день». Иначе
          его разговоры запишутся на вас.
        </p>
      </Section>

      <Section
        title="Если приложение вас не слышит"
        shots={<Shot name="silence" alt="Сообщение «Микрофон не даёт сигнала»" />}
      >
        <p className="text-sm leading-relaxed">
          Волна не двигается, на экране «Микрофон не даёт сигнала». Запись в это время пустая,
          поэтому разберитесь сразу.
        </p>
        <Steps
          items={[
            "Проверьте кабель микрофона и кнопку на нём.",
            "Нажмите «Выбрать микрофон» и во вкладке «Вход» выберите микрофон стойки.",
            "Нажмите «Открыть доступ» и включите Audio Recorder в списке.",
            "Нажмите «Перезапустить». Во время записи этой кнопки нет: сначала завершите смену, потом начните снова.",
            "Не помогло — нажмите «Скопировать» и отправьте текст руководителю.",
          ]}
        />
      </Section>

      <Section
        title="Обновление"
        shots={<Shot name="update" alt="Сообщение о новой версии с кнопкой обновления" />}
      >
        <Steps
          items={[
            "Увидели «Вышла новая версия» — нажмите «Обновить и перезапустить». Во время смены кнопка не работает, обновитесь до начала или после завершения.",
            "Приложение откроется заново. Скажите что-нибудь и посмотрите на волну.",
            "Если компьютер спросит про микрофон, нажмите «Разрешить».",
          ]}
        />
      </Section>

      <Section
        title="Не закрывайте приложение"
        shots={<Shot name="quit" plain alt="Вопрос «Закрыть приложение?»" />}
      >
        <p className="text-sm leading-relaxed">
          Пока приложение закрыто, разговоры не записываются. Если случайно нажали на крестик,
          выберите «Не закрывать».
        </p>
        <p className="text-sm leading-relaxed">
          Всё-таки закрылось или компьютер перезагрузился? Откройте приложение, выберите себя и
          снова нажмите «Начать рабочий день». В тот же день продолжится та же смена: таймер пойдёт
          с нуля, но записанное раньше не пропадёт.
        </p>
      </Section>

      <Section title="Настройки" shots={<Shot name="settings" alt="Экран настроек приложения" />}>
        <p className="text-sm leading-relaxed">
          Открываются значком справа вверху. Клуб уже выбран при установке, менять его не нужно.
        </p>
        <Facts
          items={[
            ["1. Выбрать микрофон", "Если подключили другой микрофон"],
            [
              "2. Проверить обновления",
              "Если не хотите ждать: приложение проверяет само раз в час",
            ],
            ["Запускать вместе с компьютером", "Оставьте включённым"],
            ["Для настройщика", "Не трогайте: от этих полей зависит связь с порталом"],
          ]}
        />
      </Section>

      <section className="rounded-lg border bg-background p-4">
        <Faq
          items={[
            [
              "Где увидеть свою смену?",
              <>
                В разделе{" "}
                <Link to="/audio/shifts" className="underline">
                  «Смены»
                </Link>
                . После завершения у неё будет статус «Ждёт разбора»: разбор запускает руководитель.
              </>,
            ],
            [
              "Меня нет в списке сотрудников",
              "Попросите руководителя добавить вас на портале в «Сотрудники» администратором.",
            ],
            [
              "Написано «Нет связи», смена не начинается",
              "Начать смену можно только с интернетом. Проверьте его: приложение подключится само.",
            ],
            [
              "Написано «Прошлые смены ещё отправляются»",
              "Вчерашняя запись ушла не вся. Приложение досылает её само, пока не идёт новая смена. Не закрывайте его и не выключайте компьютер.",
            ],
            [
              "Забыли завершить смену вечером",
              "Если приложение ещё пишет, нажмите «Завершить день» утром и начните новую смену. Если компьютер выключали, приложение отправит вчерашнюю запись само.",
            ],
            [
              "Появилась ошибка",
              "Прочитайте, что она советует. Не помогло — нажмите «Скопировать» и отправьте текст руководителю.",
            ],
          ]}
        />
      </section>
    </div>
  );
}

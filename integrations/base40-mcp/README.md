# MCP-сервер Base40 для Claude

Данные клубов для Claude как **custom connector**, только чтение, без
персональных данных клиентов. Адрес — **https://mcp.base40.fit/mcp**.
Подключить может только **суперадминистратор** портала (право
`portal.admin`). Решение владельца 2026-12-10.

С админкой не связан: свой ресурс Coolify, своя роль в базе. Edge Functions
Supabase не используются (у нас они выключены) — это отдельный сервис на Bun,
как `integrations/crm-telegram`.

## Устройство

- **Транспорт** — MCP Streamable HTTP без сессий: `POST /mcp`, JSON-RPC,
  ответ — JSON. `GET /mcp` — 405 (потока событий нет).
- **OAuth 2.1** — сервер сам себе сервер авторизации:
  `/.well-known/oauth-protected-resource[/mcp]` (RFC 9728),
  `/.well-known/oauth-authorization-server` (RFC 8414), `/register`
  (динамическая регистрация клиента, RFC 7591), `/authorize` (код с PKCE
  S256), `/token` (код и обновление токена с ротацией), `/revoke`. Токены
  — случайные строки, в хранилище — только SHA-256; доступ — 1 час,
  обновление — 30 дней. Код возврата — только на `claude.ai` / `claude.com`
  (`OAUTH_REDIRECT_HOSTS`).
- **Вход** — тем же 6-значным кодом из письма, что в админке: страница
  `/authorize` спрашивает почту, GoTrue (`api.base40.fit`) создаёт код,
  письмо шлёт хук админки (`redirect_to` — адрес админки, поэтому письмо —
  «вход в админ-панель»; в админке ничего не менялось). Код уходит, только
  если почта — суперадминистратора (`mcp.superadmins`, сверка по SHA-256
  почты), ответ одинаковый для любой почты. После проверки кода сессия
  GoTrue закрывается — серверу нужен только id. Право проверяется и при
  каждом запросе (раз в минуту): сняли `portal.admin` — токены удаляются.
- **База** — роль **`mcp_reader`** (миграция
  `db/migrations/2026-12-10_zz_mcp_readonly.sql`): видна только схема `mcp`
  (представления и функции отчётов), транзакции — только чтение, запрос —
  до 20 с, до 10 соединений. service_role и владелец базы не используются.
  В представлениях нет имён, фамилий, почты, телефонов, дат рождения,
  заметок и комментариев клиентов: клиент — только `client_id`.
- **Обратная связь** — тексты отдаёт функция `mcp.feedback_items`: имена,
  известные базе (клиенты, сотрудники, профили; и в падеже — «Анне»,
  «Ивану»), и контакты (почта, телефоны, ссылки, ники, «меня зовут …»)
  вырезаны внутри базы; сервер проходит текст ещё раз шаблонами
  (`src/scrub.ts`). Имя, которого нет в базе, словарь не знает — такое может
  остаться.
- **Журнал** — каждый вызов инструмента: строка JSON в логе контейнера
  (`event: tool_call` — инструмент, кто, клиент OAuth, параметры, успех,
  время) и таблица `tool_calls` в `/data/mcp.sqlite` (хранится год).
- **Хранилище** — SQLite на томе `/data`: клиенты OAuth, незавершённые
  входы, коды, токены, журнал. В базу Base40 сервер не пишет ничего.

## Инструменты

У всех — `studio_ids` (пусто — все клубы) и `date_from` / `date_to`
(YYYY-MM-DD по Тбилиси, включительно; по умолчанию — последние 30 дней,
не длиннее 2 лет). Суммы — в лари.

| Инструмент | Что отдаёт |
| --- | --- |
| `membership_sales` | «Абонементы»: `view=summary` — продано (число, выручка, скидки, оплачено, долг, возвраты; по абонементам, типу, каналу, оплате, клубам), поступившие платежи по способам, долг; `sales` / `payments` / `debts` — строками |
| `schedule` | Занятия: вместимость, записано / пришли / не пришли / отменили / лист ожидания, заполняемость; итоги и по клубам |
| `bookings` | Записи: по статусам, кто записал, отмены (кем, за сколько), пропуски, пробные, по дням недели, тренировкам, клубам; `view=rows` — строками |
| `clients_stats` | Только агрегаты: новые клиенты, статусы ЧК / БЧК / ПЧК сейчас и по клубам, статусы на начало и конец периода и смены, члены клуба в приложении, возраст, пол |
| `cash` | Касса (наличные): поступления и выдачи по клубам и категориям, баланс на конец периода и сейчас |
| `feedback` | Обращения, NPS, комментарии о тренерах, оценки тренеров — итоги и обезличенные тексты |
| `catalog` | Клубы (id для фильтров), тренировки, типы абонементов, сотрудники справочника |
| `analytics` | Блоки дашборда «Продажи», «Клиенты», «Занятия», «Маркетинг» (функции `mcp.analytics_*`, расчёты повторяют `apps/admin/src/lib/dashboard-*.ts`); `compare_previous` — и прошлый период |

Расчёты дашборда продублированы в SQL: поменяли показатель в админке —
поправить `mcp.analytics_*` новой миграцией.

## Переменные окружения

| Переменная | Значение |
| --- | --- |
| `MCP_DATABASE_URL` | `postgres://mcp_reader:<пароль>@<контейнер базы Supabase>:5432/postgres` — runtime, не build |
| `SUPABASE_ANON_KEY` | публичный ключ Supabase (anon, `eyJ…`) — тот же, что `VITE_SUPABASE_PUBLISHABLE_KEY` приложений |
| `PUBLIC_URL` | по умолчанию `https://mcp.base40.fit` |
| `SUPABASE_URL` | по умолчанию `https://api.base40.fit` |
| `ADMIN_URL` | по умолчанию `https://admin.base40.fit` (по нему хук шлёт письмо админки) |
| `DATA_DIR` | `/data` (том) |
| `OAUTH_REDIRECT_HOSTS` | по умолчанию `claude.ai,claude.com` |
| `OAUTH_ALLOW_LOCALHOST`, `DEV_LOGIN` | только для проверки на своём компьютере, в Coolify **не задавать** |

Установка в Coolify и DNS — AGENT_TASKS.md, Задача 19.

## Проверка на своём компьютере

Нужны Bun и Postgres 16.

```bash
# 1. Тестовая база с полной схемой (пересоздаётся целиком — не боевая!)
bash db/test/build-schema.sh postgres://postgres:postgres@localhost:5432/base40_test

# 2. Пароль mcp_reader, суперадминистратор owner@example.com и демо-данные
psql postgres://postgres:postgres@localhost:5432/base40_test -f integrations/base40-mcp/scripts/local-setup.sql

# 3. Сервер: вход без письма (код 000000), возврат на localhost
cd integrations/base40-mcp && bun install
PORT=3000 PUBLIC_URL=http://localhost:3000 DATA_DIR=./.data \
MCP_DATABASE_URL=postgres://mcp_reader:mcp_local@localhost:5432/base40_test \
DEV_LOGIN=1 OAUTH_ALLOW_LOCALHOST=1 bun src/index.ts

# 4. В другом окне — весь путь Claude: регистрация → вход → токен → 8 инструментов
bun scripts/smoke.ts http://localhost:3000 owner@example.com
SHOW=1 bun scripts/smoke.ts http://localhost:3000 owner@example.com   # с ответами
```

`DEV_LOGIN` действует, только если `PUBLIC_URL` — `http://localhost` или
`http://127.0.0.1`; на боевом адресе игнорируется.

Глазами — MCP Inspector: `npx @modelcontextprotocol/inspector`, Transport
**Streamable HTTP**, URL `http://localhost:3000/mcp`, **Connect** → откроется
страница входа: почта `owner@example.com`, код `000000` → Tools → List Tools.

Тесты: `bun test` (OAuth и MCP — без базы; инструменты — с
`TEST_SCHEMA_DATABASE_URL`, как тесты `db/`), `bunx tsc --noEmit`. Схема —
`db/mcp.test.ts`.

## Подключение в Claude

Claude → Settings → Connectors → **Add custom connector** → URL
`https://mcp.base40.fit/mcp` → Connect → почта суперадминистратора → код из
письма. Отключить доступ: удалить коннектор в Claude; снять у человека
`portal.admin` — токены перестанут действовать в течение минуты.

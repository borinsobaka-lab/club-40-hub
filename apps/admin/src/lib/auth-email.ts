// Логика писем авторизации: какое письмо кому. Вынесена из роута
// src/routes/api/auth-email.ts, чтобы её можно было проверять тестом
// (bun test src/lib/auth-email.test.ts).

import { MAIL_FROM_EMAIL, MAIL_FROM_NAME, type MailSender } from "./mail";

export type HookPayload = {
  user: {
    id: string;
    email: string;
    // Новый адрес при смене почты (email_change).
    new_email?: string | null;
    user_metadata?: Record<string, unknown> | null;
  };
  email_data: {
    token: string;
    token_hash: string;
    redirect_to: string;
    email_action_type: string;
    site_url: string;
    token_new?: string;
    token_hash_new?: string;
  };
};

// Из какого приложения пришёл запрос. Разбирать redirect_to как URL
// обязательно: сравнение подстрокой пропустило бы, например,
// https://admin.base40.fit.evil.com.
export function isAdminApp(redirectTo: string | undefined): boolean {
  const adminUrl = process.env.ADMIN_APP_URL ?? "https://admin.base40.fit";
  return hostOf(redirectTo) !== null && hostOf(redirectTo) === hostOf(adminUrl);
}

function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

// Приложение пакетных клубов (Lady Stretch): новый адрес и прежний
// pack.base40.fit, на котором остались вошедшие клиенты. Через запятую в
// PACKAGES_APP_URLS — если адресов станет больше.
const PACKAGES_APP_URLS = "https://app.lady-stretch.one,https://pack.base40.fit";

export function isPackagesApp(redirectTo: string | undefined): boolean {
  const host = hostOf(redirectTo);
  if (!host) return false;
  return (process.env.PACKAGES_APP_URLS ?? PACKAGES_APP_URLS)
    .split(",")
    .some((url) => hostOf(url.trim()) === host);
}

// ---------------------------------------------------------------------------
// Бренд письма (решение владельца 2026-10-15): клиентам пакетных клубов —
// письма Lady Stretch (розовый #f763fc, серые бокового меню админки) с
// отдельного адреса; админке и подписочному приложению — Base40 как прежде.
// ---------------------------------------------------------------------------

export type EmailBrand = "base40" | "ladyStretch";

export function emailBrand(redirectTo: string | undefined): EmailBrand {
  return !isAdminApp(redirectTo) && isPackagesApp(redirectTo) ? "ladyStretch" : "base40";
}

const BRAND_NAME: Record<EmailBrand, string> = { base40: "Base40", ladyStretch: "Lady Stretch" };

/**
 * Отправитель письма. Lady Stretch — адрес из LADY_STRETCH_MAIL_FROM
 * (noreply@lady-stretch.one, когда домен подтверждён в Resend; AGENT_TASKS.md,
 * Задача 13). Пока переменной нет — прежний noreply@base40.fit под именем
 * Lady Stretch: с неподтверждённого домена Resend не отправит, и клиенты
 * остались бы без кода.
 */
export function emailSender(
  brand: EmailBrand,
  env: Record<string, string | undefined> = process.env,
): MailSender {
  if (brand === "base40") return { email: MAIL_FROM_EMAIL, name: MAIL_FROM_NAME };
  const custom = env.LADY_STRETCH_MAIL_FROM?.trim();
  const email =
    custom && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(custom) ? custom : MAIL_FROM_EMAIL;
  return { email, name: BRAND_NAME.ladyStretch };
}

// Письма входа в КЛИЕНТСКОЕ приложение, которые уходят только члену клуба
// (есть карточка клиента — привязанная или свободная с той же почтой). Новую
// учётную запись без карточки не создаст handle_new_user, но уже
// существующей GoTrue шлёт код как есть — её и останавливает хук
// (db/migrations/2026-10-12_client_account_wipe.sql). Смена почты и
// переподтверждение — у вошедшего клиента, их не трогаем.
const CLIENT_SIGN_IN_ACTIONS = new Set(["magiclink", "signup", "recovery", "invite"]);

export function needsClubMembership(payload: HookPayload, fromAdminApp: boolean): boolean {
  return !fromAdminApp && CLIENT_SIGN_IN_ACTIONS.has(payload.email_data.email_action_type);
}

/** Сообщение для приложения: тот же признак, что у ensure_client_profile. */
export const NOT_A_CLUB_MEMBER = "not_a_club_member";

// ---------------------------------------------------------------------------
// Язык письма клиенту (решение владельца 2026-10-18): язык, выбранный в
// приложении, иначе английский — как и само приложение по умолчанию.
// Источники по порядку: ?lang= в redirect_to (экран входа добавляет язык,
// выбранный сейчас, — apps/client, use-auth.tsx), user_metadata.locale (его
// пишет signInWithOtp при создании учётной записи; у существующей GoTrue
// метаданные из запроса не обновляет). Письма админки — по-русски:
// интерфейс админки только русский.
// ---------------------------------------------------------------------------

export type EmailLocale = "en" | "ka" | "ru";

const isEmailLocale = (value: unknown): value is EmailLocale =>
  value === "en" || value === "ka" || value === "ru";

export function emailLocale(payload: HookPayload, fromAdminApp: boolean): EmailLocale {
  if (fromAdminApp) return "ru";
  try {
    const lang = new URL(payload.email_data.redirect_to).searchParams.get("lang");
    if (isEmailLocale(lang)) return lang;
  } catch {
    // нет redirect_to или не URL — смотрим метаданные
  }
  const meta = payload.user.user_metadata?.locale;
  return isEmailLocale(meta) ? meta : "en";
}

type EmailTexts = {
  ignore: string;
  validFor: string;
  validForPrivate: string;
  codeSubject: (name: string) => string;
  welcomeTitle: (name: string) => string;
  codeLead: string;
  signInSubject: (name: string) => string;
  signInTitle: (name: string) => string;
  signInLead: string;
  recoverySubject: (name: string) => string;
  recoveryTitle: string;
  recoveryLead: string;
  inviteSubject: (name: string) => string;
  inviteTitle: (name: string) => string;
  inviteLead: string;
  emailChangeSubject: (name: string) => string;
  emailChangeTitle: string;
  emailChangeOldLead: string;
  emailChangeNewLead: string;
  confirmTitle: string;
};

const TEXTS: Record<EmailLocale, EmailTexts> = {
  ru: {
    ignore: "Если вы не запрашивали это письмо — просто проигнорируйте его.",
    validFor: "Код действует 1 час.",
    validForPrivate: "Код действует 1 час. Никому его не сообщайте.",
    codeSubject: (name) => `Код подтверждения — ${name}`,
    welcomeTitle: (name) => `Добро пожаловать в ${name}!`,
    codeLead: "Ваш код подтверждения:",
    signInSubject: (name) => `Код для входа — ${name}`,
    signInTitle: (name) => `Вход в ${name}`,
    signInLead: "Ваш код для входа в приложение:",
    recoverySubject: (name) => `Восстановление доступа — ${name}`,
    recoveryTitle: "Восстановление доступа",
    recoveryLead: "Ваш код для восстановления доступа:",
    inviteSubject: (name) => `Приглашение в ${name}`,
    inviteTitle: (name) => `Вас пригласили в ${name}`,
    inviteLead: "Ваш код для принятия приглашения:",
    emailChangeSubject: (name) => `Подтверждение смены почты — ${name}`,
    emailChangeTitle: "Смена почты",
    emailChangeOldLead: "Код для подтверждения смены почты (с текущего адреса):",
    emailChangeNewLead: "Код для подтверждения новой почты:",
    confirmTitle: "Подтверждение действия",
  },
  en: {
    ignore: "If you didn't request this email, just ignore it.",
    validFor: "The code is valid for 1 hour.",
    validForPrivate: "The code is valid for 1 hour. Don't share it with anyone.",
    codeSubject: (name) => `Verification code — ${name}`,
    welcomeTitle: (name) => `Welcome to ${name}!`,
    codeLead: "Your verification code:",
    signInSubject: (name) => `Your sign-in code — ${name}`,
    signInTitle: (name) => `Sign in to ${name}`,
    signInLead: "Your code to sign in to the app:",
    recoverySubject: (name) => `Account recovery — ${name}`,
    recoveryTitle: "Account recovery",
    recoveryLead: "Your account recovery code:",
    inviteSubject: (name) => `Invitation to ${name}`,
    inviteTitle: (name) => `You've been invited to ${name}`,
    inviteLead: "Your code to accept the invitation:",
    emailChangeSubject: (name) => `Confirm your email change — ${name}`,
    emailChangeTitle: "Email change",
    emailChangeOldLead: "Code to confirm the email change (from your current address):",
    emailChangeNewLead: "Code to confirm your new email:",
    confirmTitle: "Confirm the action",
  },
  // Название бренда латиницей — без грузинских падежных окончаний: «{name}
  // გიწვევთ», «{name} — შესვლა».
  ka: {
    ignore: "თუ ეს წერილი არ მოგითხოვიათ, უბრალოდ უგულებელყავით.",
    validFor: "კოდი მოქმედებს 1 საათის განმავლობაში.",
    validForPrivate: "კოდი მოქმედებს 1 საათის განმავლობაში. არავის გაუზიაროთ.",
    codeSubject: (name) => `დადასტურების კოდი — ${name}`,
    welcomeTitle: (name) => `${name} მოგესალმებათ!`,
    codeLead: "თქვენი დადასტურების კოდი:",
    signInSubject: (name) => `შესვლის კოდი — ${name}`,
    signInTitle: (name) => `${name} — შესვლა`,
    signInLead: "თქვენი კოდი აპლიკაციაში შესასვლელად:",
    recoverySubject: (name) => `წვდომის აღდგენა — ${name}`,
    recoveryTitle: "წვდომის აღდგენა",
    recoveryLead: "თქვენი კოდი წვდომის აღსადგენად:",
    inviteSubject: (name) => `მოწვევა — ${name}`,
    inviteTitle: (name) => `${name} გიწვევთ`,
    inviteLead: "თქვენი კოდი მოწვევის მისაღებად:",
    emailChangeSubject: (name) => `ელფოსტის შეცვლის დადასტურება — ${name}`,
    emailChangeTitle: "ელფოსტის შეცვლა",
    emailChangeOldLead: "კოდი ელფოსტის შეცვლის დასადასტურებლად (მიმდინარე მისამართიდან):",
    emailChangeNewLead: "კოდი ახალი ელფოსტის დასადასტურებლად:",
    confirmTitle: "მოქმედების დადასტურება",
  },
};

// ---------------------------------------------------------------------------
// Письма. Инлайновые стили и литеральные цвета здесь уместны: это HTML почты,
// токены дизайн-системы приложения на неё не распространяются.
//
// Вид — как экран входа портала (решение владельца 2026-12-28): мягкий
// градиент сверху, знак, белая карточка, код ячейками. Вёрстка таблицами с
// bgcolor: Outlook не рисует градиент и скругления — останется ровный фон.
// Lady Stretch — светлое письмо (решение 2026-10-15) с логотипом на тёмной
// плашке и розовым #f763fc.
// ---------------------------------------------------------------------------

const INK = "#1a2027";
const PAGE = "#f5f6f8";
const MUTED = "#5f6873";
const FAINT = "#767e89";
const LS_PINK = "#f763fc";
const FONT = "Roboto,-apple-system,'Segoe UI',Arial,Helvetica,sans-serif";
// Цвета soft-backdrop портала, уже смешанные с фоном: полупрозрачные цвета
// понимают не все почтовики.
const BACKDROP = `linear-gradient(180deg,rgba(245,246,248,0) 0%,rgba(245,246,248,0.6) 55%,${PAGE} 100%),linear-gradient(90deg,#f8c3d4 0%,#e2cbf8 45%,#cbcdf7 72%,#c4d8f8 100%)`;

const ASSETS_URL = process.env.ADMIN_APP_URL ?? "https://admin.base40.fit";

type Look = {
  /** Знак над карточкой. */
  mark: string;
  cellBg: string;
  cellBorder: string;
  footer: string;
  validFor: (tx: EmailTexts) => string;
};

const LOOK: Record<EmailBrand, Look> = {
  base40: {
    mark: `<img src="${ASSETS_URL}/base40-192.png" width="60" height="60" alt="Base40" style="display:block;width:60px;height:60px;border:0;color:${INK};font-size:18px;font-weight:700">`,
    cellBg: "#ffffff",
    cellBorder: "#d5d9df",
    footer: "Base40",
    validFor: (tx) => tx.validFor,
  },
  ladyStretch: {
    mark: `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="${INK}" style="background:${INK};border-radius:18px;padding:14px 26px"><img src="${ASSETS_URL}/email/lady-stretch-logo-dark.png" width="140" height="40" alt="Lady Stretch" style="display:block;width:140px;height:40px;border:0;color:#ffffff;font-size:20px;font-weight:600"></td></tr></table>`,
    cellBg: "#fef0fe",
    cellBorder: LS_PINK,
    footer: `<span style="color:${LS_PINK}">&#9679;</span>&nbsp; Lady Stretch Tbilisi`,
    validFor: (tx) => tx.validForPrivate,
  },
};

/**
 * Код ячейками, как на экране входа. Ячейки — строчные span без пробелов
 * между ними: код остаётся одним словом, поэтому двойное нажатие выделяет и
 * копирует его целиком (таблица или inline-block разбили бы его на цифры).
 */
const codeCells = (token: string, look: Look) =>
  Array.from(token)
    .map(
      (digit) =>
        `<span style="margin:0 3px;padding:10px 9px;background:${look.cellBg};border:1px solid ${look.cellBorder};border-radius:10px">${digit}</span>`,
    )
    .join("");

const codeEmail = (
  brand: EmailBrand,
  locale: EmailLocale,
  title: string,
  lead: string,
  token: string,
): string => {
  const look = LOOK[brand];
  const tx = TEXTS[locale];
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<meta name="format-detection" content="telephone=no">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:${PAGE}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${PAGE};font-size:1px;line-height:1px">${token} — ${look.validFor(tx)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAGE}" style="background-color:${PAGE};background-image:${BACKDROP};background-repeat:no-repeat;background-size:100% 340px;font-family:${FONT}">
  <tr><td align="center" style="padding:36px 16px 40px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:448px">
      <tr><td align="center" style="padding:0 0 24px">${look.mark}</td></tr>
      <tr><td align="center" bgcolor="#ffffff" style="background:#ffffff;border:1px solid #e6e8ec;border-radius:20px;padding:32px 10px 28px;box-shadow:0 8px 24px rgba(26,32,39,0.06)">
        <h1 style="margin:0;font-size:22px;font-weight:600;line-height:1.3;color:${INK}">${title}</h1>
        <p style="margin:10px 0 0;padding:0 16px;color:${MUTED};font-size:15px;line-height:1.5">${lead}</p>
        <p style="margin:20px 0;font-size:26px;font-weight:700;font-variant-numeric:tabular-nums;line-height:60px;white-space:nowrap;color:${INK}">${codeCells(token, look)}</p>
        <p style="margin:0;padding:0 16px;color:${MUTED};font-size:14px;line-height:1.5">${look.validFor(tx)}</p>
      </td></tr>
      <tr><td align="center" style="padding:24px 12px 0;color:${FAINT};font-size:12px;line-height:1.6">
        ${tx.ignore}<br>
        ${look.footer}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
};

export type OutgoingEmail = { to: string; subject: string; html: string };

/**
 * Все письма, которые нужно отправить по одному вызову хука.
 *
 * Обычно это одно письмо на user.email. Исключение — смена почты: код нужен
 * НОВОМУ адресу (user.new_email), а при включённой Secure Email Change —
 * обоим: текущему адресу token, новому token_new (см. документацию Supabase
 * Send Email Hook; имена token_hash/token_hash_new там перепутаны намеренно,
 * на суффикс _new не полагаемся). Раньше код уходил только на старый адрес,
 * и подтвердить новую почту было нечем.
 */
export function buildEmails(
  payload: HookPayload,
  fromAdminApp: boolean,
  brand: EmailBrand = "base40",
): OutgoingEmail[] {
  const { user, email_data } = payload;
  const b: EmailBrand = fromAdminApp ? "base40" : brand;
  const locale = emailLocale(payload, fromAdminApp);
  const tx = TEXTS[locale];
  if (email_data.email_action_type === "email_change") {
    const newEmail = user.new_email || null;
    if (email_data.token_new && newEmail) {
      const subject = tx.emailChangeSubject(BRAND_NAME[b]);
      return [
        {
          to: user.email,
          subject,
          html: codeEmail(b, locale, tx.emailChangeTitle, tx.emailChangeOldLead, email_data.token),
        },
        {
          to: newEmail,
          subject,
          html: codeEmail(
            b,
            locale,
            tx.emailChangeTitle,
            tx.emailChangeNewLead,
            email_data.token_new,
          ),
        },
      ];
    }
    return [{ to: newEmail ?? user.email, ...buildEmail(payload, fromAdminApp, brand) }];
  }
  return [{ to: user.email, ...buildEmail(payload, fromAdminApp, brand) }];
}

export function buildEmail(
  payload: HookPayload,
  fromAdminApp: boolean,
  brand: EmailBrand = "base40",
): { subject: string; html: string } {
  const { token, email_action_type } = payload.email_data;
  // Админка — всегда Base40, какой бы бренд ни передали.
  const b: EmailBrand = fromAdminApp ? "base40" : brand;
  const name = BRAND_NAME[b];
  const locale = emailLocale(payload, fromAdminApp);
  const tx = TEXTS[locale];
  const code = (title: string, lead: string) => codeEmail(b, locale, title, lead, token);

  switch (email_action_type) {
    case "signup":
      // Саморегистрации нет: учётную запись клиента GoTrue создаёт при первом
      // входе в клиентское приложение, и только по карточке клиента с портала
      // (db/migrations/…_client_signin_only.sql). В админке shouldCreateUser:
      // false, сотрудников заводит владелец.
      return {
        subject: tx.codeSubject(name),
        html: code(tx.welcomeTitle(name), tx.codeLead),
      };
    // Вход — всегда код, в обоих приложениях. Ссылки авто-входа в письме
    // нет: её можно переслать или открыть превью почтовика, а код вводится
    // только вручную на странице входа. Приложение меняет лишь текст.
    case "magiclink":
      return fromAdminApp
        ? {
            subject: "Код для входа в админ-панель Base40",
            html: code(
              "Вход в админ-панель",
              "Введите этот код на странице входа в админ-панель. Никому его не сообщайте.",
            ),
          }
        : {
            subject: tx.signInSubject(name),
            html: code(tx.signInTitle(name), tx.signInLead),
          };
    // Восстановления и приглашений ни одно приложение не запрашивает (паролей
    // нет ни у кого, сотрудников создаёт админка), но /recover у GoTrue
    // публичный — кто угодно может вызвать его на чужую почту. Поэтому и тут
    // код, а не ссылка: в письмах авторизации ссылок авто-входа нет вовсе.
    case "recovery":
      return {
        subject: tx.recoverySubject(name),
        html: code(tx.recoveryTitle, tx.recoveryLead),
      };
    case "invite":
      return {
        subject: tx.inviteSubject(name),
        html: code(tx.inviteTitle(name), tx.inviteLead),
      };
    case "email_change":
      return {
        subject: tx.emailChangeSubject(name),
        html: code(tx.emailChangeTitle, tx.emailChangeNewLead),
      };
    default:
      // reauthentication и будущие типы: код — универсальный запасной вариант.
      return {
        subject: tx.codeSubject(name),
        html: code(tx.confirmTitle, tx.codeLead),
      };
  }
}

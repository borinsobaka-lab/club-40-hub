import type { Config } from "./config";

/**
 * Вход суперадминистратора — тем же 6-значным кодом из письма, что в
 * админке: код создаёт GoTrue (Supabase Auth), письмо шлёт хук админки.
 * redirect_to — адрес админки, поэтому письмо — «вход в админ-панель»,
 * а сама админка не меняется. После проверки кода сессию GoTrue сразу
 * закрываем: серверу нужен только id учётной записи.
 */
export type EmailAuth = {
  sendCode(email: string): Promise<void>;
  /** id учётной записи или null — код неверный или просрочен. */
  verifyCode(email: string, code: string): Promise<string | null>;
};

export function makeGoTrue(cfg: Config): EmailAuth {
  const headers = {
    apikey: cfg.supabaseAnonKey,
    authorization: `Bearer ${cfg.supabaseAnonKey}`,
    "content-type": "application/json",
  };
  const timeout = () => AbortSignal.timeout(10_000);
  return {
    async sendCode(email) {
      const url = `${cfg.supabaseUrl}/auth/v1/otp?redirect_to=${encodeURIComponent(`${cfg.adminUrl}/`)}`;
      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ email, create_user: false }),
        signal: timeout(),
      });
      if (!res.ok) {
        // Лимит повторной отправки и «нет пользователя» — не ошибка для
        // человека: прежний код ещё действует / письма не будет.
        const text = await res.text();
        console.warn(`[auth] otp ${res.status}: ${text.slice(0, 200)}`);
      }
    },
    async verifyCode(email, code) {
      const res = await fetch(`${cfg.supabaseUrl}/auth/v1/verify`, {
        method: "POST",
        headers,
        body: JSON.stringify({ type: "email", email, token: code }),
        signal: timeout(),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { access_token?: string; user?: { id?: string } };
      if (body.access_token) {
        await fetch(`${cfg.supabaseUrl}/auth/v1/logout?scope=local`, {
          method: "POST",
          headers: { apikey: cfg.supabaseAnonKey, authorization: `Bearer ${body.access_token}` },
          signal: timeout(),
        }).catch(() => undefined);
      }
      return body.user?.id ?? null;
    },
  };
}

/**
 * Вход для проверки на своём компьютере (DEV_LOGIN=1 и PUBLIC_URL на
 * localhost): письмо не уходит, код — 000000, учётная запись — по почте
 * суперадминистратора в mcp.superadmins.
 */
export function makeDevAuth(userIdByEmailHash: (hash: string) => Promise<string | null>): EmailAuth {
  return {
    async sendCode(email) {
      console.log(`[dev] код для ${email}: 000000`);
    },
    async verifyCode(email, code) {
      if (code !== "000000") return null;
      return userIdByEmailHash(new Bun.CryptoHasher("sha256").update(email).digest("hex"));
    },
  };
}

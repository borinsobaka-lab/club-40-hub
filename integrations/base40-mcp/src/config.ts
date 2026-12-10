/** Настройки сервера из переменных окружения (Coolify). */
export type Config = {
  port: number;
  /** Внешний адрес сервера без «/» в конце: https://mcp.base40.fit. */
  publicUrl: string;
  /** Подключение к Postgres ролью mcp_reader (только чтение, схема mcp). */
  databaseUrl: string;
  /** API Supabase (GoTrue): https://api.base40.fit. */
  supabaseUrl: string;
  /** Публичный ключ Supabase (anon) — тот же, что в приложениях. */
  supabaseAnonKey: string;
  /**
   * Адрес админки: по его хосту в redirect_to хук писем шлёт письмо «вход в
   * админ-панель» (apps/admin/src/routes/api/auth-email.ts).
   */
  adminUrl: string;
  /** Папка тома: клиенты OAuth, токены, журнал вызовов (SQLite). */
  dataDir: string;
  /** Хосты, на которые можно вернуть код OAuth (Claude). */
  redirectHosts: string[];
  /** Разрешить возврат на localhost / 127.0.0.1 (MCP Inspector, проверка). */
  allowLocalhostRedirects: boolean;
  accessTokenTtlSec: number;
  refreshTokenTtlSec: number;
  /**
   * Вход без письма для проверки на своём компьютере: код 000000 для любой
   * почты суперадминистратора в базе. Работает, только если PUBLIC_URL —
   * localhost / 127.0.0.1 (на боевом адресе игнорируется).
   */
  devLogin: boolean;
};

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const list = (v: string | undefined, def: string) =>
    (v ?? def)
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  const cfg: Config = {
    port: Number(env.PORT ?? 3000),
    publicUrl: (env.PUBLIC_URL ?? "https://mcp.base40.fit").replace(/\/+$/, ""),
    databaseUrl: env.MCP_DATABASE_URL ?? "",
    supabaseUrl: (env.SUPABASE_URL ?? "https://api.base40.fit").replace(/\/+$/, ""),
    supabaseAnonKey: env.SUPABASE_ANON_KEY ?? "",
    adminUrl: (env.ADMIN_URL ?? "https://admin.base40.fit").replace(/\/+$/, ""),
    dataDir: env.DATA_DIR ?? "/data",
    redirectHosts: list(env.OAUTH_REDIRECT_HOSTS, "claude.ai,claude.com"),
    allowLocalhostRedirects: env.OAUTH_ALLOW_LOCALHOST === "1",
    accessTokenTtlSec: Number(env.ACCESS_TOKEN_TTL_SEC ?? 3600),
    refreshTokenTtlSec: Number(env.REFRESH_TOKEN_TTL_SEC ?? 30 * 24 * 3600),
    devLogin: false,
  };
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(cfg.publicUrl);
  cfg.devLogin = env.DEV_LOGIN === "1" && local;
  return cfg;
}

/** Чего не хватает для работы (пусто — всё задано). */
export function configProblems(c: Config): string[] {
  const out: string[] = [];
  if (!c.databaseUrl) out.push("MCP_DATABASE_URL");
  if (!c.supabaseAnonKey && !c.devLogin) out.push("SUPABASE_ANON_KEY");
  if (/:\/\/(postgres|supabase_admin|service_role)[:@]/.test(c.databaseUrl))
    out.push("MCP_DATABASE_URL — должна быть роль mcp_reader, а не владелец базы");
  return out;
}

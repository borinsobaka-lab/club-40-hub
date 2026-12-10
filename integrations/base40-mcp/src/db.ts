import { SQL } from "bun";

import type { Directory } from "./server";

/**
 * Подключение к базе ролью mcp_reader: видна только схема mcp, все
 * транзакции — только чтение (настройки роли в миграции
 * 2026-12-10_zz_mcp_readonly.sql), запрос — не дольше 20 с.
 */
export function connect(url: string) {
  return new SQL({ url, max: 5, idleTimeout: 60, connectionTimeout: 10 });
}

export async function userIdByEmailHash(sql: SQL, hash: string): Promise<string | null> {
  const rows = (await sql`select user_id from mcp.superadmins where email_sha256 = ${hash} limit 1`) as {
    user_id: string;
  }[];
  return rows[0]?.user_id ?? null;
}

export function makeDirectory(sql: SQL): Directory {
  return {
    async isSuperadminEmail(emailHash) {
      const rows = await sql`select 1 from mcp.superadmins where email_sha256 = ${emailHash} limit 1`;
      return rows.length > 0;
    },
    async isSuperadmin(userId) {
      const rows = await sql`select 1 from mcp.superadmins where user_id = ${userId}::uuid limit 1`;
      return rows.length > 0;
    },
  };
}

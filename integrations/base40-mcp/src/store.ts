import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Хранилище сервера на томе /data (SQLite): клиенты OAuth (Claude
 * регистрирует себя сам — RFC 7591), незавершённые входы, коды и токены
 * (только хэши), журнал вызовов инструментов. В базу Base40 сервер не
 * пишет ничего: роль mcp_reader — только чтение.
 */

export const sha256 = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex");

export function randomToken(bytes = 32) {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString("base64url");
}

export type OAuthClient = {
  client_id: string;
  client_name: string | null;
  redirect_uris: string[];
  secret_hash: string | null;
  created_at: number;
};

export type AuthRequest = {
  id: string;
  client_id: string;
  redirect_uri: string;
  state: string | null;
  code_challenge: string;
  scope: string | null;
  email_hash: string | null;
  email: string | null;
  code_sent_at: number | null;
  attempts: number;
  expires_at: number;
  /** Вход уже выполнен: адрес возврата в Claude (повторная отправка формы). */
  done_redirect?: string | null;
};

export type AuthCode = {
  client_id: string;
  user_id: string;
  redirect_uri: string;
  code_challenge: string;
  scope: string | null;
  expires_at: number;
};

export type TokenRow = {
  kind: "access" | "refresh";
  client_id: string;
  user_id: string;
  scope: string | null;
  expires_at: number;
};

export type ToolCallLog = {
  user_id: string;
  client_id: string;
  tool: string;
  args: unknown;
  ok: boolean;
  error?: string | null;
  ms: number;
  ip?: string | null;
};

export class Store {
  readonly db: Database;

  constructor(dir: string | ":memory:") {
    if (dir === ":memory:") this.db = new Database(":memory:");
    else {
      mkdirSync(dir, { recursive: true });
      this.db = new Database(join(dir, "mcp.sqlite"), { create: true });
    }
    this.db.exec("pragma journal_mode = wal; pragma busy_timeout = 3000;");
    this.db.exec(`
      create table if not exists oauth_clients (
        client_id text primary key, client_name text, redirect_uris text not null,
        secret_hash text, created_at integer not null);
      create table if not exists auth_requests (
        id text primary key, client_id text not null, redirect_uri text not null, state text,
        code_challenge text not null, scope text, email_hash text, email text,
        code_sent_at integer, attempts integer not null default 0, expires_at integer not null);
      create table if not exists auth_codes (
        code_hash text primary key, client_id text not null, user_id text not null,
        redirect_uri text not null, code_challenge text not null, scope text,
        expires_at integer not null);
      create table if not exists tokens (
        token_hash text primary key, kind text not null, client_id text not null,
        user_id text not null, scope text, expires_at integer not null, created_at integer not null);
      create index if not exists tokens_user on tokens (user_id);
      create table if not exists tool_calls (
        id integer primary key autoincrement, at text not null, user_id text not null,
        client_id text not null, tool text not null, args text not null, ok integer not null,
        error text, ms integer not null, ip text);
      create index if not exists tool_calls_at on tool_calls (at);
    `);
    const cols = this.db.query("pragma table_info(auth_requests)").all() as { name: string }[];
    if (!cols.some((c) => c.name === "done_redirect"))
      this.db.exec("alter table auth_requests add column done_redirect text");
  }

  // --- клиенты --------------------------------------------------------------

  countClients(): number {
    return (this.db.query("select count(*) as n from oauth_clients").get() as { n: number }).n;
  }

  addClient(c: OAuthClient) {
    this.db
      .query(
        "insert into oauth_clients (client_id, client_name, redirect_uris, secret_hash, created_at) values (?, ?, ?, ?, ?)",
      )
      .run(c.client_id, c.client_name, JSON.stringify(c.redirect_uris), c.secret_hash, c.created_at);
  }

  getClient(id: string): OAuthClient | null {
    const row = this.db.query("select * from oauth_clients where client_id = ?").get(id) as
      | (Omit<OAuthClient, "redirect_uris"> & { redirect_uris: string })
      | null;
    return row ? { ...row, redirect_uris: JSON.parse(row.redirect_uris) as string[] } : null;
  }

  // --- вход -----------------------------------------------------------------

  addRequest(r: AuthRequest) {
    this.db
      .query(
        `insert into auth_requests (id, client_id, redirect_uri, state, code_challenge, scope,
           email_hash, email, code_sent_at, attempts, expires_at)
         values (?, ?, ?, ?, ?, ?, null, null, null, 0, ?)`,
      )
      .run(r.id, r.client_id, r.redirect_uri, r.state, r.code_challenge, r.scope, r.expires_at);
  }

  getRequest(id: string): AuthRequest | null {
    const row = this.db.query("select * from auth_requests where id = ?").get(id) as AuthRequest | null;
    return row && row.expires_at > Date.now() ? row : null;
  }

  setRequestEmail(id: string, email: string, emailHash: string) {
    this.db
      .query("update auth_requests set email = ?, email_hash = ?, code_sent_at = ?, attempts = 0 where id = ?")
      .run(email, emailHash, Date.now(), id);
  }

  bumpAttempts(id: string): number {
    this.db.query("update auth_requests set attempts = attempts + 1 where id = ?").run(id);
    return (this.db.query("select attempts from auth_requests where id = ?").get(id) as { attempts: number })
      .attempts;
  }

  /** Вход выполнен: запрос живёт ещё ttlMs, повтор формы ведёт туда же. */
  finishRequest(id: string, redirect: string, ttlMs: number) {
    this.db
      .query("update auth_requests set done_redirect = ?, expires_at = ? where id = ?")
      .run(redirect, Date.now() + ttlMs, id);
  }

  deleteRequest(id: string) {
    this.db.query("delete from auth_requests where id = ?").run(id);
  }

  addCode(code: string, c: AuthCode) {
    this.db
      .query(
        `insert into auth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, scope, expires_at)
         values (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(sha256(code), c.client_id, c.user_id, c.redirect_uri, c.code_challenge, c.scope, c.expires_at);
  }

  /** Код одноразовый: забирается и сразу удаляется. */
  takeCode(code: string): AuthCode | null {
    const hash = sha256(code);
    const row = this.db.query("select * from auth_codes where code_hash = ?").get(hash) as AuthCode | null;
    this.db.query("delete from auth_codes where code_hash = ?").run(hash);
    return row && row.expires_at > Date.now() ? row : null;
  }

  // --- токены ---------------------------------------------------------------

  addToken(token: string, t: TokenRow) {
    this.db
      .query(
        `insert into tokens (token_hash, kind, client_id, user_id, scope, expires_at, created_at)
         values (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(sha256(token), t.kind, t.client_id, t.user_id, t.scope, t.expires_at, Date.now());
  }

  getToken(token: string, kind: TokenRow["kind"]): TokenRow | null {
    const row = this.db
      .query("select * from tokens where token_hash = ? and kind = ?")
      .get(sha256(token), kind) as TokenRow | null;
    return row && row.expires_at > Date.now() ? row : null;
  }

  deleteToken(token: string) {
    this.db.query("delete from tokens where token_hash = ?").run(sha256(token));
  }

  deleteUserTokens(userId: string) {
    this.db.query("delete from tokens where user_id = ?").run(userId);
  }

  // --- журнал ---------------------------------------------------------------

  logToolCall(l: ToolCallLog) {
    this.db
      .query(
        `insert into tool_calls (at, user_id, client_id, tool, args, ok, error, ms, ip)
         values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        new Date().toISOString(),
        l.user_id,
        l.client_id,
        l.tool,
        JSON.stringify(l.args ?? {}),
        l.ok ? 1 : 0,
        l.error ?? null,
        Math.round(l.ms),
        l.ip ?? null,
      );
  }

  recentToolCalls(limit = 50) {
    return this.db.query("select * from tool_calls order by id desc limit ?").all(limit);
  }

  /** Уборка: просроченные входы, коды, токены; журнал — год. */
  cleanup() {
    const now = Date.now();
    this.db.query("delete from auth_requests where expires_at < ?").run(now);
    this.db.query("delete from auth_codes where expires_at < ?").run(now);
    this.db.query("delete from tokens where expires_at < ?").run(now);
    this.db
      .query("delete from tool_calls where at < ?")
      .run(new Date(now - 365 * 24 * 3600 * 1000).toISOString());
  }
}

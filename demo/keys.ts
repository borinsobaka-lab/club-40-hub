/**
 * Ключи демо: случайный секрет на каждую сборку образа, к боевым отношения не
 * имеют. bun demo/keys.ts <файл> — печатает anon-ключ (он вшивается в сборку).
 */
import { createHmac, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";

const b64 = (s: string) => Buffer.from(s).toString("base64url");
export function jwt(secret: string, claims: Record<string, unknown>) {
  const body = `${b64('{"alg":"HS256","typ":"JWT"}')}.${b64(JSON.stringify({ iss: "demo", iat: 1735689600, exp: 2082758400, ...claims }))}`;
  return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`;
}
export type Keys = { secret: string; anon: string; service: string };

if (import.meta.main) {
  const secret = randomBytes(32).toString("hex");
  const keys: Keys = { secret, anon: jwt(secret, { role: "anon" }), service: jwt(secret, { role: "service_role" }) };
  writeFileSync(process.argv[2], JSON.stringify(keys));
  console.log(keys.anon);
}

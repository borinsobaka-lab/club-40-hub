import type { SQL } from "bun";
import { STUDIOS, type World } from "./clubs";
import { fixedId } from "./util";

/** Люди портала, оргструктура и роли: права считает сама база. */
export async function portal(db: SQL, w: World) {
  const people = [
    { id: w.owner.userId, full: w.owner.full, email: w.owner.email, phone: w.owner.phone, role: "superadmin", photo: "s17.webp", position: "Основатель", unit: "Управляющая компания", lead: true, studios: [] as string[] },
    ...w.admins.map((a) => ({ id: a.userId, full: a.full, email: a.email, phone: a.phone, role: a.role === "senior_admin" ? "studio_manager" : "studio_admin", photo: a.photo, position: a.role === "senior_admin" ? "Руководитель студии" : "Администратор", unit: "Администраторы", lead: false, studios: a.studios })),
    ...w.trainers.slice(0, 8).map((t, i) => ({ id: t.userId, full: t.full, email: t.email, phone: t.phone, role: "trainer", photo: t.photo, position: i === 0 ? "Старший тренер" : "Тренер", unit: "Тренеры", lead: i === 0, studios: t.studios })),
  ];
  const q = (text: string, args: unknown[] = []) => db.unsafe(text, args);
  await q("begin");
  await q("set local session_replication_role = replica");
  for (const p of people) {
    await q("insert into auth.users (id, email, created_at, email_confirmed_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data) values ($1::uuid, $2::text, now() - interval '400 days', now() - interval '400 days', now() - interval '1 hour', '{}', '{}')", [p.id, p.email]);
    await q("insert into public.profiles (id, studio_id, full_name, email, phone, avatar_url) values ($1::uuid, $2::uuid, $3::text, $4::text, $5::text, $6::text)", [p.id, p.studios[0] ?? STUDIOS[0].id, p.full, p.email, p.phone, `staff/${p.photo}`]);
  }
  await q("commit");

  const position = new Map<string, string>(), unit = new Map<string, string>();
  for (const n of [...new Set(people.map((p) => p.position))]) { position.set(n, fixedId(`pos-${n}`)); await q("insert into org_positions (id, name, sort_order) values ($1::uuid, $2::text, $3::int)", [fixedId(`pos-${n}`), n, position.size]); }
  for (const n of ["Управляющая компания", "Администраторы", "Тренеры"]) { unit.set(n, fixedId(`unit-${n}`)); await q("insert into org_units (id, parent_id, name, sort_order) values ($1::uuid, $2::uuid, $3::text, $4::int)", [fixedId(`unit-${n}`), unit.size > 1 ? unit.get("Управляющая компания") : null, n, unit.size]); }
  await q("begin");
  for (const p of people) {
    await q("insert into portal_users (user_id, position_id) values ($1::uuid, $2::uuid)", [p.id, position.get(p.position)]);
    await q("insert into org_unit_members (unit_id, user_id, member_role) values ($1::uuid, $2::uuid, $3::text)", [unit.get(p.unit), p.id, p.lead ? "head" : "member"]);
    const all = p.studios.length === 0;
    await q("insert into access_assignments (role_id, subject_type, user_id, scope_type, scope_ids) select id, 'user', $1::uuid, $2::text, $3::text::uuid[] from access_roles where system_key = $4::text", [p.id, all ? "all" : "studios", `{${p.studios.join(",")}}`, p.role]);
  }
  // Руководители студий ведут CRM
  for (const p of [w.admins[0], w.admins[2], w.admins[4]])
    await q("insert into access_assignments (role_id, subject_type, user_id, scope_type, scope_ids) select id, 'user', $1::uuid, 'studios', $2::text::uuid[] from access_roles where system_key = 'crm_manager'", [p.userId, `{${p.studios.join(",")}}`]);
  await q("commit");
}

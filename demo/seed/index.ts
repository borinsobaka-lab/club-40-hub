/**
 * Наполняет демо-базу: три вымышленных клуба в Москве, полтора года работы.
 * Все даты — от сегодняшнего дня, поэтому демо всегда выглядит живым.
 *   DATABASE_URL=postgres://… bun demo/seed/index.ts
 */
import { SQL } from "bun";
import { BRAND, demoText } from "../text";
import { fixedId } from "./util";
import { simulate } from "./clubs";
import { extras } from "./extras";
import { SCRIPTS } from "./scripts";
import { crm } from "./crm";
import { portal } from "./portal";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL не задан");
if (!/\/demo[a-z_]*$/.test(url)) throw new Error("Наполняется только база demo*");
const db = new SQL(url, { max: 1 });

type Row = Record<string, unknown>;
const queue: { table: string; rows: Row[] }[] = [];
/** Строки в таблицу. Чего в строке нет — по умолчанию, поэтому группы по набору полей. */
export function put(table: string, rows: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = Object.keys(r).join();
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  for (const g of groups.values()) queue.push({ table, rows: g });
}

async function flush() {
  for (const { table, rows } of queue.splice(0)) {
    const cols = Object.keys(rows[0]).map((c) => `"${c}"`).join(",");
    for (let i = 0; i < rows.length; i += 4000) {
      const chunk = JSON.stringify(rows.slice(i, i + 4000));
      try {
        await db.unsafe(
          `insert into ${table} (${cols}) select ${cols} from jsonb_populate_recordset(null::${table}, $1::text::jsonb)`,
          [chunk],
        );
      } catch (e) {
        throw new Error(`${table}: ${(e as Error).message}`);
      }
    }
  }
}

const t0 = Date.now();
await db.unsafe("begin");
// Триггеры выключены: всё, что они считают, генератор пишет сам.
await db.unsafe("set local session_replication_role = replica");

// Тексты, которые заводят миграции (скрипты, пуши, права), — тоже в рубли и бренд.
const TEXT: Record<string, string[]> = {
  "public.push_triggers": ["title", "message", "translations"],
  "public.access_permissions": ["label", "hint"],
  "public.access_roles": ["name", "description"],
};
for (const [table, cols] of Object.entries(TEXT)) {
  const pk = ((await db.unsafe(
    "select string_agg(quote_ident(a.attname), ',' order by a.attnum) as pk from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey) where i.indisprimary and i.indrelid = $1::text::regclass",
    [table],
  )) as { pk: string }[])[0].pk;
  const rows = (await db.unsafe(`select * from ${table}`)) as Row[];
  const changed = rows
    .map((r) => ({ ...r, ...Object.fromEntries(cols.map((c) => [c, r[c] && JSON.parse(demoText(JSON.stringify(r[c])))])) }))
    .filter((r, i) => cols.some((c) => JSON.stringify((r as Row)[c]) !== JSON.stringify(rows[i][c])));
  if (!changed.length) continue;
  await db.unsafe(
    `update ${table} t set ${cols.map((c) => `${c} = n.${c}`).join(",")} from jsonb_populate_recordset(null::${table}, $1::text::jsonb) n where (${pk.split(",").map((c) => `t.${c}`)}) = (${pk.split(",").map((c) => `n.${c}`)})`,
    [JSON.stringify(changed)],
  );
}
// Скрипты — свои: в текстах из миграции адреса, ссылки и реквизиты студии.
await db.unsafe("truncate scripts_items, scripts_sections, scripts_suggestions, scripts_changes, scripts_copies, scripts_call_runs, scripts_seen cascade");
const sections = [...new Set(SCRIPTS.map((s) => s[0]))];
put("scripts_sections", sections.map((title, position) => ({ id: fixedId(`scripts-${position}`), title, position })));
put("scripts_items", SCRIPTS.map(([section, title, note, messages], position) => ({
  id: fixedId(`script-${position}`), section_id: fixedId(`scripts-${sections.indexOf(section)}`), title, note, position, kind: "chat",
  variants: [{ label: "", messages: messages.map(([label, ru]) => ({ label, ru, en: "", ka: "" })) }],
})));
await db.unsafe("update scripts_settings set data = jsonb_set(data, '{studios}', $1::text::jsonb)", [
  JSON.stringify([["Арбат", "Arbat"], ["Сокол", "Sokol"], ["Хамовники", "Khamovniki"]].map(([ru, en]) => ({ ru, en, ka: en, name: ru }))),
]);
await db.unsafe("delete from org_brands");
await db.unsafe("insert into org_brands (id, name, short_name, color, sort_order) values ($1::uuid, $2::text, 'NS', '#c0437a', 1)", [fixedId("brand"), BRAND]);
await db.unsafe("update app_install_settings set app_name = $1::text", [BRAND]);
const about = (p: string, n: number) => `{${Array.from({ length: n }, (_, i) => `about/${p}${i + 1}.webp`).join(",")}}`;
await db.unsafe(
  "insert into app_about_settings (format) values ('packages') on conflict do nothing",
);
await db.unsafe(
  "update app_about_settings set cover_photo_path = 'about/cover.webp', community_photo_path = 'about/community.webp', first_studio_photos = $1::text::text[], second_studio_photos = $2::text::text[], massage_photos = $3::text::text[], visitors_count = 3400, group_trainings_count = 9200, visits_count = 71000, specialists_count = 18, instagram_followers = 24800, instagram_posts = $4::text::jsonb where format = 'packages'",
  [about("a", 4), about("b", 4), about("m", 3), JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ path: `about/ig${i + 1}.webp`, url: "https://www.instagram.com/" })))],
);

// Теги рабочего дня — свои, с постоянными id.
await db.unsafe("delete from workday_tags");
const world = simulate(put);
extras(put, world);
await flush();
const refs = {
  stages: (await db.unsafe(
    "select s.id, s.name, s.kind, s.pipeline_id, p.name as pipeline from crm_stages s join crm_pipelines p on p.id = s.pipeline_id order by p.sort_order, s.sort_order",
  )) as { id: string; name: string; kind: string; pipeline_id: string; pipeline: string }[],
  reasons: (await db.unsafe("select id, name from crm_loss_reasons")) as { id: string; name: string }[],
  taskTypes: (await db.unsafe("select id, name from crm_task_types")) as { id: string; name: string }[],
};
crm(put, world, refs);
await flush();
await db.unsafe("update crm_scenarios set enabled = true");
await db.unsafe("update push_triggers set enabled = true, active_since = now() - interval '200 days' where format = 'packages'");
await db.unsafe("update push_triggers set translations = translations - 'ka'");
await db.unsafe("update push_triggers set enabled = false where format <> 'packages'");
await db.unsafe("commit");

// Люди портала, роли, права — через настоящие триггеры: права считает база.
await portal(db, world);
await db.unsafe("analyze");
await db.unsafe("do $$ begin refresh materialized view public.client_stats_30d_mv; exception when others then null; end $$");
await db.end();
console.log(`Демо-база наполнена за ${((Date.now() - t0) / 1000).toFixed(1)} с: клиентов ${world.clients.length}, записей ${world.bookings.length}`);

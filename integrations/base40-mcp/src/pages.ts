/** Страницы входа OAuth: почта → код из письма. Без скриптов и внешних ресурсов. */

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function layout(body: string) {
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Base40 — доступ для Claude</title>
<style>
  :root { color-scheme: light dark; --fg:#1b1b1f; --muted:#6b6b76; --bg:#f6f6f8; --card:#fff; --line:#e3e3e8; --accent:#1f6feb; --bad:#c62828; }
  @media (prefers-color-scheme: dark) { :root { --fg:#ededf0; --muted:#a0a0ab; --bg:#121214; --card:#1c1c20; --line:#2e2e34; --accent:#5b9bff; --bad:#ff6b6b; } }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:var(--bg); color:var(--fg);
         font: 16px/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; padding: 24px; }
  main { width:100%; max-width:400px; background:var(--card); border:1px solid var(--line); border-radius:12px; padding:28px; }
  h1 { font-size:20px; margin:0 0 4px; }
  p { margin:8px 0; color:var(--muted); font-size:14px; }
  label { display:block; font-size:14px; margin:18px 0 6px; }
  input { width:100%; font:inherit; padding:10px 12px; border:1px solid var(--line); border-radius:8px; background:transparent; color:inherit; }
  input:focus { outline:2px solid var(--accent); outline-offset:1px; }
  .code { letter-spacing:6px; font-size:22px; text-align:center; }
  button { margin-top:16px; width:100%; font:inherit; font-weight:600; padding:10px; border:0; border-radius:8px; background:var(--accent); color:#fff; cursor:pointer; }
  .link { background:none; color:var(--accent); font-weight:400; padding:4px; margin-top:8px; }
  .error { color:var(--bad); font-size:14px; margin-top:12px; }
  .scope { border-top:1px solid var(--line); margin-top:20px; padding-top:12px; }
</style></head>
<body><main>${body}</main></body></html>`;
}

const scope = (client: string) => `
  <div class="scope"><p><b>${esc(client)}</b> получит доступ <b>только на чтение</b> к данным клубов:
  продажи, расписание, записи, касса, обратная связь и аналитика — без имён и контактов клиентов.
  Подключить может только суперадминистратор.</p></div>`;

export function emailPage(req: string, client: string, error?: string) {
  return layout(`
  <h1>Вход в Base40</h1>
  <p>Пришлём код на почту — как при входе в админку.</p>
  <form method="post" action="/authorize">
    <input type="hidden" name="req" value="${esc(req)}">
    <input type="hidden" name="step" value="email">
    <label for="email">Почта</label>
    <input id="email" name="email" type="email" autocomplete="email" required autofocus>
    ${error ? `<div class="error">${esc(error)}</div>` : ""}
    <button type="submit">Получить код</button>
  </form>${scope(client)}`);
}

export function codePage(req: string, email: string, client: string, error?: string) {
  return layout(`
  <h1>Код из письма</h1>
  <p>Если ${esc(email)} — почта суперадминистратора, на неё пришло письмо с 6-значным кодом.</p>
  <form method="post" action="/authorize">
    <input type="hidden" name="req" value="${esc(req)}">
    <input type="hidden" name="step" value="code">
    <label for="code">Код</label>
    <input id="code" class="code" name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6"
           autocomplete="one-time-code" required autofocus>
    ${error ? `<div class="error">${esc(error)}</div>` : ""}
    <button type="submit">Войти и разрешить доступ</button>
  </form>
  <p>Код — из последнего письма: новый запрос отменяет прежний код. Письмо не пришло
  за пару минут — «Другая почта» и запросите код ещё раз через минуту.</p>
  <form method="post" action="/authorize">
    <input type="hidden" name="req" value="${esc(req)}">
    <input type="hidden" name="step" value="restart">
    <button class="link" type="submit">Другая почта</button>
  </form>${scope(client)}`);
}

export function messagePage(title: string, text: string) {
  return layout(`<h1>${esc(title)}</h1><p>${esc(text)}</p>`);
}

export function homePage(publicUrl: string) {
  return layout(`<h1>Base40 MCP</h1>
  <p>MCP-сервер Base40 для Claude (только чтение). Подключение: Claude → Settings → Connectors →
  Add custom connector, адрес <b>${esc(publicUrl)}/mcp</b>.</p>`);
}

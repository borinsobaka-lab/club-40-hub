// Пробное и вакансии: выбранное в полях превращается в готовое сообщение WhatsApp.
for (const f of document.querySelectorAll("form[data-hi]")) {
  const send = f.querySelector("[data-send]");
  const sync = () => {
    const text = [f.dataset.hi, ...[...f.querySelectorAll("select")].map((x) => `${x.dataset.line} ${x.value}.`)].join(" ");
    send.href = send.href.split("?")[0] + "?text=" + encodeURIComponent(text);
  };
  sync();
  f.addEventListener("change", sync);
  f.addEventListener("submit", (e) => e.preventDefault());
}

// Направления: наведение и фокус показывают фото, нажатие открывает страницу.
for (const li of document.querySelectorAll(".dirs li")) {
  const on = () => { for (const x of li.parentNode.children) x.classList.toggle("on", x === li); };
  li.addEventListener("pointerenter", on);
  li.addEventListener("focusin", on);
}

// Розовая пилюля меню и полоска вкладок переезжают к нужному пункту, как в приложении.
const slide = (mark, to) => {
  mark.style.opacity = to ? 1 : 0;
  if (!to || !to.offsetWidth) return;
  mark.style.setProperty("--x", to.offsetLeft + "px");
  mark.style.setProperty("--w", to.offsetWidth + "px");
};
const menus = [...document.querySelectorAll(".menu")].map((m) => {
  const mark = m.querySelector(".pill");
  const go = (a) => { slide(mark, a); for (const x of m.querySelectorAll("a")) x.classList.toggle("at", x === a); };
  const home = () => go(m.querySelector("[aria-current]"));
  for (const a of m.querySelectorAll("a")) { a.addEventListener("pointerenter", () => go(a)); a.addEventListener("focus", () => go(a)); }
  m.addEventListener("pointerleave", home);
  m.addEventListener("focusout", home);
  return home;
});

function follow() {
  for (const n of document.querySelectorAll(".tabs")) {
    if (!n.offsetParent) continue;
    n.classList.toggle("stuck", n.getBoundingClientRect().top <= 0);
    let now = null;
    for (const a of n.querySelectorAll("a")) if (document.getElementById(a.dataset.to).getBoundingClientRect().top < innerHeight * 0.45) now = a;
    now ||= n.querySelector("a");
    if (now.hasAttribute("aria-current")) continue;
    for (const a of n.querySelectorAll("a")) a.toggleAttribute("aria-current", a === now);
    now.setAttribute("aria-current", "true");
    slide(n.querySelector(".bar"), now);
    now.parentNode.scrollTo({ left: now.offsetLeft - (now.parentNode.clientWidth - now.offsetWidth) / 2, behavior: "smooth" });
  }
  // История: линия закрашивается вслед за прокруткой, пройденные точки загораются.
  for (const s of document.querySelectorAll(".story")) {
    const r = s.getBoundingClientRect();
    if (!r.height) continue;
    const edge = innerHeight * 0.62;
    s.style.setProperty("--p", Math.min(1, Math.max(0, (edge - r.top - 14) / (r.height - 14))));
    for (const li of s.children) li.classList.toggle("past", li.getBoundingClientRect().top + 14 < edge);
  }
}
const place = () => {
  for (const home of menus) home();
  for (const a of document.querySelectorAll(".tabs [aria-current]")) a.removeAttribute("aria-current");
  follow();
};
let wait = 0, idle = 0;
addEventListener("scroll", () => {
  // Пока страницу прокручивают, огоньки замирают: прокрутка остаётся плавной.
  document.documentElement.dataset.scrolling = "";
  clearTimeout(idle);
  idle = setTimeout(() => delete document.documentElement.dataset.scrolling, 160);
  wait ||= requestAnimationFrame(() => { wait = 0; follow(); });
}, { passive: true });
addEventListener("hashchange", () => requestAnimationFrame(place));
addEventListener("resize", place);
document.fonts.ready.then(place);
place();

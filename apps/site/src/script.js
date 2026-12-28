const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
// Меню на телефоне.
document.addEventListener("click", (e) => {
  const b = e.target.closest(".burger");
  const hd = b ? b.closest(".hd") : document.querySelector(".hd.open");
  if (!hd || (!b && !e.target.closest("a"))) return;
  const open = hd.classList.toggle("open", !!b && !hd.classList.contains("open"));
  hd.querySelector(".burger").setAttribute("aria-expanded", String(open));
});

// Сообщение: в WhatsApp уходит ровно тот текст, который видно на экране.
for (const f of document.querySelectorAll("form.note")) {
  const sync = () => {
    const text = [...f.querySelector(".msg").childNodes].map((n) => (n.nodeType === 1 ? n.firstElementChild.value + "." : n.textContent)).join("").replace(/\s+/g, " ").trim();
    const send = f.querySelector("[data-send]");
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

// Растяжка: для каждой строки подбирается ширина букв, при которой она доходит до края.
const lines = [...document.querySelectorAll(".fit>span,.dirs .nm")];
const target = new Map();
const best = new Map();
function measure() {
  for (const el of lines) {
    const room = el.parentNode.clientWidth;
    if (!room) continue;
    const old = el.style.fontStretch;
    el.style.transition = "none";
    let lo = 25, hi = 151;
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      el.style.fontStretch = mid + "%";
      if (el.offsetWidth > room) hi = mid; else lo = mid;
    }
    el.style.fontStretch = old;
    target.set(el, lo);
    if (el.matches(".nm")) el.style.setProperty("--w", lo.toFixed(1) + "%");
    void el.offsetWidth;
    el.style.transition = "";
  }
}
function pull() {
  for (const h of document.querySelectorAll(".fit")) {
    const r = h.getBoundingClientRect();
    if (!r.height) continue;
    const top = h.tagName === "H1";
    // Заголовок страницы тянется один раз при открытии, остальные следуют за прокруткой.
    const p = top || still ? 1 : Math.min(1, Math.max(0, (innerHeight - r.top) / (innerHeight * 0.6)));
    if (p < (best.get(h) ?? 0)) continue;
    best.set(h, p);
    if (top && !still) h.classList.add("pulled");
    for (const s of h.children) {
      const w = target.get(s);
      if (w) s.style.setProperty("--w", (25 + (w - 25) * (0.25 + 0.75 * p)).toFixed(1) + "%");
    }
  }
}

// Шапка тёмная над тёмными блоками (.dk), светлая над остальными; в списке направлений отмечено текущее.
function tone() {
  const dark = [...document.querySelectorAll(".dk")].some((el) => {
    const r = el.getBoundingClientRect();
    return r.height && r.top < 50 && r.bottom > 44;
  });
  for (const h of document.querySelectorAll(".hd")) h.classList.toggle("day", !dark);
  for (const j of document.querySelectorAll(".jump")) {
    if (!j.offsetParent) continue;
    let now = null;
    for (const a of j.parentNode.querySelectorAll("article")) if (a.getBoundingClientRect().top < innerHeight * 0.45) now = a.id;
    for (const a of j.querySelectorAll("a")) {
      const on = !!now && a.getAttribute("href").endsWith("#" + now);
      if (on === a.hasAttribute("aria-current")) continue;
      if (!on) { a.removeAttribute("aria-current"); continue; }
      a.setAttribute("aria-current", "true");
      const box = a.parentNode;
      box.scrollTo({ left: a.offsetLeft - box.clientWidth / 2 + a.offsetWidth / 2, behavior: still ? "auto" : "smooth" });
    }
  }
}
let wait = 0;
const frame = () => { wait = 0; pull(); tone(); };
const plan = () => { wait ||= requestAnimationFrame(frame); };
const remeasure = () => { measure(); best.clear(); plan(); };
addEventListener("scroll", plan, { passive: true });
addEventListener("hashchange", () => requestAnimationFrame(remeasure));
let width = innerWidth;
addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; remeasure(); } else plan(); });
document.fonts.load("600 20px Stretch", "Aя").then(() => requestAnimationFrame(remeasure), remeasure);
tone();

{
  document.addEventListener("click", (e) => {
    const b = e.target.closest(".burger");
    const hd = b ? b.closest(".hd") : document.querySelector(".hd.open");
    if (!hd || (!b && !e.target.closest("a"))) return;
    hd.querySelector(".burger").setAttribute("aria-expanded", String(hd.classList.toggle("open", !!b && !hd.classList.contains("open"))));
  });
  // Выбор в форме собирает текст сообщения в ссылке WhatsApp; данные никуда не отправляются.
  const sync = (f) => {
    const send = f.querySelector("[data-send]");
    const text = [f.dataset.wa, ...[...f.querySelectorAll("input:checked")].map((i) => i.value)].join("\n");
    send.href = send.href.split("?")[0] + "?text=" + encodeURIComponent(text);
  };
  for (const f of document.querySelectorAll("form[data-wa]")) {
    sync(f);
    f.addEventListener("change", () => sync(f));
    f.addEventListener("submit", (e) => e.preventDefault());
  }
}
// Стеклянная шапка: тёмная над тёмными блоками (.dk), светлая над светлыми.
{
  let wait = 0;
  const tone = () => {
    wait = 0;
    const dark = [...document.querySelectorAll(".dk")].some((el) => {
      const r = el.getBoundingClientRect();
      return r.height && r.top < 52 && r.bottom > 44;
    });
    for (const h of document.querySelectorAll(".hd")) h.classList.toggle("day", !dark);
  };
  const plan = () => { wait ||= requestAnimationFrame(tone); };
  for (const e of ["scroll", "resize", "hashchange"]) addEventListener(e, plan, { passive: true });
  tone();
}

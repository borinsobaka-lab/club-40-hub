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

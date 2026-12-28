// Только предпросмотр: все страницы в одном файле, показывается одна.
{
  const views = [...document.querySelectorAll(".view")];
  const show = () => {
    const el = document.getElementById(location.hash.slice(1)) || views[0];
    const v = el.closest(".view");
    for (const x of views) x.hidden = x !== v;
    document.documentElement.lang = v.lang;
    if (el === v) scrollTo({ top: 0, behavior: "instant" });
    else el.scrollIntoView({ behavior: "instant" });
  };
  addEventListener("hashchange", show);
  show();
}

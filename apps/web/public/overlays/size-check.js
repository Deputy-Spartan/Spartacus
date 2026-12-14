// For OBS: when the browser source isn't the Width and Height the dashboard
// says, the overlay can't sit where you put it on the dashboard. Show a note
// for 20 seconds after it loads (never in the dashboard preview).
window.SpartacusSizeCheck = (() => {
  const preview = new URLSearchParams(location.search).get("preview") === "1";
  let shown = false;
  return (w, h) => {
    if (preview || shown || !w || !h) return;
    if (Math.abs(innerWidth - w) <= 2 && Math.abs(innerHeight - h) <= 2) return;
    shown = true;
    const el = document.createElement("div");
    el.style.cssText =
      "position:fixed;left:16px;top:16px;z-index:99999;max-width:calc(100vw - 32px);background:#b91c1c;color:#fff;font:700 22px/1.35 system-ui,sans-serif;padding:14px 18px;border-radius:12px;box-shadow:0 6px 20px rgba(0,0,0,.5)";
    el.textContent = `Spartacus: set this OBS browser source to Width ${w} and Height ${h} (it's ${innerWidth} × ${innerHeight} now), or it won't line up with the dashboard. Then right-click it → Transform → Reset Transform.`;
    document.documentElement.appendChild(el);
    setTimeout(() => el.remove(), 20000);
  };
})();

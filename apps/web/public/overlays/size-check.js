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

// Where the overlay sits: x, y = how far it was dragged on the dashboard (% of
// the canvas), z = its size on this screen (%, 100 = normal). It grows and
// shrinks around its own middle, so it stays where you put it. The dashboard
// preview calls this itself (force) while you drag or change the size.
window.SpartacusPlace = (() => {
  const preview = new URLSearchParams(location.search).get("preview") === "1";
  let origin = null, lastZ = 100;
  // The middle of the visible parts, where it sits by itself (full-screen wrappers skipped).
  function middle() {
    const b = document.body, W = innerWidth, H = innerHeight, br = b.getBoundingClientRect();
    let l = Infinity, t = Infinity, r = -Infinity, bt = -Infinity;
    for (const el of b.querySelectorAll("*")) {
      if (/^(SCRIPT|STYLE|LINK)$/.test(el.tagName)) continue;
      const rc = el.getBoundingClientRect();
      if (rc.width < 2 || rc.height < 2) continue;
      if (rc.width >= W * 0.95 && rc.height >= H * 0.95) continue;
      if (getComputedStyle(el).visibility === "hidden") continue;
      l = Math.min(l, rc.left); t = Math.min(t, rc.top); r = Math.max(r, rc.right); bt = Math.max(bt, rc.bottom);
    }
    return Number.isFinite(l) ? { x: (l + r) / 2 - br.left, y: (t + bt) / 2 - br.top } : null;
  }
  return (x, y, z, force) => {
    if (preview && !force) return;
    const b = document.body;
    x = Number(x) || 0; y = Number(y) || 0;
    z = Number(z) > 0 ? Number(z) : 100;
    const move = x || y ? `translate(${x}vw, ${y}vh)` : "";
    if (z === 100) {
      b.style.transform = move;
      lastZ = 100;
      return;
    }
    // Measure again when the size changes or nothing was showing yet.
    if (!origin || z !== lastZ) {
      b.style.transform = "";
      origin = middle() || origin;
    }
    lastZ = z;
    b.style.transformOrigin = origin ? `${origin.x}px ${origin.y}px` : "50% 50%";
    b.style.transform = `${move} scale(${z / 100})`.trim();
  };
})();

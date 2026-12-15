// Works in any streaming app (Meld, OBS, Streamlabs...). Each overlay is drawn
// for the canvas picked on the dashboard and grows or shrinks with the browser
// source, so only the shape has to match: a wide source for the Wide link, a
// tall one for the Tall link. If the shape is off, show a note for 20 seconds
// after it loads (never in the dashboard preview).
window.SpartacusSizeCheck = (() => {
  const preview = new URLSearchParams(location.search).get("preview") === "1";
  let shown = false;
  return (w, h) => {
    if (preview || shown || !w || !h || !innerWidth || !innerHeight) return;
    if (Math.abs(innerWidth / innerHeight - w / h) <= (w / h) * 0.02) return;
    shown = true;
    const el = document.createElement("div");
    const fs = Math.max(16, Math.round(Math.min(innerWidth, innerHeight) / 30));
    el.style.cssText =
      `position:fixed;left:2vw;top:2vh;z-index:99999;max-width:96vw;background:#b91c1c;color:#fff;font:700 ${fs}px/1.35 system-ui,sans-serif;padding:.6em .8em;border-radius:.5em;box-shadow:0 6px 20px rgba(0,0,0,.5)`;
    el.textContent = `Spartacus: this browser source is ${innerWidth} × ${innerHeight}, a different shape from the ${w} × ${h} canvas picked on the dashboard. Set its Width and Height to ${w} × ${h} in your streaming app, or pick your size under Canvas size on the dashboard.`;
    document.documentElement.appendChild(el);
    setTimeout(() => el.remove(), 20000);
  };
})();

// Settings as they show on this screen: the Tall link (vert) uses its own
// look from vt (an object, or JSON text for tools) on top of the Wide one.
window.SpartacusOnScreen = (s, vert) => {
  if (!vert || !s) return s;
  let vt = s.vt;
  if (typeof vt === "string") { try { vt = JSON.parse(vt); } catch { vt = null; } }
  return vt && typeof vt === "object" ? { ...s, ...vt } : s;
};

// The size unit for an overlay made for a baseW x baseH box, on the canvas
// picked on the dashboard (cw x ch), scaled to the real browser source. So a
// source at 720 x 1280 looks just like one at 1080 x 1920.
window.SpartacusUnit = (baseW, baseH, cw, ch) => {
  cw = Number(cw) || innerWidth; ch = Number(ch) || innerHeight;
  return Math.min(1, cw / baseW, ch / baseH) * Math.min(innerWidth / cw, innerHeight / ch);
};

// Where the overlay sits: x, y = how far it was dragged on the dashboard (% of
// the canvas), z = its size on this screen (%, 100 = normal). It grows and
// shrinks around its own middle, so it stays where you put it. The dashboard
// preview calls this itself (force) while you drag or change the size.
// Too big for the screen (say a counter made big for a small Wide canvas, on
// the Tall one)? It shrinks until it fits, so nothing gets cut off.
window.SpartacusPlace = (() => {
  const preview = new URLSearchParams(location.search).get("preview") === "1";
  let box = null, lastZ = 100, lastW = 0, lastH = 0, checked = 0, pending = null;
  // Where the visible parts are by themselves (full-screen wrappers skipped).
  function measure() {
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
    return Number.isFinite(l) ? { x: (l + r) / 2 - br.left, y: (t + bt) / 2 - br.top, w: r - l, h: bt - t } : null;
  }
  // How much it has to shrink (1 = it fits), keeping a little room at the edges.
  const fitOf = (m, k) => (m ? Math.min(1, (innerWidth * 0.98) / (m.w * k), (innerHeight * 0.98) / (m.h * k)) : 1);
  return (x, y, z, force) => {
    if (preview && !force) return;
    const b = document.body;
    x = Number(x) || 0; y = Number(y) || 0;
    z = Number(z) > 0 ? Number(z) : 100;
    const move = x || y ? `translate(${x}vw, ${y}vh)` : "";
    const now = Date.now();
    // Measure when the size or the screen changes, nothing was showing yet, or
    // every 5 seconds (a new message can be longer). A bigger box only counts
    // when two checks in a row agree, so a burst of sparks doesn't shrink it.
    const again = !box || z !== lastZ || innerWidth !== lastW || innerHeight !== lastH;
    if (again || now - checked > 5000) {
      b.style.transform = "";
      const m = measure();
      checked = now;
      if (m) {
        const changed = !box || Math.abs(fitOf(m, z / 100) - fitOf(box, z / 100)) > 0.03 || Math.hypot(m.x - box.x, m.y - box.y) > 4;
        if (again || !changed) { box = m; pending = null; }
        else if (pending && Math.abs(pending.w - m.w) < 8 && Math.abs(pending.h - m.h) < 8) { box = m; pending = null; }
        else pending = m;
      }
    }
    lastZ = z; lastW = innerWidth; lastH = innerHeight;
    const k = (z / 100) * fitOf(box, z / 100);
    if (Math.abs(k - 1) < 0.001) {
      b.style.transform = move;
      return;
    }
    b.style.transformOrigin = box ? `${box.x}px ${box.y}px` : "50% 50%";
    b.style.transform = `${move} scale(${k})`.trim();
  };
})();

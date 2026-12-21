"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

// Wraps the page so themes can play an entrance animation each time you open
// a different page (the Frost theme slides pages in). It only restarts a CSS
// class: nothing is re-mounted, so the page keeps its state. Themes without
// a rule for .sp-page-in don't change at all.
export function PageFade({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.classList.remove("sp-page-in");
    void el.offsetWidth; // restart the animation
    el.classList.add("sp-page-in");
  }, [pathname]);
  return (
    <div ref={ref} className="sp-page">
      {children}
    </div>
  );
}

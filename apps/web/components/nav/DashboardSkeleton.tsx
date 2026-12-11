"use client";

import { Shimmer } from "./PageGate";

// The dashboard's frame in placeholder shapes, shown while it's opened for
// the first time on this browser: the sidebar, top bar and page appear where
// they will be, instead of a blank loading screen.
export function DashboardSkeleton() {
  return (
    <div className="sp-shell min-h-screen bg-base-950" aria-busy="true" aria-label="Opening your dashboard">
      <aside className="hidden md:flex fixed inset-y-0 left-0 w-60 flex-col gap-2 border-r border-white/5 p-4">
        <Shimmer className="h-8 w-36 mb-4" />
        {Array.from({ length: 12 }, (_, i) => (
          <Shimmer key={i} className={`h-7 ${i % 4 === 0 ? "w-24 mt-3" : "w-full"}`} />
        ))}
      </aside>
      <div className="md:ml-60">
        <div className="h-14 border-b border-white/5 flex items-center justify-between px-4">
          <Shimmer className="h-7 w-40" />
          <Shimmer className="h-8 w-8 rounded-full" />
        </div>
        <main className="p-3 sm:p-6 space-y-4">
          <div className="flex gap-2">
            <Shimmer className="h-8 w-28" />
            <Shimmer className="h-8 w-28" />
            <Shimmer className="h-8 w-28" />
          </div>
          <Shimmer className="h-7 w-48" />
          <Shimmer className="h-4 w-full max-w-md" />
          <Shimmer className="h-40 w-full" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Shimmer className="h-32" />
            <Shimmer className="h-32" />
          </div>
        </main>
      </div>
    </div>
  );
}

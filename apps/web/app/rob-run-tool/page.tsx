import type { Metadata } from "next";

// Public download page for the ROB RUN Tool desktop app (was Collection Check,
// at /collection-check, which now redirects here). Anyone can download it; the app itself only works after the owner
// switches the person on in Command Center → Collection Check.

export const metadata: Metadata = {
  title: "ROB RUN Tool · free helper app for ROB RUN",
  description: "ROB RUN Tool: a free Windows helper for ROB RUN. Keep/sell labels, prison years, court ruling, stash and unlock tracking.",
  icons: { icon: "/rob-run-tool.png", apple: "/rob-run-tool.png" },
  openGraph: {
    title: "ROB RUN Tool",
    description: "Free Windows helper for ROB RUN: keep/sell labels, prison years, court ruling, stash and unlock tracking.",
    images: [{ url: "/rob-run-tool.png", width: 512, height: 512, alt: "ROB RUN Tool logo" }],
  },
};

// The installer lives on a fixed GitHub release, replaced on each update. The
// link goes through the API first so the owner's control hub can count downloads.
const DOWNLOAD = `${(process.env.NEXT_PUBLIC_API_URL ?? "https://api.spartc.us").replace(/\/+$/, "")}/cc/download`;

const STEPS = [
  { t: "Download and run the installer", d: "Windows may show “Windows protected your PC”. Click More info, then Run anyway. The app isn't code-signed yet, that's all the warning means." },
  { t: "Sign in with Discord", d: "The app opens your browser. Sign in and come back to the app. We only see your Discord name and picture." },
  { t: "Wait to be let in", d: "Access is given by hand. You'll get a Discord DM when you're switched on, and the app starts by itself." },
  { t: "Play", d: "Open your inventory in ROB RUN. Items you still need for the Collection Table say KEEP; the rest say SELL. Ctrl+Shift+D opens the settings." },
];

export default function RobRunToolDownload() {
  return (
    <main className="min-h-screen bg-base-950 text-slate-300 px-5 py-12">
      <div className="mx-auto max-w-3xl">
        <p className="text-sm text-slate-500">
          <a href="/" className="hover:text-slate-300">
            spartc.us
          </a>
        </p>
        <div className="mt-4 flex items-center gap-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/rob-run-tool.png" alt="ROB RUN Tool logo" width={96} height={96} className="h-24 w-24 shrink-0 drop-shadow-[0_8px_24px_rgba(242,179,61,0.35)]" />
          <h1 className="text-4xl font-bold text-white">ROB RUN Tool</h1>
        </div>
        <p className="text-lg text-slate-400 mt-2 max-w-2xl">
          A ROB RUN overlay that reads your inventory and labels every item: <span className="text-emerald-400 font-semibold">KEEP</span> what the
          Collection Table still needs, <span className="text-amber-400 font-semibold">SELL</span> the rest. It also tracks your prison
          years, court ruling, stash, bank and unlocks on its own, just by reading the screen.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-4">
          <a
            href={DOWNLOAD}
            className="inline-flex items-center gap-2 rounded-xl bg-neon-blue px-6 py-3 font-semibold text-slate-950 hover:brightness-110"
          >
            ⬇ Download for Windows
          </a>
          <span className="text-sm text-slate-500">Windows 10 or 11 · about 120 MB · updates itself</span>
        </div>

        <ol className="mt-10 grid gap-4 sm:grid-cols-2">
          {STEPS.map((s, i) => (
            <li key={s.t} className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Step {i + 1}</p>
              <p className="mt-1 font-semibold text-white">{s.t}</p>
              <p className="mt-1 text-sm text-slate-400">{s.d}</p>
            </li>
          ))}
        </ol>

        <div className="mt-10 space-y-2 text-sm text-slate-500">
          <p>
            ROB RUN Tool only looks at the game window to read item pictures. It doesn&apos;t touch the game&apos;s files or memory, and it
            never sends screenshots anywhere.
          </p>
          <p>
            While it runs, the app sends a few numbers about itself every 5 minutes (minutes used, how many reads it did and how fast, its memory
            and CPU use, the app version and any app errors) so problems can be found and fixed. Nothing about your game account or your PC&apos;s
            files is sent.
          </p>
          <p>
            Item data from{" "}
            <a href="https://metaforge.app" target="_blank" rel="noreferrer" className="text-neon-blue hover:underline">
              MetaForge · metaforge.app
            </a>
            . Not made by or connected to the makers of ROB RUN.
          </p>
        </div>
      </div>
    </main>
  );
}

import type { ReactNode } from "react";

// Shared by spartc.us/terms and spartc.us/privacy (Discord's app
// verification needs a link to each). Plain, readable pages, no sign-in.

// Where people reach the owner. Paste the support server invite here.
export const SUPPORT_INVITE = "";
export const UPDATED = "December 14, 2026";

export function Contact() {
  return SUPPORT_INVITE ? (
    <a href={SUPPORT_INVITE} className="text-neon-blue underline">
      our Discord server
    </a>
  ) : (
    <>our Discord server</>
  );
}

export function LegalPage({ title, other, children }: { title: string; other: { href: string; label: string }; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-base-950 text-slate-300 px-5 py-12">
      <article className="mx-auto max-w-3xl leading-relaxed [&_h2]:text-white [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mt-8 [&_h2]:mb-2 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:my-2 [&_li]:my-1">
        <p className="text-sm text-slate-500">
          <a href="/" className="hover:text-slate-300">
            spartc.us
          </a>{" "}
          ·{" "}
          <a href={other.href} className="hover:text-slate-300">
            {other.label}
          </a>
        </p>
        <h1 className="text-3xl font-bold text-white mt-3">{title}</h1>
        <p className="text-sm text-slate-500 mt-1">Last updated {UPDATED}</p>
        {children}
      </article>
    </main>
  );
}

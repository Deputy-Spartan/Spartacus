"use client";

// The phone app's start: sign in with Discord, then go to your last server
// (or pick one).
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, getToken } from "../../lib/api";
import { readLastGuild } from "../../lib/lastGuild";
import { Row, SLOGO } from "../../components/mobileApp/ui";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3001";
type G = { id: string; name: string; icon: string | null; botInstalled: boolean; members?: number | null };

export default function AppStart() {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "signin" | "denied" | "pick" | "error">("loading");
  const [guilds, setGuilds] = useState<G[]>([]);

  useEffect(() => {
    if (!getToken()) return setState("signin");
    api
      .getAccessStatus()
      .then((s) => {
        if (s.status !== "owner" && s.status !== "approved") return setState("denied");
        return api.getGuilds().then((rows) => {
          const mine = rows.filter((g) => g.botInstalled);
          const last = readLastGuild();
          if (last && mine.some((g) => g.id === last)) return router.replace(`/app/${last}`);
          if (mine.length === 1) return router.replace(`/app/${mine[0].id}`);
          setGuilds(mine);
          setState("pick");
        });
      })
      .catch((e) => setState(e instanceof Error && e.message === "Session expired" ? "signin" : "error"));
  }, [router]);

  return (
    <div className="ma">
      {state === "pick" ? (
        <>
          <div className="ma-top">
            <h1>Pick a server</h1>
          </div>
          <div className="ma-body">
            <div className="ma-card">
              {guilds.map((g) => (
                <Row
                  key={g.id}
                  icon={
                    <span className="ma-gi lg">
                      {g.icon ? <img src={`https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=96`} alt="" /> : g.name[0]}
                    </span>
                  }
                  title={g.name}
                  sub={g.members ? `${g.members.toLocaleString()} members` : undefined}
                  onClick={() => router.push(`/app/${g.id}`)}
                />
              ))}
            </div>
            {!guilds.length && <p className="ma-empty">Spartacus isn't in any of your servers yet.</p>}
            <a className="ma-btn ghost" href="/dashboard">
              ＋ Add Spartacus to a server
            </a>
          </div>
        </>
      ) : (
        <div className="ma-center" style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
          <span className="ma-logo">{SLOGO}</span>
          <h1>Spartacus</h1>
          {state === "loading" && <p>Loading…</p>}
          {state === "signin" && (
            <>
              <p>Run your Discord server from your phone.</p>
              <a className="ma-btn" style={{ maxWidth: 320, background: "linear-gradient(180deg,#7983f5,#5865f2)", color: "#fff" }} href={`${API_URL}/auth/discord`}
                onClick={() => {
                  // After Discord sign-in, come back to the app instead of the dashboard.
                  try {
                    localStorage.setItem("spartacus_in_app", "1");
                  } catch {}
                }}
              >
                Sign in with Discord
              </a>
            </>
          )}
          {state === "denied" && (
            <>
              <p>Your account doesn't have access yet.</p>
              <a className="ma-btn ghost" style={{ maxWidth: 320 }} href="/access-required">
                Ask for access
              </a>
            </>
          )}
          {state === "error" && (
            <>
              <p>Couldn't reach Spartacus. Check your internet and try again.</p>
              <button type="button" className="ma-btn ghost" style={{ maxWidth: 320 }} onClick={() => window.location.reload()}>
                Try again
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

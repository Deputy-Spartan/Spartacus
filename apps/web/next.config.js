/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@spartacus/shared"],
  images: {
    remotePatterns: [{ protocol: "https", hostname: "cdn.discordapp.com" }],
  },
  // Local preview only: proxies API calls through the Next dev server so
  // the browser sees them as same-origin (no CORS) and can talk to the
  // already-live production API without touching its CORS config or
  // Discord's OAuth redirect settings. Set LOCAL_PREVIEW_API in .env to
  // point at the real API; unused in the deployed build.
  // These pages are tabs of the Economy Hub now; old links land on the right tab.
  async redirects() {
    const tab = (from, t) => ({ source: `/dashboard/:guildId/${from}`, destination: `/dashboard/:guildId/economy-hub?tab=${t}`, permanent: false });
    return [
      // The ROB RUN Tool download page used to be /collection-check; old links and posts still work.
      { source: "/collection-check", destination: "/rob-run-tool", permanent: true },
      tab("leveling", "levels"),
      tab("level-roles", "roles"),
      tab("prestige", "boosts"),
      tab("voice-activity", "boosts"),
      tab("achievements", "achievements"),
      tab("profile-cards", "profile"),
      tab("economy", "coins"),
      tab("economy/settings", "coins"),
      tab("economy/earning", "coins"),
      tab("economy/leaderboard", "stats"),
      tab("economy/analytics", "stats"),
      // The tool pages are tabs of Server Tools now.
      ...[
        ["channel-tools", "channels"],
        ["voice-tools", "voice"],
        ["announcement-tools", "announce"],
        ["forum-tools", "forums"],
        ["role-tools", "roles"],
        ["message-tools", "messages"],
        ["poll-tools", "polls"],
        ["command-rules", "commands"],
        ["upkeep", "upkeep"],
      ].map(([from, t]) => ({ source: `/dashboard/:guildId/${from}`, destination: `/dashboard/:guildId/server-tools?tab=${t}`, permanent: false })),
    ];
  },
  async rewrites() {
    if (!process.env.LOCAL_PREVIEW_API) return [];
    return [{ source: "/api-proxy/:path*", destination: `${process.env.LOCAL_PREVIEW_API}/:path*` }];
  },
};

module.exports = nextConfig;

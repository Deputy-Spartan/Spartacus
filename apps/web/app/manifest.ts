import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Spartacus",
    short_name: "Spartacus",
    description: "Community management, stream alerts, and event coordination for your Discord server.",
    // Home-screen icons open the phone app (it has a "Full dashboard" link).
    start_url: "/app",
    scope: "/",
    display: "standalone",
    background_color: "#1C1D20",
    theme_color: "#7B99BC",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}

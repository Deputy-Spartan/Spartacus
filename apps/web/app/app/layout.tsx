import type { Metadata, Viewport } from "next";
import "./app.css";

// spartc.us/app: the phone app. The iPhone app (iphone-app/) opens this page.
export const metadata: Metadata = {
  title: "Spartacus",
  appleWebApp: { capable: true, title: "Spartacus", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
  themeColor: "#1C1D20",
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return children;
}

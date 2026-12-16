import OfflineStatus from "./components/OfflineStatus";
import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "BusLogger",
  description: "Log every bus you ride, see your stats and compare with other spotters — the web version of the BusLogger app.",
  icons: {
    icon: [{ url: "/favicon.ico", sizes: "48x48" }, { url: "/favicon.svg", type: "image/svg+xml" }],
    apple: "/apple-touch-icon.png",
  },
  appleWebApp: { title: "BusLogger", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = { themeColor: "#0d1117", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><OfflineStatus />{children}</body></html>;
}

import BusLoggerApp from "./components/BusLoggerApp";

// Rendered per request so no proxy/CDN keeps an old HTML shell pointing at deleted build chunks.
export const dynamic = "force-dynamic";

export default function Home() {
  return <BusLoggerApp />;
}

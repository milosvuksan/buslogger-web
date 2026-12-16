import { NextRequest, NextResponse } from "next/server";

const HOP_BY_HOP = new Set(["host", "connection", "content-length", "transfer-encoding", "content-encoding", "cookie", "set-cookie"]);

// Only the endpoints the website uses are proxied. Everything else (admin UI, superuser auth, other
// collections) stays reachable only on the PocketBase host itself, so IP restrictions there still apply.
const ALLOWED: { method: string; pattern: RegExp }[] = [
  { method: "GET", pattern: /^api\/findmybus\/networks\/(novi_sad|belgrade)\/(capabilities|fleet|catalog(\/manifest|\/versions\/[a-zA-Z0-9_.-]+)?)$/ },
  { method: "POST", pattern: /^api\/findmybus\/(sync|history\/[^/]+\/restore|conflicts\/[^/]+\/resolve)$/ },
  { method: "GET", pattern: /^api\/findmybus\/history\/[^/]+$/ },
  { method: "GET", pattern: /^api\/findmybus\/public\/(profiles|profiles\/[^/]+|profile)$/ },
  { method: "PATCH", pattern: /^api\/findmybus\/public\/profile$/ },
  { method: "POST", pattern: /^api\/collections\/users\/(records|auth-with-password|auth-refresh|request-verification|request-password-reset|confirm-verification|confirm-password-reset)$/ },
  { method: "GET", pattern: /^api\/findmybus\/catalog(\/manifest|\/versions\/[^/]+)?$/ },
  { method: "GET", pattern: /^api\/health$/ },
];

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const base = process.env.POCKETBASE_URL?.replace(/\/$/, "");
  if (!base) return NextResponse.json({ message: "PocketBase is not configured for this web deployment." }, { status: 503 });

  const { path } = await context.params;
  const joined = path.map(encodeURIComponent).join("/");
  const method = request.method.toUpperCase();
  if (!ALLOWED.some((rule) => rule.method === method && rule.pattern.test(joined))) {
    return NextResponse.json({ message: "Not found." }, { status: 404 });
  }

  const target = new URL(`${base}/${joined}`);
  target.search = request.nextUrl.search;
  const headers = new Headers();
  request.headers.forEach((value, key) => { if (!HOP_BY_HOP.has(key.toLowerCase())) headers.set(key, value); });
  let upstream: Response;
  try {
    upstream = await fetch(target, { method, headers, body: method === "GET" || method === "HEAD" ? undefined : await request.arrayBuffer(), redirect: "manual", cache: "no-store" });
  } catch {
    return NextResponse.json({ message: "The BusLogger server is unreachable right now." }, { status: 502 });
  }
  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => { if (!HOP_BY_HOP.has(key.toLowerCase())) responseHeaders.set(key, value); });
  responseHeaders.set("Cache-Control", "no-store");
  return new NextResponse(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const dynamic = "force-dynamic";

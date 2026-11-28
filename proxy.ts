import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { authConfig, verifySession, SESSION_COOKIE } from "./lib/session";
import { createRateLimiter, ruleFor } from "./lib/rateLimit";

// Une seule instance par processus serveur (voir le « shortcut » dans lib/rateLimit.ts).
const limiter = createRateLimiter();

const isPublic = (p: string) => p === "/login" || p.startsWith("/login/") || p.startsWith("/api/auth/");
const isApi = (p: string) => p.startsWith("/api/");

function clientIp(req: NextRequest): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return fwd || req.headers.get("x-real-ip") || "local";
}

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const auth = authConfig();
  let sid: string | null = null;

  if (auth.mode === "misconfigured") {
    console.error(`[auth] ${auth.reason}`);
    return isApi(pathname)
      ? NextResponse.json({ error: "Serveur mal configuré : APP_SECRET manquant." }, { status: 500 })
      : new NextResponse("Serveur mal configuré : APP_SECRET manquant (voir README).", { status: 500 });
  }
  if (auth.mode === "on") {
    const session = await verifySession(auth.secret, req.cookies.get(SESSION_COOKIE)?.value);
    sid = session?.sid ?? null;
    if (!session && !isPublic(pathname)) {
      if (isApi(pathname)) return NextResponse.json({ error: "Non authentifié." }, { status: 401 });
      const url = new URL("/login", req.url);
      url.searchParams.set("next", pathname + search);
      return NextResponse.redirect(url);
    }
  }

  const rule = ruleFor(pathname);
  if (rule) {
    const keys = [`ip:${clientIp(req)}`, ...(sid ? [`s:${sid}`] : [])];
    const r = limiter.hit(keys, rule);
    if (!r.ok) {
      return NextResponse.json(
        { error: `Trop de requêtes, réessaie dans ${r.retryAfterSec}s` },
        { status: 429, headers: { "Retry-After": String(r.retryAfterSec) } },
      );
    }
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/|favicon\\.ico).*)"],
};

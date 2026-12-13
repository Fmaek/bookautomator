import { NextRequest, NextResponse } from "next/server";
import { authConfig, passwordMatches, signSession, SESSION_COOKIE, SESSION_TTL_MS } from "@/lib/session";

export async function POST(req: NextRequest) {
  const auth = authConfig();
  if (auth.mode === "off") return NextResponse.json({ ok: true, auth: "off" });
  if (auth.mode === "misconfigured") {
    console.error(`[auth] ${auth.reason}`);
    return NextResponse.json({ error: "Serveur mal configuré : APP_SECRET manquant." }, { status: 500 });
  }

  const body = await req.json().catch(() => null) as { password?: unknown } | null;
  const password = typeof body?.password === "string" ? body.password : "";
  if (!password || !(await passwordMatches(password, auth.password, auth.secret))) {
    return NextResponse.json({ error: "Mot de passe incorrect." }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, await signSession(auth.secret), {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
  return res;
}

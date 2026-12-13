import { NextResponse } from "next/server";
import { authConfig } from "@/lib/session";

export const dynamic = "force-dynamic";

/** L'appli est-elle protégée par un mot de passe ? (affiche ou non « Se déconnecter » ; aucun secret renvoyé) */
export async function GET() {
  return NextResponse.json({ enabled: authConfig().mode === "on" });
}

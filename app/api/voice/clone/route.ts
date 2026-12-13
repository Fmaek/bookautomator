import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 120;

const VOICESTUDIO = process.env.VOICESTUDIO_URL || "http://localhost:3900";
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

/**
 * Ajoute une voix perso : un enregistrement de référence devient un profil VoiceStudio (clonage local).
 * L'utilisateur doit confirmer que la voix est la sienne ou qu'il a l'accord de la personne.
 */
export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Formulaire invalide" }, { status: 400 });
  }
  const name = String(form.get("name") || "").trim().slice(0, 60);
  const refText = String(form.get("ref_text") || "").trim().slice(0, 1000);
  const audio = form.get("ref_audio");

  if (form.get("consent") !== "yes")
    return NextResponse.json({ ok: false, error: "Confirme que c'est ta voix ou que tu as l'accord de la personne." }, { status: 400 });
  if (!name) return NextResponse.json({ ok: false, error: "Donne un nom à la voix." }, { status: 400 });
  if (!(audio instanceof File) || audio.size === 0)
    return NextResponse.json({ ok: false, error: "Ajoute un enregistrement audio." }, { status: 400 });
  if (audio.size > MAX_AUDIO_BYTES)
    return NextResponse.json({ ok: false, error: "Fichier trop lourd (25 Mo maximum)." }, { status: 413 });
  if (!/^(audio|video)\//.test(audio.type))
    return NextResponse.json({ ok: false, error: "Le fichier doit être un enregistrement audio." }, { status: 415 });

  const upstream = new FormData();
  upstream.set("name", name);
  upstream.set("kind", "clone");
  upstream.set("language", "Auto");
  upstream.set("ref_audio", audio, audio.name || "reference.wav");
  if (refText) upstream.set("ref_text", refText);

  try {
    const res = await fetch(`${VOICESTUDIO}/profiles`, { method: "POST", body: upstream, signal: AbortSignal.timeout(110_000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail || "").slice(0, 200);
      return NextResponse.json({ ok: false, error: `VoiceStudio a refusé la voix (HTTP ${res.status}) ${detail}` }, { status: 502 });
    }
    return NextResponse.json({ ok: true, id: data.id, name: data.name || name });
  } catch {
    return NextResponse.json({ ok: false, error: `VoiceStudio est injoignable (${VOICESTUDIO}).` }, { status: 503 });
  }
}

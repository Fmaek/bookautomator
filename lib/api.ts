// Appel commun à /api/write côté navigateur : renvoie la réponse ou lève une Error au message lisible
// (quota atteint, réponse illisible, serveur injoignable…), pour que chaque page puisse l'afficher.

export async function callWrite<T = Record<string, unknown>>(payload: Record<string, unknown>): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/write", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("Impossible de joindre le serveur de l'app. Est-elle bien lancée ?");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error || data?._error) {
    throw new Error(typeof data?.error === "string" ? data.error : `La génération a échoué (HTTP ${res.status}).`);
  }
  return data as T;
}

/** Message affichable pour une erreur attrapée. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : "Erreur inconnue";
}

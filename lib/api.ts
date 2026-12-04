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

/**
 * Comme callWrite, mais le texte arrive au fil de l'eau : `onDraft` reçoit le brouillon cumulé à chaque morceau
 * (remis à zéro si l'IA relance un essai). Renvoie la réponse finale habituelle.
 */
export async function streamWrite<T = Record<string, unknown>>(payload: Record<string, unknown>, onDraft: (draft: string) => void, signal?: AbortSignal): Promise<T> {
  let res: Response;
  try {
    res = await fetch("/api/write", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...payload, stream: true }),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw e; // arrêt demandé : l'appelant garde le brouillon
    throw new Error("Impossible de joindre le serveur de l'app. Est-elle bien lancée ?");
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new Error(typeof data?.error === "string" ? data.error : `La génération a échoué (HTTP ${res.status}).`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let draft = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let i;
    while ((i = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, i).trim();
      buffer = buffer.slice(i + 1);
      if (!line) continue;
      const msg = JSON.parse(line) as { reset?: boolean; t?: string; done?: T; error?: string };
      if (msg.reset) { draft = ""; onDraft(draft); }
      if (msg.t) { draft += msg.t; onDraft(draft); }
      if (msg.error) throw new Error(msg.error);
      if (msg.done !== undefined) return msg.done;
    }
  }
  throw new Error("La génération s'est interrompue avant la fin : réessaie.");
}

/** Message affichable pour une erreur attrapée. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : "Erreur inconnue";
}

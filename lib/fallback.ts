/**
 * Essaie chaque modèle dans l'ordre ; passe au suivant seulement si l'erreur est « réessayable ailleurs »
 * (limite de débit). Toute autre erreur, ou un échec sur le dernier modèle, est relancée telle quelle.
 */
export async function withFallback<T>(
  models: string[],
  attempt: (model: string, isLast: boolean) => Promise<T>,
  shouldFallback: (error: unknown) => boolean,
): Promise<T> {
  if (models.length === 0) throw new Error("Aucun modèle configuré");
  for (let i = 0; i < models.length; i++) {
    const isLast = i === models.length - 1;
    try {
      return await attempt(models[i], isLast);
    } catch (e) {
      if (isLast || !shouldFallback(e)) throw e;
    }
  }
  throw new Error("inatteignable");
}

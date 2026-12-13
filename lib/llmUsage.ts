// Consommation de l'IA du jour, par maillon de la chaîne (Groq, OpenRouter, Ollama), pour la jauge de la barre latérale.
// Groq ne renvoie pas les jetons restants du jour : on additionne ceux que l'appli a consommés.
// shortcut: ne voit pas un autre programme qui utiliserait la même clé Groq ; suffisant pour une appli seule.
import { promises as fs } from "node:fs";
import path from "node:path";

export interface UsageDay {
  date: string; // AAAA-MM-JJ en UTC : Groq remet ses quotas journaliers à zéro à minuit UTC
  byModel: Record<string, { tokens: number; requests: number }>;
  last?: { model: string; at: number };
}

const FILE = path.join(process.cwd(), "data", "llm-usage.json");

export const today = (now = new Date()) => now.toISOString().slice(0, 10);

/** Ajoute un appel réussi ; repart de zéro quand la date change. Ne modifie pas l'objet reçu. */
export function addUsage(day: UsageDay | null, model: string, tokens: number, now = new Date()): UsageDay {
  const date = today(now);
  const base: UsageDay = day && day.date === date ? day : { date, byModel: {} };
  const prev = base.byModel[model] ?? { tokens: 0, requests: 0 };
  return {
    ...base,
    byModel: { ...base.byModel, [model]: { tokens: prev.tokens + Math.max(0, Math.round(tokens) || 0), requests: prev.requests + 1 } },
    last: { model, at: now.getTime() },
  };
}

async function read(): Promise<UsageDay | null> {
  try { return JSON.parse(await fs.readFile(FILE, "utf8")) as UsageDay; } catch { return null; }
}

// Écritures à la file : deux réponses simultanées ne doivent pas s'écraser.
let chain: Promise<void> = Promise.resolve();
export function recordUsage(model: string, tokens: number): Promise<void> {
  chain = chain.then(async () => {
    const next = addUsage(await read(), model, tokens);
    await fs.mkdir(path.dirname(FILE), { recursive: true });
    await fs.writeFile(FILE, JSON.stringify(next, null, 2), "utf8");
  }).catch(() => { /* la jauge est un confort : une écriture ratée ne doit jamais casser une génération */ });
  return chain;
}

/** Usage du jour (vide si la date a changé depuis le dernier appel). */
export async function readUsage(): Promise<UsageDay> {
  const day = await read();
  return day && day.date === today() ? day : { date: today(), byModel: {} };
}

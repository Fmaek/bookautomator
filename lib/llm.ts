import Groq from "groq-sdk";
import type { ChatCompletionCreateParamsNonStreaming } from "groq-sdk/resources/chat/completions";

// Un seul endroit pour le modèle : llama-3.3-70b-versatile a été retiré par Groq (model_not_found).
// Surchargeable sans toucher au code via GROQ_MODEL dans .env.local.
export const MODEL = process.env.GROQ_MODEL || "openai/gpt-oss-120b";

// gpt-oss raisonne avant de répondre ; ces jetons comptent dans max_tokens, on garde une marge.
const REASONING_MARGIN = 512;

type ChatParams = Omit<ChatCompletionCreateParamsNonStreaming, "model"> & { model?: string };

/** Client Groq avec retries (429/5xx) et appel de chat adapté aux modèles à raisonnement. */
export function createLlm(apiKey: string) {
  // Compte gratuit Groq : 8 000 jetons/min. Le SDK attend le délai « retry-after » indiqué par Groq entre les essais.
  const groq = new Groq({ apiKey, maxRetries: 8 });
  return {
    chat: {
      completions: {
        create: (params: ChatParams) =>
          groq.chat.completions.create({
            reasoning_effort: "low",
            ...params,
            model: params.model || MODEL,
            max_tokens: (params.max_tokens ?? 2048) + REASONING_MARGIN,
          }),
      },
    },
  };
}

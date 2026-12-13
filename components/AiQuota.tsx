"use client";
// Jauge de l'IA du jour : ce qui reste chez Groq, les secours OpenRouter et Ollama, et qui a répondu en dernier.
import { useEffect, useState } from "react";

interface Link { id: string; provider: "groq" | "openrouter" | "ollama"; model: string; tokens: number; requests: number; left: number; ready: boolean; dailyRequests?: number }
interface Usage { links: Link[]; last: { model: string; at: number } | null }

const REFRESH_MS = 60_000;
const PROVIDER: Record<Link["provider"], string> = { groq: "Groq", openrouter: "OpenRouter", ollama: "Ollama (ce PC)" };
const short = (model: string) => model.split("/").pop()!.replace(":free", "");
const barColor = (left: number) => (left > 50 ? "bg-emerald-400" : left > 20 ? "bg-amber-400" : "bg-red-400");

export default function AiQuota() {
  const [usage, setUsage] = useState<Usage | null>(null);

  useEffect(() => {
    let stop = false;
    const load = () => fetch("/api/llm-usage", { cache: "no-store" }).then(r => r.json())
      .then(d => { if (!stop && d.ok) setUsage(d); }).catch(() => {});
    load();
    const id = setInterval(load, REFRESH_MS);
    window.addEventListener("focus", load);
    return () => { stop = true; clearInterval(id); window.removeEventListener("focus", load); };
  }, []);

  if (!usage) return null;
  const groq = usage.links.filter(l => l.provider === "groq");
  const openRouter = usage.links.filter(l => l.provider === "openrouter");
  const ollama = usage.links.find(l => l.provider === "ollama");
  const lastLink = usage.links.find(l => l.id === usage.last?.model);
  const orUsed = openRouter.reduce((n, l) => n + l.requests, 0);
  const orLimit = openRouter[0]?.dailyRequests ?? 0;

  return (
    <section className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-3 space-y-2 text-xs" aria-label="Quota de l'IA aujourd'hui">
      <p className="text-white/40 font-medium">IA aujourd&apos;hui</p>
      {groq.map(l => (
        <div key={l.id}>
          <div className="flex justify-between text-white/55"><span>Groq · {short(l.model)}</span><span>{l.left} %</span></div>
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden" role="meter" aria-label={`Quota restant Groq ${short(l.model)}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={l.left}>
            <div className={`h-full ${barColor(l.left)}`} style={{ width: `${l.left}%` }} />
          </div>
        </div>
      ))}
      {openRouter.length > 0 && <p className="text-white/45">Secours OpenRouter : {orUsed}/{orLimit} requêtes</p>}
      {ollama && (
        <p className={ollama.ready ? "text-white/45" : "text-amber-300/80"}>
          {ollama.ready ? `Secours Ollama prêt (${ollama.model})` : "Ollama fermé : ouvre-le pour un secours illimité"}
        </p>
      )}
      {lastLink && <p className="text-white/30">Dernière réponse : {PROVIDER[lastLink.provider]}</p>}
    </section>
  );
}

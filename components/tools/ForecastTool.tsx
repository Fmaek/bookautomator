"use client";
import { useState, useEffect } from "react";
import { BarChart3, Sparkles, Loader2, DollarSign, TrendingUp } from "lucide-react";
import { callWrite, errorMessage } from "@/lib/api";
import RichText from "@/components/RichText";
import CopyButton from "@/components/CopyButton";
import { useBooks } from "@/lib/useBooks";

type Tool = "forecast" | "price" | "ams";
type ScenarioKey = "pessimiste" | "realiste" | "optimiste";
interface Scenario { mensuel: number[]; annuel_total: number; description: string }
interface Forecast { scenarios: Record<ScenarioKey, Scenario>; conseils: string[] }

const SCENARIOS: { key: ScenarioKey; label: string }[] = [
  { key: "pessimiste", label: "Pessimiste" }, { key: "realiste", label: "Réaliste" }, { key: "optimiste", label: "Optimiste" },
];

/** Réponse de l'IA validée : les trois scénarios avec 12 nombres de ventes ; le total annuel est recalculé. */
function toForecast(data: unknown): Forecast | null {
  const d = data as { scenarios?: Record<string, { mensuel?: unknown; description?: unknown }>; conseils?: unknown };
  const scenarios = {} as Record<ScenarioKey, Scenario>;
  for (const { key } of SCENARIOS) {
    const s = d?.scenarios?.[key];
    const mensuel = Array.isArray(s?.mensuel) ? s.mensuel.slice(0, 12).map(Number).map(n => (Number.isFinite(n) && n > 0 ? Math.round(n) : 0)) : [];
    if (mensuel.length < 12) return null;
    scenarios[key] = { mensuel, annuel_total: mensuel.reduce((a, b) => a + b, 0), description: typeof s?.description === "string" ? s.description : "" };
  }
  const conseils = Array.isArray(d?.conseils) ? d.conseils.filter((c): c is string => typeof c === "string" && c.trim() !== "") : [];
  return { scenarios, conseils };
}

// Taux ebook KDP : 70 % entre 2,99 et 9,99 €, 35 % en dehors (les autres plateformes ont leurs propres grilles).
const royaltyRate = (price: number) => (price >= 2.99 && price <= 9.99 ? 0.7 : 0.35);

export default function ForecastTool() {
  const books = useBooks();
  const [selectedId, setSelectedId] = useState("");
  const [tool, setTool] = useState<Tool>("forecast");
  const [price, setPrice] = useState("9.99");
  const [currentSales, setCurrentSales] = useState("0");
  const [targetKeywords, setTargetKeywords] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [textResult, setTextResult] = useState("");
  const [activeScenario, setActiveScenario] = useState<ScenarioKey>("realiste");


  const book = books.find(b => b.id === selectedId);

  // Pré-remplit avec les vraies données du livre : prix enregistré et ventes saisies sur les 30 derniers jours.
  useEffect(() => {
    if (!book) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronise le formulaire quand l'élément choisi change
    if (book.price) setPrice(String(book.price));
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const recent = (book.salesData || []).filter(e => e.date >= since).reduce((s, e) => s + e.units, 0);
    setCurrentSales(String(recent));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seulement au changement de livre : une sauvegarde ailleurs n'efface pas le prix saisi
  }, [book?.id]);

  const run = async () => {
    if (!book) return;
    setLoading(true);
    setForecast(null); setTextResult("");
    setError("");
    try {
      let body: Record<string, string | number> = {};
      if (tool === "forecast") body = { action: "royalty_forecast", bookTitle: book.title, price, currentSales, category: book.category, platforms: book.platforms.length ? book.platforms.join(", ") : "Kobo, Draft2Digital" };
      const about = { genre: book.genre || "", description: (book.description || "").slice(0, 800) };
      if (tool === "price") body = { action: "price_optimizer", bookTitle: book.title, category: book.category, pages: String(book.pages), ...about };
      if (tool === "ams") body = { action: "ams_ads", bookTitle: book.title, category: book.category, targetKeywords, authorName: book.authorName || "", ...about };

      const data = await callWrite<{ result?: string }>(body);

      if (tool === "forecast") {
        const f = toForecast(data);
        if (f) setForecast(f);
        else setError("L'IA n'a pas renvoyé de scénarios lisibles, réessaie.");
      } else if (data.result) setTextResult(data.result);
      else setError("L'IA n'a rien renvoyé, réessaie.");
    } catch (e) { setError(errorMessage(e)); }
    setLoading(false);
  };

  const rate = royaltyRate(Number(price));
  const royaltiesPerSale = Number(price) * rate;
  const scenarioData = forecast?.scenarios[activeScenario];
  const maxVal = Math.max(1, ...(scenarioData?.mensuel ?? []));
  const firstMonth = new Date().getMonth();

  const SCENARIO_COLORS = {
    pessimiste: "from-red-500 to-orange-500",
    realiste: "from-purple-500 to-pink-500",
    optimiste: "from-emerald-500 to-teal-500",
  };

  const ic = "w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 text-sm focus:outline-none";
  const MONTHS = ["Jan", "Fév", "Mar", "Avr", "Mai", "Jun", "Jul", "Aoû", "Sep", "Oct", "Nov", "Déc"];

  return (
    <div className="p-4 md:p-8 min-h-screen">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-600 to-teal-600 flex items-center justify-center">
            <BarChart3 size={20} className="text-white" />
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-white">Prévisions & Monétisation</h1>
        </div>
        <p className="text-white/50">Prévision de royalties · Prix conseillé · Annonces publicitaires Amazon</p>
        <p className="text-white/30 text-xs mt-1">Ce sont des estimations de l&apos;IA, pas des données de marché : seules tes ventes saisies dans l&apos;onglet « Ventes & objectifs » sont réelles (elles pré-remplissent les ventes actuelles).</p>
      </div>

      {/* Tool tabs */}
      <div className="flex gap-2 mb-6">
        {([["forecast", BarChart3, "Prévision royalties"], ["price", DollarSign, "Prix conseillé"], ["ams", TrendingUp, "Pub Amazon Ads"]] as const).map(([id, Icon, label]) => (
          <button key={id} aria-pressed={tool === id} onClick={() => { setTool(id); setForecast(null); setTextResult(""); setError(""); }}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm border transition-all ${tool === id ? "bg-white/10 border-white/20 text-white" : "border-white/5 text-white/40 hover:text-white/70"}`}>
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-6">
        <div className="space-y-4">
          <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-5 space-y-4">
            <div>
              <label htmlFor="fc-book" className="text-white/60 text-xs mb-1.5 block">Livre</label>
              <select id="fc-book" value={selectedId} disabled={loading} onChange={e => { setSelectedId(e.target.value); setForecast(null); setTextResult(""); setError(""); }}
                className="w-full bg-[#111] border border-white/10 rounded-xl px-4 py-3 text-white text-sm focus:outline-none">
                <option value="">Choisir...</option>
                {books.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
              </select>
            </div>

            {tool === "forecast" && (
              <>
                <div>
                  <label htmlFor="fc-price" className="text-white/60 text-xs mb-1.5 block">Prix de vente (€)</label>
                  <input id="fc-price" type="number" min={0} step="0.01" value={price} onChange={e => setPrice(e.target.value)} className={ic} />
                </div>
                <div>
                  <label htmlFor="fc-sales" className="text-white/60 text-xs mb-1.5 block">Ventes actuelles/mois</label>
                  <input id="fc-sales" type="number" min={0} step={1} value={currentSales} onChange={e => setCurrentSales(e.target.value)} className={ic} />
                </div>
                {price && (
                  <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
                    <p className="text-emerald-300 text-xs">Royalties par vente ({rate * 100} %, taux ebook KDP) : <span className="font-bold">{royaltiesPerSale.toFixed(2)} €</span></p>
                    <p className="text-white/30 text-[11px] mt-1">70 % entre 2,99 et 9,99 €, 35 % en dehors. Kobo et Draft2Digital ont leurs propres taux.</p>
                  </div>
                )}
              </>
            )}

            {tool === "ams" && (
              <div>
                <label htmlFor="fc-kw" className="text-white/60 text-xs mb-1.5 block">Mots-clés cibles</label>
                <input id="fc-kw" value={targetKeywords} onChange={e => setTargetKeywords(e.target.value)}
                  placeholder="développement personnel, productivité..." className={ic} />
              </div>
            )}

            <button onClick={run} disabled={loading || !book}
              className="w-full flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 disabled:opacity-40 text-white rounded-xl font-medium transition-all">
              {loading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              {loading ? "Calcul en cours..." : "Analyser"}
            </button>
            {error && <p className="text-red-300 text-sm mt-2">{error}</p>}
          </div>
        </div>

        <div className="col-span-2">
          {tool === "forecast" && forecast ? (
            <div className="space-y-4">
              {/* Scenario selector */}
              <div className="flex gap-2">
                {SCENARIOS.map(({ key: s, label }) => (
                  <button key={s} aria-pressed={activeScenario === s} onClick={() => setActiveScenario(s)}
                    className={`flex-1 py-2.5 rounded-xl text-sm font-medium border transition-all ${activeScenario === s ? `bg-gradient-to-r ${SCENARIO_COLORS[s]} border-transparent text-white` : "border-white/10 text-white/40 hover:text-white"}`}>
                    {label}
                  </button>
                ))}
              </div>

              {scenarioData && (
                <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-5">
                  <div className="flex items-center justify-between mb-4">
                    <p className="text-white/60 text-sm">{scenarioData.description}</p>
                    <div className="text-right">
                      <p className="text-white/40 text-xs">Revenu annuel estimé</p>
                      <p className={`text-2xl font-bold bg-gradient-to-r ${SCENARIO_COLORS[activeScenario]} bg-clip-text text-transparent`}>
                        {(scenarioData.annuel_total * royaltiesPerSale).toFixed(0)}€
                      </p>
                      <p className="text-white/30 text-xs">{scenarioData.annuel_total} ventes</p>
                    </div>
                  </div>

                  {/* Bar chart */}
                  <div className="flex items-end gap-1.5 h-32">
                    {scenarioData.mensuel.map((val, i) => (
                      <div key={i} title={`${val} ventes`} className="flex-1 h-full flex flex-col items-center justify-end gap-1">
                        <div className="w-full rounded-t-sm relative" style={{ height: `${Math.round((val / maxVal) * 100)}%`, minHeight: "4px" }}>
                          <div className={`absolute inset-0 rounded-t-sm bg-gradient-to-t ${SCENARIO_COLORS[activeScenario]}`} />
                        </div>
                        <span className="text-white/25 text-xs">{MONTHS[(firstMonth + i) % 12]}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {forecast.conseils.length > 0 && (
                <div className="bg-white/[0.03] border border-white/[0.06] rounded-xl p-4">
                  <p className="text-white/50 text-xs font-medium mb-2">Conseils</p>
                  {forecast.conseils.map((c, i) => (
                    <p key={i} className="text-white/60 text-sm flex items-start gap-2 mb-1">
                      <span className="text-emerald-400 text-xs mt-1">→</span>{c}
                    </p>
                  ))}
                </div>
              )}
            </div>
          ) : textResult ? (
            <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-white font-semibold text-sm">Résultats</h3>
                <CopyButton text={textResult} label={tool === "price" ? "prix conseillé" : "annonces Amazon Ads"} />
              </div>
              <div className="overflow-y-auto max-h-[60vh]">
                <RichText text={textResult} />
              </div>
            </div>
          ) : (
            <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-20 text-center">
              <BarChart3 size={56} className="text-white/10 mx-auto mb-4" />
              <p className="text-white/30 text-sm">Les prévisions apparaîtront ici</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}


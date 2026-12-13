"use client";
import { useState } from "react";
import { Drama, Sparkles, Loader2, Copy, Image as ImageIcon } from "lucide-react";
import { callWrite, errorMessage } from "@/lib/api";
import RichText from "@/components/RichText";

export default function PersonaPage() {
  const [niche, setNiche] = useState("");
  const [style, setStyle] = useState("Expert accessible");
  const [values, setValues] = useState("Authenticité, impact, transformation");
  const [realName, setRealName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [previewImg, setPreviewImg] = useState("");
  const [generatingImg, setGeneratingImg] = useState(false);

  const STYLES = ["Expert accessible", "Coach motivateur", "Storyteller", "Académique vulgarisé", "Minimaliste direct", "Inspirationnel", "Humouristique"];

  const generate = async () => {
    if (!niche) return;
    setLoading(true);
    setResult(""); if (previewImg) URL.revokeObjectURL(previewImg); setPreviewImg("");
    setError("");
    try {
      const data = await callWrite<{ persona?: string }>({ action: "persona_create", realName, niche, style, values });
      setResult(data.persona || "");
    } catch (e) { setError(errorMessage(e)); }
    setLoading(false);
  };

  const generatePhoto = async () => {
    // Texte sous « 6. DESCRIPTION PHOTO (…) », même sur la ligne suivante ou séparé par une ligne vide, jusqu'à la rubrique numérotée suivante.
    const descMatch = result.match(/DESCRIPTION PHOTO\s*(?:\([^)\n]*\))?\s*:?\s*([\s\S]*?)(?=\n\s*\d+\.\s|$)/i);
    const desc = descMatch?.[1]?.trim().slice(0, 600) ||`Professional author headshot, ${style}, confident, neutral background`;
    setGeneratingImg(true);
    setError("");
    try {
      const res = await fetch(`/api/generate-cover?portrait=1&prompt=${encodeURIComponent(`Portrait photo of an author, ${desc}`)}`);
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || `Erreur ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      if (previewImg) URL.revokeObjectURL(previewImg);
      setPreviewImg(url);
    } catch (e) { setError(errorMessage(e)); }
    setGeneratingImg(false);
  };

  const ic = "w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-white/30 text-sm focus:outline-none";

  return (
    <div className="p-4 md:p-8 min-h-screen">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 flex items-center justify-center">
            <Drama size={20} className="text-white" />
          </div>
          <h1 className="text-2xl md:text-3xl font-bold text-white">Persona IA</h1>
        </div>
        <p className="text-white/50">Crée un auteur fictif crédible · Bio · Histoire · Profils sociaux · Photo IA</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8">
        <div className="space-y-5">
          <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6 space-y-4">
            <h2 className="text-white font-semibold">Créer le persona</h2>

            <div>
              <label htmlFor="persona-niche" className="text-white/60 text-xs mb-1.5 block">Niche éditoriale *</label>
              <input id="persona-niche" value={niche} onChange={e => setNiche(e.target.value)}
                placeholder="Ex: Développement personnel, Finance, Parentalité, Santé..." className={ic} />
            </div>

            <div>
              <label className="text-white/60 text-xs mb-1.5 block">Style d&apos;écriture</label>
              <div className="grid grid-cols-2 gap-2">
                {STYLES.map(s => (
                  <button key={s} onClick={() => setStyle(s)} aria-pressed={style === s}
                    className={`py-2 px-3 rounded-xl text-xs border transition-all text-left ${style === s ? "bg-indigo-500/20 border-indigo-500/40 text-indigo-300" : "border-white/[0.06] text-white/50 hover:border-white/10"}`}>
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="persona-values" className="text-white/60 text-xs mb-1.5 block">Valeurs du persona</label>
              <input id="persona-values" value={values} onChange={e => setValues(e.target.value)} className={ic} />
            </div>

            <div>
              <label htmlFor="persona-realname" className="text-white/60 text-xs mb-1.5 block">Inspiration nom réel (optionnel)</label>
              <input id="persona-realname" value={realName} onChange={e => setRealName(e.target.value)}
                placeholder="Pour inspirer le nom de plume..." className={ic} />
            </div>

            <button onClick={generate} disabled={loading || !niche}
              className="w-full flex items-center justify-center gap-2 py-3 bg-gradient-to-r from-indigo-500 to-blue-500 hover:from-indigo-600 hover:to-blue-600 disabled:opacity-40 text-white rounded-xl font-medium transition-all">
              {loading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
              {loading ? "Création du persona..." : "Créer le persona"}
            </button>
            {error && <p className="text-red-300 text-sm mt-2">{error}</p>}
          </div>

          {result && (
            <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-5 space-y-3">
              <h3 className="text-white font-semibold text-sm">Photo du persona</h3>
              {previewImg ? (
                // eslint-disable-next-line @next/next/no-img-element -- aperçu local (data URL) : rien à optimiser
                <img src={previewImg} alt="Persona" className="w-32 h-32 rounded-2xl object-cover border border-white/10" />
              ) : (
                <div className="w-32 h-32 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center">
                  <ImageIcon size={24} className="text-white/20" />
                </div>
              )}
              <button onClick={generatePhoto} disabled={generatingImg}
                className="flex items-center gap-2 px-4 py-2 bg-indigo-500/20 border border-indigo-500/30 hover:bg-indigo-500/30 disabled:opacity-40 text-indigo-300 rounded-xl text-sm transition-colors">
                {generatingImg ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />}
                {generatingImg ? "Génération..." : "Générer photo IA"}
              </button>
            </div>
          )}
        </div>

        <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6">
          {result ? (
            <>
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-white font-semibold text-sm">Persona créé</h3>
                <button onClick={() => navigator.clipboard.writeText(result)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-white/5 hover:bg-white/10 text-white/50 rounded-lg text-xs transition-colors">
                  <Copy size={11} /> Copier tout
                </button>
              </div>
              <div className="overflow-y-auto max-h-[70vh]">
                <RichText text={result} />
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center h-full py-20">
              <Drama size={56} className="text-white/10 mb-4" />
              <p className="text-white/30 text-sm">Le persona apparaîtra ici</p>
              <p className="text-white/20 text-xs mt-1">Nom de plume · Bio · Bios sociales · Photo</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}


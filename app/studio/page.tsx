"use client";
import { Suspense } from "react";
import { Copy, Loader2, CheckCircle, Save, ArrowLeft, Sparkles, AlignLeft } from "lucide-react";
import { MODES } from "./shared";
import { useStudio } from "./useStudio";
import StudioModals from "./StudioModals";
import ConfigForm from "./ConfigForm";
import PlanView from "./PlanView";
import WriteView from "./WriteView";
import AssistedMode from "./AssistedMode";

function StudioContent() {
  const s = useStudio();
  const { router, mode, setMode, setChapters, step, setStep, saved, setSaved, bookDescription, generatingDesc, showDescription, setShowDescription, saveCurrentBook, generateDescription } = s;
  return (
    <div className="p-4 md:p-8 min-h-screen">

      <StudioModals s={s} />

      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-white mb-1">Studio d&apos;Écriture</h1>
          <p className="text-white/50">Romans · Non-fiction · Poésie · 3 modes IA</p>
        </div>
        {step === "done" && (
          <div className="flex gap-3">
            <button onClick={generateDescription} disabled={generatingDesc}
              className="flex items-center gap-2 px-4 py-2 bg-amber-500/20 border border-amber-500/30 hover:bg-amber-500/30 text-amber-300 rounded-xl text-sm font-medium transition-all disabled:opacity-50">
              {generatingDesc ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              Générer description
            </button>
            <button onClick={saveCurrentBook}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all ${saved ? "bg-emerald-500 text-white" : "bg-purple-500 hover:bg-purple-600 text-white"}`}>
              {saved ? <><CheckCircle size={14} /> Sauvegardé !</> : <><Save size={14} /> Sauvegarder</>}
            </button>
            <button onClick={() => router.push("/library")} className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 text-white/70 rounded-xl text-sm transition-colors">
              <ArrowLeft size={14} /> Bibliothèque
            </button>
          </div>
        )}
      </div>

      {/* Description panel */}
      {showDescription && bookDescription && (
        <div className="mb-6 bg-amber-500/[0.08] border border-amber-500/20 rounded-2xl p-4 md:p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-amber-300 font-semibold flex items-center gap-2">
              <AlignLeft size={15} /> Descriptions de vente générées
            </h3>
            <button onClick={() => setShowDescription(false)} className="text-white/30 hover:text-white text-sm">✕ Fermer</button>
          </div>
          <pre className="text-white/80 text-sm leading-relaxed whitespace-pre-wrap font-sans">{bookDescription}</pre>
          <button onClick={() => navigator.clipboard.writeText(bookDescription)}
            className="mt-4 flex items-center gap-2 px-4 py-2 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 rounded-xl text-sm transition-colors">
            <Copy size={13} /> Copier tout
          </button>
        </div>
      )}

      {/* Mode selector */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4 mb-8">
        {MODES.map(({ id, icon: Icon, label, desc, color }) => (
          <button key={id} onClick={() => { setMode(id); setStep("config"); setChapters([]); setSaved(false); setShowDescription(false); }}
            className={`bg-white/[0.03] border rounded-2xl p-5 text-left transition-all duration-200 ${mode === id ? "border-purple-500/50" : "border-white/[0.06] hover:border-white/10"}`}>
            <div className={`w-10 h-10 rounded-xl bg-gradient-to-br ${color} flex items-center justify-center mb-3`}><Icon size={18} className="text-white" /></div>
            <p className="text-white font-semibold text-sm mb-1">{label}</p>
            <p className="text-white/40 text-xs">{desc}</p>
          </button>
        ))}
      </div>

      {(mode === "auto" || mode === "hybrid") && (
        <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6">
          <ConfigForm s={s} />
          <PlanView s={s} />
          <WriteView s={s} />
        </div>
      )}

      <AssistedMode s={s} />
    </div>
  );
}

export default function StudioPage() {
  return (
    <Suspense fallback={<div className="p-8 text-white/50">Chargement...</div>}>
      <StudioContent />
    </Suspense>
  );
}


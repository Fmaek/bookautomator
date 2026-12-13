"use client";
// Mode assisté : l'auteur écrit, l'IA améliore.
import { Zap, Copy, FileText, Loader2 } from "lucide-react";
import type { Studio } from "./useStudio";

export default function AssistedMode({ s }: { s: Studio }) {
  const { mode, title, setTitle, generating, assistedText, setAssistedText, textareaRef, improveText, inputClass } = s;
  return (
    <>
      {mode === "assisted" && (
        <div className="space-y-4">
          <div className="bg-white/[0.03] border border-white/[0.06] rounded-2xl p-4 md:p-6">
            <div className="mb-4">
              <label className="text-white/60 text-sm mb-2 block">Titre du projet (pour la sauvegarde)</label>
              <input value={title} onChange={e => setTitle(e.target.value)} placeholder="Mon livre..." className={inputClass} />
            </div>
            <h2 className="text-white font-semibold text-lg mb-4">Mode Assisté — Tu écris, l&apos;IA améliore</h2>
            <textarea ref={textareaRef} value={assistedText} onChange={e => setAssistedText(e.target.value)} rows={18}
              placeholder="Commence à écrire ici... L'IA améliorera le style, corrigera les fautes et enrichira le vocabulaire."
              className="w-full bg-white/5 border border-white/10 rounded-xl px-5 py-4 text-white placeholder-white/20 text-sm focus:outline-none focus:border-purple-500/50 resize-none leading-relaxed font-serif" />
            <div className="flex gap-3 mt-4">
              <button onClick={improveText} disabled={generating || !assistedText.trim()}
                className="flex items-center gap-2 px-5 py-2.5 bg-purple-500 hover:bg-purple-600 disabled:opacity-50 text-white rounded-xl text-sm font-medium transition-colors">
                {generating ? <Loader2 size={15} className="animate-spin" /> : <Zap size={15} />}
                Améliorer avec l&apos;IA
              </button>
              <button onClick={() => {
                const blob = new Blob([`# ${title || "Mon texte"}\n\n${assistedText}`], { type: "text/plain;charset=utf-8" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url; a.download = `${(title || "texte").replace(/\s+/g, "_")}.txt`; a.click();
                URL.revokeObjectURL(url);
              }} className="flex items-center gap-2 px-4 py-2.5 bg-white/5 hover:bg-white/10 text-white/70 rounded-xl text-sm transition-colors">
                <FileText size={14} /> Exporter
              </button>
              <button onClick={() => navigator.clipboard.writeText(assistedText)} className="flex items-center gap-2 px-4 py-2.5 bg-white/5 hover:bg-white/10 text-white/70 rounded-xl text-sm transition-colors">
                <Copy size={14} /> Copier
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
